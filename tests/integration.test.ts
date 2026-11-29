// Tests d'intégration sur un vrai PostgreSQL migré (npm run db:migrate).
// Ignorés si APP_DATABASE_URL n'est pas défini.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";

const enabled = !!process.env.APP_DATABASE_URL;

describe.skipIf(!enabled)("intégration base de données", async () => {
  const { db, pool } = await import("@/server/db/client");
  const { withTenant } = await import("@/server/db/tenant");
  const { dishes, invoiceLines, invoices, restaurants } = await import("@/server/db/schema");
  const { extractInvoice } = await import("@/server/jobs/extract-invoice");
  const { FakeExtractor } = await import("@/server/extraction/fake-extractor");
  const { createBoss, QUEUES } = await import("@/server/queue");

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

  describe("extraction de facture", () => {
    it("enregistre les lignes extraites et passe la facture en 'extracted'", async () => {
      const invoiceId = await withTenant(a, async (tx) => {
        const [inv] = await tx
          .insert(invoices)
          .values({ restaurantId: a, fileKey: "test.pdf", fileSha256: randomUUID() })
          .returning();
        return inv.id;
      });

      const deps = {
        extractor: new FakeExtractor(),
        loadFile: async () => ({ data: Buffer.from("pdf"), mimeType: "application/pdf" }),
      };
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
