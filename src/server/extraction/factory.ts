// Chooses the extractor: in-process (EXTRACTOR=fake|redteam) or the remote extraction service
// (EXTRACTION_URL). In the split deployment, only the extraction service holds the AI key.
import type { InvoiceExtractor } from "@/domain/invoice";
import { FakeExtractor } from "./fake-extractor";
import { RedTeamExtractor } from "./redteam-extractor";
import { RemoteExtractor } from "./remote";

/** The model behind the extraction service (or behind the worker in single-process mode). */
export function localExtractorFromEnv(): InvoiceExtractor {
  // TODO: real extractor, chosen by benchmark (see roadmap).
  return process.env.EXTRACTOR === "redteam" ? new RedTeamExtractor() : new FakeExtractor();
}

/** What the worker uses. */
export function extractorFromEnv(): InvoiceExtractor {
  const url = process.env.EXTRACTION_URL;
  return url ? new RemoteExtractor(url) : localExtractorFromEnv();
}
