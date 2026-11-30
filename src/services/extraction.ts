// Extraction service: reads disarmed page images with an AI model and returns structured lines.
//
// It is the only component holding the AI provider key, and it holds nothing else: no
// database, no tenant keys, never the original file (only page images and the file hash).
// Its egress is limited to the AI provider. Its output is untrusted by design: the worker
// validates the schema and runs the guard (threat T7).
//
//   POST /extract   { originalSha256, mimeType, pages: [base64 PNG] }   →   ExtractedInvoice
import { z } from "zod";
import { localExtractorFromEnv } from "@/server/extraction/factory";
import type { InvoiceExtractor } from "@/domain/invoice";
import { createService, HttpError, serve } from "./http";

const Request = z.object({
  originalSha256: z.string().regex(/^[0-9a-f]{64}$/),
  mimeType: z.string().max(100),
  pages: z.array(z.string()).max(10),
});

export function createExtractionService(extractor: InvoiceExtractor = localExtractorFromEnv()) {
  return createService({
    name: "extraction",
    maxBodyBytes: 40 * 1024 * 1024,
    maxConcurrent: Number(process.env.EXTRACTION_CONCURRENCY ?? 4),
    requestTimeoutMs: 120_000,
    routes: {
      "POST /extract": async (body) => {
        let parsed: z.infer<typeof Request>;
        try {
          parsed = Request.parse(JSON.parse(body.toString("utf8")));
        } catch {
          throw new HttpError(400, "invalid request");
        }
        const result = await extractor.extract({
          originalSha256: parsed.originalSha256,
          mimeType: parsed.mimeType,
          pages: parsed.pages.map((p) => Buffer.from(p, "base64")),
        });
        return { json: result };
      },
    },
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  serve(createExtractionService(), Number(process.env.PORT ?? 8082), "extraction");
}
