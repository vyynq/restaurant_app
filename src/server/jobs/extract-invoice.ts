import { eq } from "drizzle-orm";
import { ExtractedInvoice, type InvoiceExtractor } from "@/domain/invoice";
import { withTenant } from "@/server/db/tenant";
import { documents, invoiceLines, invoices } from "@/server/db/schema";
import type { ExtractInvoiceJob } from "@/server/queue";
import type { ObjectStore } from "@/server/storage";
import { readDocumentContent } from "@/server/documents/content";

export interface ExtractDeps {
  extractor: InvoiceExtractor;
  store: ObjectStore;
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
    const extracted = ExtractedInvoice.parse(await deps.extractor.extract(data, source.mimeType));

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
          status: "extracted",
          issuedAt: extracted.issuedAt,
          totalHt: extracted.totalHt === null ? null : String(extracted.totalHt),
        })
        .where(eq(invoices.id, invoiceId));
    });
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
