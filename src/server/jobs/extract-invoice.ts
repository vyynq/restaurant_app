import { eq } from "drizzle-orm";
import { ExtractedInvoice, type InvoiceExtractor } from "@/domain/invoice";
import { withTenant } from "@/server/db/tenant";
import { documents, invoiceLines, invoices } from "@/server/db/schema";
import type { ExtractInvoiceJob } from "@/server/queue";
import type { ObjectStore } from "@/server/storage";

export interface ExtractDeps {
  extractor: InvoiceExtractor;
  store: ObjectStore;
}

/**
 * Extrait les lignes d'une facture et les enregistre, à valider ensuite par le restaurateur.
 * L'appel au modèle se fait HORS transaction : on ne garde pas une connexion
 * ouverte pendant les ~20 s d'un appel d'API.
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
      .select({ storageKey: documents.storageKey, mimeType: documents.mimeType })
      .from(documents)
      .where(eq(documents.id, row.documentId));
    return doc;
  });
  if (!source) throw new Error(`Facture ${invoiceId} introuvable pour ce restaurant`);

  try {
    const data = await deps.store.get(source.storageKey);
    const extracted = ExtractedInvoice.parse(await deps.extractor.extract(data, source.mimeType));

    await withTenant(restaurantId, async (tx) => {
      await tx.delete(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId)); // job rejouable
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
    throw err; // pg-boss réessaiera selon la politique de la file
  }
}
