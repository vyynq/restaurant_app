// Tests d'intégration sur un vrai PostgreSQL migré (npm run db:migrate).
// Ignorés si APP_DATABASE_URL n'est pas défini.
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";

const enabled = !!process.env.APP_DATABASE_URL;

describe.skipIf(!enabled)("intégration base de données", async () => {
  const { db, pool } = await import("@/server/db/client");
  const { withTenant } = await import("@/server/db/tenant");
  const { dishes, documents, invoiceLines, invoices, restaurants } = await import("@/server/db/schema");
  const { extractInvoice } = await import("@/server/jobs/extract-invoice");
  const { FakeExtractor } = await import("@/server/extraction/fake-extractor");
  const { createBoss, QUEUES } = await import("@/server/queue");
  const { LocalStore } = await import("@/server/storage");
  const { ingestDocument } = await import("@/server/documents/ingest");
  const { handleInboundEmail, signInbound } = await import("@/server/inbound/email");

  const store = new LocalStore(await mkdtemp(path.join(tmpdir(), "copilote-")));
  const queued: { restaurantId: string; invoiceId: string }[] = [];
  const ingestDeps = { store, enqueueExtraction: async (j: (typeof queued)[number]) => { queued.push(j); } };
  const fakePdf = () => Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(2048)]);

  const a = randomUUID();
  const b = randomUUID();

  beforeAll(async () => {
    for (const [id, name, dish] of [[a, "Resto A", "Plat A"], [b, "Resto B", "Plat B"]]) {
      await withTenant(id, async (tx) => {
        await tx.insert(restaurants).values({ id, name });
        await tx.insert(dishes).values({ restaurantId: id, name: dish, priceTtc: "12.00" });
      });
    }
  });

  afterAll(async () => {
    for (const id of [a, b]) {
      await withTenant(id, (tx) => tx.delete(restaurants).where(eq(restaurants.id, id)));
    }
    await pool.end();
  });

  describe("RLS", () => {
    it("sans tenant, app_user ne voit aucune ligne", async () => {
      expect(await db.select().from(dishes)).toEqual([]);
    });

    it("un restaurant ne voit que ses propres plats", async () => {
      const rows = await withTenant(a, (tx) => tx.select().from(dishes));
      expect(rows.map((d) => d.name)).toEqual(["Plat A"]);
    });

    it("impossible d'écrire chez un autre restaurant", async () => {
      await expect(
        withTenant(a, (tx) => tx.insert(dishes).values({ restaurantId: b, name: "Intrus", priceTtc: "1.00" })),
      ).rejects.toThrow();
    });

    it("impossible de modifier les plats d'un autre restaurant (0 ligne touchée)", async () => {
      const updated = await withTenant(a, (tx) =>
        tx.update(dishes).set({ priceTtc: "0.01" }).where(eq(dishes.restaurantId, b)).returning(),
      );
      expect(updated).toEqual([]);
    });

    it("le tenant ne fuit pas d'une transaction à l'autre", async () => {
      await withTenant(a, async () => {});
      const res = await db.execute(sql`select current_setting('app.restaurant_id', true) as v`);
      expect([null, ""]).toContain(res.rows[0].v);
    });

    it("app_user ne peut pas désactiver le RLS", async () => {
      await expect(db.execute(sql`alter table dishes disable row level security`)).rejects.toThrow();
    });

    it("withTenant refuse un identifiant qui n'est pas un UUID", async () => {
      await expect(withTenant("' or 1=1 --", async () => {})).rejects.toThrow();
    });
  });

  describe("coffre-fort de documents", () => {
    it("stocke une facture, la met en file d'extraction, puis ignore le doublon", async () => {
      const data = fakePdf();
      const input = {
        restaurantId: a, data, filename: "metro-novembre.pdf", mimeType: "application/pdf",
        kind: "invoice" as const, source: "upload" as const,
      };
      const first = await ingestDocument(input, ingestDeps);
      expect(first.status).toBe("stored");
      const second = await ingestDocument({ ...input, filename: "copie.pdf", source: "email" }, ingestDeps);
      expect(second).toEqual({ status: "duplicate", documentId: first.status === "stored" ? first.documentId : "" });
      expect(queued.filter((q) => q.restaurantId === a)).toHaveLength(1);

      // Le même fichier chez un autre restaurant est un document distinct.
      expect((await ingestDocument({ ...input, restaurantId: b }, ingestDeps)).status).toBe("stored");

      const docs = await withTenant(a, (tx) => tx.select().from(documents));
      expect(docs).toHaveLength(1);
      expect(await store.get(docs[0].storageKey)).toEqual(data);
    });

    it("refuse un exécutable", async () => {
      const r = await ingestDocument({
        restaurantId: a, data: Buffer.from("MZ..."), filename: "facture.exe",
        mimeType: "application/x-msdownload", kind: "invoice", source: "email",
      }, ingestDeps);
      expect(r).toEqual({ status: "rejected", reason: "unsupported_type" });
    });
  });

  describe("extraction de facture", () => {
    it("lit le fichier, enregistre les lignes et passe la facture en 'extracted'", async () => {
      const r = await ingestDocument({
        restaurantId: a, data: fakePdf(), filename: "f.pdf", mimeType: "application/pdf",
        kind: "invoice", source: "upload",
      }, ingestDeps);
      if (r.status !== "stored" || !r.invoiceId) throw new Error("facture non créée");
      const invoiceId = r.invoiceId;

      const deps = { extractor: new FakeExtractor(), store };
      await extractInvoice({ restaurantId: a, invoiceId }, deps);
      await extractInvoice({ restaurantId: a, invoiceId }, deps); // rejouable sans doublons

      const { inv, lines } = await withTenant(a, async (tx) => ({
        inv: (await tx.select().from(invoices).where(eq(invoices.id, invoiceId)))[0],
        lines: await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId)),
      }));
      expect(inv.status).toBe("extracted");
      expect(lines).toHaveLength(2);

      const fromB = await withTenant(b, (tx) => tx.select().from(invoices).where(eq(invoices.id, invoiceId)));
      expect(fromB).toEqual([]);
    });
  });

  describe("réception par e-mail", () => {
    const secret = "secret-de-test";
    const domain = "factures.test";
    const deps = { ...ingestDeps, secret, domain };

    const send = async (payload: object, opts: { secret?: string; ageSeconds?: number } = {}) => {
      const raw = JSON.stringify(payload);
      const ts = String(Math.floor(Date.now() / 1000) - (opts.ageSeconds ?? 0));
      return handleInboundEmail(raw, { timestamp: ts, signature: signInbound(opts.secret ?? secret, ts, raw) }, deps);
    };

    it("range les pièces jointes dans le bon restaurant", async () => {
      const [{ inboxToken }] = await withTenant(b, (tx) =>
        tx.select({ inboxToken: restaurants.inboxToken }).from(restaurants));
      const res = await send({
        to: `Resto B <${inboxToken}@${domain}>`,
        from: "factures@metro.fr",
        attachments: [
          { filename: "facture.pdf", contentType: "application/pdf", contentBase64: fakePdf().toString("base64") },
          { filename: "logo.png", contentType: "image/png", contentBase64: randomBytes(3000).toString("base64") },
        ],
      });
      expect(res).toEqual({ status: 202, body: { accepted: 1, duplicates: 0, rejected: 1 } });
      const docs = await withTenant(b, (tx) => tx.select().from(documents).where(eq(documents.source, "email")));
      expect(docs.map((d) => [d.filename, d.sender])).toEqual([["facture.pdf", "factures@metro.fr"]]);
    });

    it("refuse une signature fausse ou une requête rejouée", async () => {
      const payload = { to: `x@${domain}`, from: "a@b.fr", attachments: [] };
      expect((await send(payload, { secret: "mauvais" })).status).toBe(401);
      expect((await send(payload, { ageSeconds: 3600 })).status).toBe(401);
    });

    it("répond 404 pour une adresse inconnue", async () => {
      const res = await send({ to: `${"0".repeat(32)}@${domain}`, from: "a@b.fr", attachments: [] });
      expect(res.status).toBe(404);
    });
  });

  describe("comptes", () => {
    it("inscrit un patron, hache le mot de passe et le rattache à son seul restaurant", async () => {
      const { createAuth } = await import("@/server/auth-config");
      const { createRestaurantForUser, membershipForUser } = await import("@/server/accounts");
      const { authUser } = await import("@/server/db/schema");
      const authApi = createAuth().api;
      const suffix = randomUUID().slice(0, 8);
      const password = "mot-de-passe-solide";

      const alice = await authApi.signUpEmail({ body: { name: "Alice", email: `alice-${suffix}@test.local`, password } });
      const bob = await authApi.signUpEmail({ body: { name: "Bob", email: `bob-${suffix}@test.local`, password } });
      const ra = await createRestaurantForUser(alice.user.id, "Chez Alice");
      const rb = await createRestaurantForUser(bob.user.id, "Chez Bob");

      try {
        expect(await membershipForUser(alice.user.id)).toEqual({ restaurantId: ra, role: "owner" });
        expect(await membershipForUser(bob.user.id)).toEqual({ restaurantId: rb, role: "owner" });

        const stored = await db.execute(sql`select password from auth_account where user_id = ${alice.user.id}`);
        expect(stored.rows[0].password).not.toContain(password); // haché, jamais en clair

        await expect(authApi.signInEmail({ body: { email: `alice-${suffix}@test.local`, password: "mauvais-mot-de-passe" } }))
          .rejects.toThrow();
        const ok = await authApi.signInEmail({ body: { email: `alice-${suffix}@test.local`, password } });
        expect(ok.user.id).toBe(alice.user.id);

        // Un mot de passe trop court est refusé.
        await expect(authApi.signUpEmail({ body: { name: "Eve", email: `eve-${suffix}@test.local`, password: "court" } }))
          .rejects.toThrow();
      } finally {
        await db.delete(authUser).where(eq(authUser.id, alice.user.id));
        await db.delete(authUser).where(eq(authUser.id, bob.user.id));
        for (const r of [ra, rb]) await withTenant(r, (tx) => tx.delete(restaurants).where(eq(restaurants.id, r)));
      }
    });
  });

  describe("file de jobs", () => {
    it("app_user peut poser et consommer un job pg-boss", async () => {
      const boss = createBoss();
      await boss.start();
      const id = await boss.send(QUEUES.extractInvoice, { restaurantId: a, invoiceId: randomUUID() });
      expect(id).toBeTruthy();
      const [job] = await boss.fetch(QUEUES.extractInvoice);
      expect(job?.id).toBe(id);
      await boss.complete(QUEUES.extractInvoice, job.id);
      await boss.stop({ graceful: false });
    });
  });
});
