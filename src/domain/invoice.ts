// Contrat de l'extraction de facture, quel que soit le modèle d'IA utilisé.
import { createHash } from "node:crypto";
import { z } from "zod";

export const ExtractedLine = z.object({
  label: z.string().min(1), // libellé tel qu'écrit sur la facture
  qty: z.number().positive(),
  unit: z.string().min(1), // unité brute : "kg", "colis 5kg", "6x1L"...
  unitPriceHt: z.number().nonnegative(),
  confidence: z.number().min(0).max(1),
});

export const ExtractedInvoice = z.object({
  supplierName: z.string().nullable(),
  issuedAt: z.iso.date().nullable(),
  totalHt: z.number().nullable(),
  lines: z.array(ExtractedLine),
});
export type ExtractedInvoice = z.infer<typeof ExtractedInvoice>;

/** Toute implémentation (Gemini, autre modèle, parseur par fournisseur) respecte ce contrat. */
export interface InvoiceExtractor {
  readonly name: string;
  extract(file: Buffer, mimeType: string): Promise<ExtractedInvoice>;
}

/** Empreinte du fichier : sert à ne jamais traiter (ni payer) deux fois la même facture. */
export function fileSha256(file: Buffer): string {
  return createHash("sha256").update(file).digest("hex");
}

/** Lignes à faire relire par un humain : confiance faible ou total incohérent. */
export function linesToReview(inv: ExtractedInvoice, minConfidence = 0.8): number[] {
  const low = inv.lines.flatMap((l, i) => (l.confidence < minConfidence ? [i] : []));
  if (inv.totalHt === null) return low;
  const sum = inv.lines.reduce((s, l) => s + l.qty * l.unitPriceHt, 0);
  const tolerance = Math.max(0.05, inv.totalHt * 0.01); // 1 % ou 5 centimes
  return Math.abs(sum - inv.totalHt) > tolerance ? inv.lines.map((_, i) => i) : low;
}
