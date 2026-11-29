import type { ExtractedInvoice, InvoiceExtractor } from "@/domain/invoice";

/**
 * Extracteur factice pour le développement et les tests : renvoie une facture fixe
 * sans appeler d'API. L'extracteur Gemini le remplacera en semaine 2.
 */
export class FakeExtractor implements InvoiceExtractor {
  readonly name = "fake";

  async extract(): Promise<ExtractedInvoice> {
    return {
      supplierName: "Fournisseur de démo",
      issuedAt: new Date().toISOString().slice(0, 10),
      totalHt: 37.5,
      lines: [
        { label: "Crème 35% 1L", qty: 6, unit: "l", unitPriceHt: 5.0, confidence: 0.95 },
        { label: "Beurre doux 1kg", qty: 1, unit: "kg", unitPriceHt: 7.5, confidence: 0.9 },
      ],
    };
  }
}
