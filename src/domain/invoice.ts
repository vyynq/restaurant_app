// Invoice extraction contract, whatever AI model is used.
import { createHash } from "node:crypto";
import { z } from "zod";

export const ExtractedLine = z.object({
  label: z.string().min(1), // label exactly as printed on the invoice
  qty: z.number().positive(),
  unit: z.string().min(1), // raw unit: "kg", "5kg case", "6x1L"...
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

/**
 * What an extractor receives. Models must read `pages` (disarmed PNG renderings: only what a
 * person can see). `original` is only available to in-process parsers (e.g. structured
 * e-invoices): the remote extraction service never receives the original file, only its hash.
 */
export interface ExtractionInput {
  original?: Buffer;
  originalSha256: string;
  mimeType: string;
  pages: Buffer[];
}

/** Every implementation (Gemini, another model, a per-supplier parser) honors this contract. */
export interface InvoiceExtractor {
  readonly name: string;
  extract(input: ExtractionInput): Promise<ExtractedInvoice>;
}

/** File fingerprint: ensures the same invoice is never processed (or paid for) twice. */
export function fileSha256(file: Buffer): string {
  return createHash("sha256").update(file).digest("hex");
}

/** Lines a human should review: low confidence or inconsistent total. */
export function linesToReview(inv: ExtractedInvoice, minConfidence = 0.8): number[] {
  const low = inv.lines.flatMap((l, i) => (l.confidence < minConfidence ? [i] : []));
  if (inv.totalHt === null) return low;
  const sum = inv.lines.reduce((s, l) => s + l.qty * l.unitPriceHt, 0);
  const tolerance = Math.max(0.05, inv.totalHt * 0.01); // 1 % ou 5 centimes
  return Math.abs(sum - inv.totalHt) > tolerance ? inv.lines.map((_, i) => i) : low;
}
