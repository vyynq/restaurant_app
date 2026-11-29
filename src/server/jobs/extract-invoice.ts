import { eq } from "drizzle-orm";
import { ExtractedInvoice, type InvoiceExtractor } from "@/domain/invoice";
import { withTenant } from "@/server/db/tenant";
import { invoiceLines, invoices } from "@/server/db/schema";
import type { ExtractInvoiceJob } from "@/server/queue";

export interface ExtractDeps {
  extractor: InvoiceExtractor;
  loadFile: (fileKey: string) => Promise<{ data: Buffer; mimeType: string }>;
}

/**
 * Extrait les lignes d'une facture et les enregistre, à valider ensuite par le restaurateur.
 * L'appel au modèle se fait HORS transaction : on ne garde pas une connexion
 * ouverte pendant les ~20 s d'un appel d'API.
 */
export async function extractInvoice({ restaurantId, invoiceId }: ExtractInvoiceJob, deps: ExtractDeps) {
  const invoice = await withTenant(restaurantId, async (tx) => {
    const [row] = await tx
      .update(invoices)
      .set({ status: "extracting", error: null })
      .where(eq(invoices.id, invoiceId))
      .returning();
    return row;
  });
  if (!invoice) throw new Error(`Facture ${invoiceId} introuvable pour ce restaurant`);

  try {
    const file = await deps.loadFile(invoice.fileKey);
    const extracted = ExtractedInvoice.parse(await deps.extractor.extract(file.data, file.mimeType));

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
