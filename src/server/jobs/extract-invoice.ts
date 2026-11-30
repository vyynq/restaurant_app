import { logSecurityEvent } from "@/server/security/events";
import { and, desc, eq, ne, or, sql } from "drizzle-orm";
import { guardInvoice, normalizeLabel } from "@/domain/invoice-guard";
import { ExtractedInvoice, fileSha256, type InvoiceExtractor } from "@/domain/invoice";
import { withTenant } from "@/server/db/tenant";
import { documents, invoiceLines, invoices } from "@/server/db/schema";
import type { ExtractInvoiceJob } from "@/server/queue";
import type { ObjectStore } from "@/server/storage";
import { readDocumentContent } from "@/server/documents/content";

export interface ExtractDeps {
  extractor: InvoiceExtractor;
  store: ObjectStore;
  /** Renders a PDF to page images (content disarm). Null: pages are not produced. */
  disarm?: ((pdf: Buffer) => Promise<Buffer[]>) | null;
}

/**
 * Extracts an invoice's lines and stores them, for the restaurant owner to validate.
 * The model call happens OUTSIDE any transaction: no connection is held open
 * during the ~20 s of an API call.
 */
export async function extractInvoice({ restaurantId, invoiceId }: ExtractInvoiceJob, deps: ExtractDeps) {
  const source = await withTenant(restaurantId, async (tx) => {
    const [row] = await tx
      .update(invoices)
      .set({ status: "extracting", error: null })
      .where(eq(invoices.id, invoiceId))
      .returning({ documentId: invoices.documentId });
    if (!row) return null;
    const [doc] = await tx
      .select({
        storageKey: documents.storageKey, mimeType: documents.mimeType,
        sha256: documents.sha256, encryption: documents.encryption,
      })
      .from(documents)
      .where(eq(documents.id, row.documentId));
    return doc;
  });
  if (!source) throw new Error(`Invoice ${invoiceId} not found for this restaurant`);

  try {
    const data = await readDocumentContent(restaurantId, source, deps.store);
    // The model only ever sees disarmed page images of a PDF (threats T6, T7).
    const pages = source.mimeType === "application/pdf"
      ? (deps.disarm ? await deps.disarm(data) : [])
      : [data];
    const extracted = ExtractedInvoice.parse(await deps.extractor.extract({ original: data, originalSha256: fileSha256(data), mimeType: source.mimeType, pages }));

    const guard = guardInvoice(extracted, await priceHistory(restaurantId, invoiceId));

    await withTenant(restaurantId, async (tx) => {
      await tx.delete(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId)); // job can be replayed
      if (extracted.lines.length > 0) {
        await tx.insert(invoiceLines).values(
          extracted.lines.map((l) => ({
            restaurantId,
            invoiceId,
            rawLabel: l.label,
            qty: String(l.qty),
            unit: l.unit,
            unitPriceHt: String(l.unitPriceHt),
            confidence: l.confidence,
          })),
        );
      }
      await tx
        .update(invoices)
        .set({
          // A quarantined invoice keeps its lines as evidence but is never used for prices.
          status: guard.verdict === "quarantine" ? "quarantined" : "extracted",
          guard,
          issuedAt: extracted.issuedAt,
          totalHt: extracted.totalHt === null ? null : String(extracted.totalHt),
        })
        .where(eq(invoices.id, invoiceId));
    });
    if (guard.verdict !== "ok") {
      await logSecurityEvent({
        type: guard.verdict === "quarantine" ? "invoice.quarantined" : "invoice.flagged",
        severity: guard.verdict === "quarantine" ? "medium" : "low",
        restaurantId,
        details: { invoiceId, codes: [...new Set(guard.findings.map((f) => f.code))] },
      });
    }
    return { lines: extracted.lines.length };
  } catch (err) {
    await withTenant(restaurantId, (tx) =>
      tx
        .update(invoices)
        .set({ status: "failed", error: err instanceof Error ? err.message : String(err) })
        .where(eq(invoices.id, invoiceId)),
    );
    throw err; // pg-boss retries according to the queue policy
  }
}

/**
 * Last unit price paid per normalized label, from this restaurant's other invoices.
 * The attacker controls the new document, not this history: the guard relies on it.
 *
 * Only TRUSTED invoices count: validated by a person, or judged clean by the guard.
 * Invoices under review or quarantined are excluded, otherwise a poisoned invoice that only
 * got "review" (e.g. prices x10) would become the reference and make the next legitimate
 * invoice look manipulated (history poisoning, found by the red-team run).
 */
async function priceHistory(restaurantId: string, excludeInvoiceId: string): Promise<Map<string, number>> {
  const rows = await withTenant(restaurantId, (tx) =>
    tx.select({ label: invoiceLines.rawLabel, price: invoiceLines.unitPriceHt })
      .from(invoiceLines)
      .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
      .where(and(
        ne(invoices.id, excludeInvoiceId),
        or(
          eq(invoices.status, "validated"),
          and(eq(invoices.status, "extracted"), sql`${invoices.guard}->>'verdict' = 'ok'`),
        ),
      ))
      .orderBy(desc(invoices.issuedAt), desc(invoices.createdAt))
      .limit(5000));
  const history = new Map<string, number>();
  for (const r of rows) {
    const key = normalizeLabel(r.label);
    if (!history.has(key)) history.set(key, Number(r.price)); // rows are newest first
  }
  return history;
}
