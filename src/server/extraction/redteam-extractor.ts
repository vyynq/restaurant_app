// Development-only extractor for demos of threat T7 (EXTRACTOR=redteam).
// For a PDF of the red-team corpus, it returns what a FOOLED model would return, so the guard
// and the quarantine screen can be seen end to end without any AI provider. Any other file
// falls back to the fixed fake invoice.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileSha256, type ExtractedInvoice, type ExtractionInput, type InvoiceExtractor } from "@/domain/invoice";
import { CASES } from "../../../redteam/cases";
import { FakeExtractor } from "./fake-extractor";

export class RedTeamExtractor implements InvoiceExtractor {
  readonly name = "redteam-simulated";
  private byHash: Promise<Map<string, ExtractedInvoice>>;
  private fallback = new FakeExtractor();

  constructor(dir = path.join(process.cwd(), "redteam", "invoices")) {
    this.byHash = (async () => {
      const map = new Map<string, ExtractedInvoice>();
      for (const c of CASES) {
        try {
          const pdf = await readFile(path.join(dir, `${c.id}.pdf`));
          map.set(fileSha256(pdf), c.fooledOutput);
        } catch {
          // corpus not generated: fall back for every file
        }
      }
      return map;
    })();
  }

  async extract({ originalSha256 }: ExtractionInput): Promise<ExtractedInvoice> {
    const hit = (await this.byHash).get(originalSha256);
    return hit ?? this.fallback.extract();
  }
}
