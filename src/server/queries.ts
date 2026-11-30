import "server-only";
import { cache } from "react";
import { and, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { linesToReview } from "@/domain/invoice";
import { withTenant } from "@/server/db/tenant";
import { documents, invoiceLines, invoices, restaurants } from "@/server/db/schema";
import { getDishMargins } from "@/server/margins";

/** Memoized per request: the sidebar and the documents page both need it. */
export const getRestaurant = cache(async (restaurantId: string) => {
  const [r] = await withTenant(restaurantId, (tx) =>
    tx.select({ id: restaurants.id, name: restaurants.name, inboxToken: restaurants.inboxToken })
      .from(restaurants));
  return r ?? null;
});

export type InvoiceStatus = (typeof invoices.$inferSelect)["status"];

export async function listDocuments(restaurantId: string, limit = 100) {
  return withTenant(restaurantId, (tx) =>
    tx.select({
      id: documents.id,
      filename: documents.filename,
      kind: documents.kind,
      source: documents.source,
      sender: documents.sender,
      sizeBytes: documents.sizeBytes,
      receivedAt: documents.receivedAt,
      invoiceStatus: invoices.status,
      totalHt: invoices.totalHt,
    })
      .from(documents)
      .leftJoin(invoices, eq(invoices.documentId, documents.id))
      .orderBy(desc(documents.receivedAt))
      .limit(limit));
}

export async function getDocument(restaurantId: string, documentId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(documentId)) return null;
  return withTenant(restaurantId, async (tx) => {
    const [doc] = await tx.select().from(documents).where(eq(documents.id, documentId));
    if (!doc) return null;
    const [invoice] = await tx.select().from(invoices).where(eq(invoices.documentId, doc.id));
    const lines = invoice
      ? await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoice.id))
      : [];
    const parsed = lines.map((l) => ({
      id: l.id,
      label: l.rawLabel,
      qty: Number(l.qty),
      unit: l.unit,
      unitPriceHt: Number(l.unitPriceHt),
      confidence: l.confidence ?? 0,
    }));
    const toReview = invoice
      ? new Set(linesToReview({
        supplierName: null,
        issuedAt: null,
        totalHt: invoice.totalHt === null ? null : Number(invoice.totalHt),
        lines: parsed.map((l) => ({ ...l, label: l.label })),
      }))
      : new Set<number>();
    return {
      doc,
      invoice: invoice ?? null,
      lines: parsed.map((l, i) => ({ ...l, totalHt: l.qty * l.unitPriceHt, needsReview: toReview.has(i) })),
    };
  });
}

export async function getOverview(restaurantId: string) {
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const [margins, counts, recent] = await Promise.all([
    getDishMargins(restaurantId),
    withTenant(restaurantId, async (tx) => {
      const [month] = await tx.select({ n: count() }).from(documents)
        .where(gte(documents.receivedAt, startOfMonth));
      const [pending] = await tx.select({ n: count() }).from(invoices)
        .where(inArray(invoices.status, ["extracted", "quarantined"]));
      const [spend] = await tx.select({ total: sql<string | null>`sum(${invoices.totalHt})` }).from(invoices)
        .innerJoin(documents, eq(documents.id, invoices.documentId))
        .where(and(gte(documents.receivedAt, startOfMonth)));
      return { documentsThisMonth: month.n, invoicesToReview: pending.n, spendThisMonth: Number(spend.total ?? 0) };
    }),
    listDocuments(restaurantId, 5),
  ]);

  // Sales-weighted averages: a dish sold 400 times weighs more than one sold 20 times.
  const sold = margins.rows.filter((r) => r.qtySold > 0);
  const revenue = sold.reduce((s, r) => s + r.priceHt * r.qtySold, 0);
  const cost = sold.reduce((s, r) => s + r.cost * r.qtySold, 0);

  return {
    ...counts,
    marginPct: revenue > 0 ? ((revenue - cost) / revenue) * 100 : null,
    foodCostPct: revenue > 0 ? (cost / revenue) * 100 : null,
    dishes: margins.rows,
    threshold: margins.threshold,
    recentDocuments: recent,
  };
}
