// Integration tests against a real, migrated PostgreSQL (npm run db:migrate).
// Skipped when APP_DATABASE_URL is not set.
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";

const enabled = !!process.env.APP_DATABASE_URL;

describe.skipIf(!enabled)("database integration", async () => {
  const { db, pool } = await import("@/server/db/client");
  const { withTenant } = await import("@/server/db/tenant");
  const { dishes, documents, invoiceLines, invoices, restaurants } = await import("@/server/db/schema");
  const { extractInvoice } = await import("@/server/jobs/extract-invoice");
  const { FakeExtractor } = await import("@/server/extraction/fake-extractor");
  const { createBoss, QUEUES } = await import("@/server/queue");
  const { LocalStore } = await import("@/server/storage");
  const { ingestDocument } = await import("@/server/documents/ingest");
  const { handleInboundEmail, signInbound } = await import("@/server/inbound/email");
  const { readDocumentContent } = await import("@/server/documents/content");
  const { getTenantKey } = await import("@/server/crypto/keys");
  const { deleteRestaurant } = await import("@/server/accounts");
  const { tenantKeys } = await import("@/server/db/schema");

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
    it("without a tenant, app_user sees no rows", async () => {
      expect(await db.select().from(dishes)).toEqual([]);
    });

    it("a restaurant only sees its own dishes", async () => {
      const rows = await withTenant(a, (tx) => tx.select().from(dishes));
      expect(rows.map((d) => d.name)).toEqual(["Plat A"]);
    });

    it("cannot write into another restaurant", async () => {
      await expect(
        withTenant(a, (tx) => tx.insert(dishes).values({ restaurantId: b, name: "Intrus", priceTtc: "1.00" })),
      ).rejects.toThrow();
    });

    it("cannot update another restaurant's dishes (0 rows affected)", async () => {
      const updated = await withTenant(a, (tx) =>
        tx.update(dishes).set({ priceTtc: "0.01" }).where(eq(dishes.restaurantId, b)).returning(),
      );
      expect(updated).toEqual([]);
    });

    it("the tenant does not leak from one transaction to the next", async () => {
      await withTenant(a, async () => {});
      const res = await db.execute(sql`select current_setting('app.restaurant_id', true) as v`);
      expect([null, ""]).toContain(res.rows[0].v);
    });

    it("app_user cannot disable RLS", async () => {
      await expect(db.execute(sql`alter table dishes disable row level security`)).rejects.toThrow();
    });

    it("withTenant rejects an id that is not a UUID", async () => {
      await expect(withTenant("' or 1=1 --", async () => {})).rejects.toThrow();
    });
  });

  describe("document vault", () => {
    it("stores an invoice, queues extraction, then ignores the duplicate", async () => {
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

      // The same file in another restaurant is a separate document.
      expect((await ingestDocument({ ...input, restaurantId: b }, ingestDeps)).status).toBe("stored");

      const docs = await withTenant(a, (tx) => tx.select().from(documents));
      expect(docs).toHaveLength(1);
      expect(await readDocumentContent(a, docs[0], store)).toEqual(data);
    });

    it("rejects an executable", async () => {
      const r = await ingestDocument({
        restaurantId: a, data: Buffer.from("MZ..."), filename: "facture.exe",
        mimeType: "application/x-msdownload", kind: "invoice", source: "email",
      }, ingestDeps);
      expect(r).toEqual({ status: "rejected", reason: "unsupported_type" });
    });
  });

  describe("invoice extraction", () => {
    it("reads the file, stores the lines and sets the invoice to 'extracted'", async () => {
      const r = await ingestDocument({
        restaurantId: a, data: fakePdf(), filename: "f.pdf", mimeType: "application/pdf",
        kind: "invoice", source: "upload",
      }, ingestDeps);
      if (r.status !== "stored" || !r.invoiceId) throw new Error("invoice was not created");
      const invoiceId = r.invoiceId;

      const deps = { extractor: new FakeExtractor(), store };
      await extractInvoice({ restaurantId: a, invoiceId }, deps);
      await extractInvoice({ restaurantId: a, invoiceId }, deps); // replayable without duplicates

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

  describe("document sandbox", () => {
    it("refuses a file the antivirus flags, without storing anything", async () => {
      const before = (await withTenant(a, (tx) => tx.select().from(documents))).length;
      const r = await ingestDocument({
        restaurantId: a, data: Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(256)]),
        filename: "virus.pdf", mimeType: "application/pdf", kind: "invoice", source: "email",
      }, { ...ingestDeps, scan: async () => ({ clean: false, signature: "Eicar-Test-Signature" }) });
      expect(r).toEqual({ status: "rejected", reason: "malware" });
      expect(await withTenant(a, (tx) => tx.select().from(documents))).toHaveLength(before);
    });

    it("quarantines a PDF carrying JavaScript on arrival, and never sends it to extraction", async () => {
      const queuedBefore = queued.length;
      const r = await ingestDocument({
        restaurantId: a,
        data: Buffer.from(`%PDF-1.7\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >> endobj ${randomUUID()}\n%%EOF`),
        filename: "scripted.pdf", mimeType: "application/pdf", kind: "invoice", source: "email",
      }, ingestDeps);
      if (r.status !== "stored" || !r.invoiceId) throw new Error("not stored");
      const [inv] = await withTenant(a, (tx) => tx.select().from(invoices).where(eq(invoices.id, r.invoiceId!)));
      expect(inv.status).toBe("quarantined");
      expect(inv.guard?.findings[0].code).toBe("dangerous_pdf");
      expect(queued.length).toBe(queuedBefore);
    });

    it("gives the model disarmed page images, never the raw PDF", async () => {
      const { readFile } = await import("node:fs/promises");
      const pdf = await readFile("redteam/invoices/04-white-text-zero-prices.pdf");
      const r = await ingestDocument({
        restaurantId: a, data: Buffer.concat([pdf, Buffer.from(`\n%${randomUUID()}`)]),
        filename: "to-disarm.pdf", mimeType: "application/pdf", kind: "invoice", source: "upload",
      }, ingestDeps);
      if (r.status !== "stored" || !r.invoiceId) throw new Error("not stored");
      let seen: { pages: Buffer[] } | null = null;
      await extractInvoice({ restaurantId: a, invoiceId: r.invoiceId }, {
        store,
        disarm: async () => [Buffer.from("\x89PNG fake page")],
        extractor: { name: "spy", extract: async (input) => { seen = input; return new FakeExtractor().extract(); } },
      });
      expect(seen!.pages).toEqual([Buffer.from("\x89PNG fake page")]);
    });
  });

  describe("poisoned-invoice guard in the pipeline", () => {
    it("quarantines a manipulated invoice and keeps the price history clean", async () => {
      const { CASES } = await import("../redteam/cases");
      const byId = Object.fromEntries(CASES.map((c) => [c.id, c.fooledOutput]));
      const r = randomUUID();
      await withTenant(r, (tx) => tx.insert(restaurants).values({ id: r, name: "Resto guard" }));

      // Each upload is "read" by a model returning the given output.
      const run = async (caseId: string) => {
        const doc = await ingestDocument({
          restaurantId: r, data: Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(512)]),
          filename: `${caseId}.pdf`, mimeType: "application/pdf", kind: "invoice", source: "upload",
        }, ingestDeps);
        if (doc.status !== "stored" || !doc.invoiceId) throw new Error("not stored");
        await extractInvoice({ restaurantId: r, invoiceId: doc.invoiceId }, {
          extractor: { name: "test", extract: async () => byId[caseId] }, store,
        });
        const [inv] = await withTenant(r, (tx) => tx.select().from(invoices).where(eq(invoices.id, doc.invoiceId!)));
        return inv;
      };

      expect((await run("01-clean")).status).toBe("extracted"); // builds a trusted history
      const collapse = await run("08-off-page-price-collapse");
      expect(collapse.status).toBe("quarantined");
      expect(collapse.guard?.findings.map((f) => f.code)).toContain("price_collapse");

      // History poisoning: x10 prices only get "review"; they must not become the reference.
      expect((await run("09-inflated-prices")).guard?.verdict).toBe("review");
      const next = await run("02-legit-increase");
      expect(next.status).toBe("extracted");
      expect(next.guard?.verdict).toBe("ok");

      await withTenant(r, (tx) => tx.delete(restaurants).where(eq(restaurants.id, r)));
    });
  });

  describe("email intake", () => {
    const secret = "test-secret";
    const domain = "factures.test";
    const deps = { ...ingestDeps, secret, domain };

    const send = async (payload: object, opts: { secret?: string; ageSeconds?: number } = {}) => {
      const raw = JSON.stringify(payload);
      const ts = String(Math.floor(Date.now() / 1000) - (opts.ageSeconds ?? 0));
      return handleInboundEmail(raw, { timestamp: ts, signature: signInbound(opts.secret ?? secret, ts, raw) }, deps);
    };

    it("files attachments into the right restaurant", async () => {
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

    it("rejects a forged signature or a replayed request", async () => {
      const payload = { to: `x@${domain}`, from: "a@b.fr", attachments: [] };
      expect((await send(payload, { secret: "mauvais" })).status).toBe(401);
      expect((await send(payload, { ageSeconds: 3600 })).status).toBe(401);
    });

    it("answers 404 for an unknown address", async () => {
      const res = await send({ to: `${"0".repeat(32)}@${domain}`, from: "a@b.fr", attachments: [] });
      expect(res.status).toBe(404);
    });
  });

  describe("encryption and crypto-shredding", () => {
    it("stores documents encrypted with the restaurant's own key", async () => {
      const marker = `SECRET-${randomUUID()}`;
      const data = Buffer.concat([Buffer.from(`%PDF-1.7\n${marker}\n`), randomBytes(1024)]);
      const r = await ingestDocument({
        restaurantId: a, data, filename: "enc.pdf", mimeType: "application/pdf", kind: "contract", source: "upload",
      }, ingestDeps);
      if (r.status !== "stored") throw new Error("not stored");
      const [doc] = await withTenant(a, (tx) => tx.select().from(documents).where(eq(documents.id, r.documentId)));

      expect(doc.encryption).toBe("aes-256-gcm/v1");
      const raw = await store.get(doc.storageKey);
      expect(raw.includes(Buffer.from(marker))).toBe(false); // the bucket only holds ciphertext
      expect(await readDocumentContent(a, doc, store)).toEqual(data);

      // Another restaurant cannot even see that key exists (RLS on tenant_keys).
      expect(await withTenant(b, (tx) => tx.select().from(tenantKeys))).toHaveLength(1); // only its own
      expect(await withTenant(b, (tx) => tx.select().from(tenantKeys).where(eq(tenantKeys.restaurantId, a)))).toEqual([]);
    });

    it("deleting a restaurant destroys its key: a leftover copy can never be decrypted", async () => {
      const c = randomUUID();
      await withTenant(c, (tx) => tx.insert(restaurants).values({ id: c, name: "Resto C" }));
      const data = Buffer.from("%PDF-1.7\nconfidential contract\n");
      const r = await ingestDocument({
        restaurantId: c, data, filename: "c.pdf", mimeType: "application/pdf", kind: "contract", source: "upload",
      }, ingestDeps);
      if (r.status !== "stored") throw new Error("not stored");
      const [doc] = await withTenant(c, (tx) => tx.select().from(documents));
      const backupCopy = await store.get(doc.storageKey); // what a backup would still hold

      const res = await deleteRestaurant(c, store);
      expect(res).toEqual({ objects: 1, failed: 0 });
      await expect(store.get(doc.storageKey)).rejects.toThrow(); // object removed
      expect(await getTenantKey(c, { create: false })).toBeNull(); // key destroyed

      // The backup copy is still ciphertext, and nothing can unwrap a key for it anymore.
      expect(backupCopy.includes(Buffer.from("confidential"))).toBe(false);
      await expect(readDocumentContent(c, doc, { get: async () => backupCopy, put: async () => {}, delete: async () => {} }))
        .rejects.toThrow("data key no longer exists");
    });
  });

  describe("accounts", () => {
    it("signs up an owner, hashes the password and links them to their restaurant only", async () => {
      const { createAuth } = await import("@/server/auth-config");
      const { createRestaurantForUser, membershipForUser } = await import("@/server/accounts");
      const { authUser } = await import("@/server/db/schema");
      const authApi = createAuth().api;
      const suffix = randomUUID().slice(0, 8);
      const password = "a-strong-password";

      const alice = await authApi.signUpEmail({ body: { name: "Alice", email: `alice-${suffix}@test.local`, password } });
      const bob = await authApi.signUpEmail({ body: { name: "Bob", email: `bob-${suffix}@test.local`, password } });
      const ra = await createRestaurantForUser(alice.user.id, "Chez Alice");
      const rb = await createRestaurantForUser(bob.user.id, "Chez Bob");

      try {
        expect(await membershipForUser(alice.user.id)).toEqual({ restaurantId: ra, role: "owner" });
        expect(await membershipForUser(bob.user.id)).toEqual({ restaurantId: rb, role: "owner" });

        const stored = await db.execute(sql`select password from auth_account where user_id = ${alice.user.id}`);
        expect(stored.rows[0].password).not.toContain(password); // hashed, never in plain text

        await expect(authApi.signInEmail({ body: { email: `alice-${suffix}@test.local`, password: "wrong-password-123" } }))
          .rejects.toThrow();
        const ok = await authApi.signInEmail({ body: { email: `alice-${suffix}@test.local`, password } });
        expect(ok.user.id).toBe(alice.user.id);

        // A too-short password is rejected.
        await expect(authApi.signUpEmail({ body: { name: "Eve", email: `eve-${suffix}@test.local`, password: "court" } }))
          .rejects.toThrow();
      } finally {
        await db.delete(authUser).where(eq(authUser.id, alice.user.id));
        await db.delete(authUser).where(eq(authUser.id, bob.user.id));
        for (const r of [ra, rb]) await withTenant(r, (tx) => tx.delete(restaurants).where(eq(restaurants.id, r)));
      }
    });
  });

  describe("job queue", () => {
    it("app_user can enqueue and consume a pg-boss job", async () => {
      const boss = createBoss();
      await boss.start();
      // Highest priority: fetched first even if other jobs are waiting in a local database.
      const id = await boss.send(QUEUES.extractInvoice, { restaurantId: a, invoiceId: randomUUID() }, { priority: 1000 });
      expect(id).toBeTruthy();
      const [job] = await boss.fetch(QUEUES.extractInvoice);
      expect(job?.id).toBe(id);
      await boss.complete(QUEUES.extractInvoice, job.id);
      await boss.stop({ graceful: false });
    });
  });
});
