// Sandbox service: renders an untrusted PDF to page images (content disarm, threat T6).
//
// This is the component most likely to be exploited (a PDF parser fed attacker-controlled
// files), so it holds nothing worth stealing: no database, no keys, no secrets, no tenant id,
// and in Kubernetes no egress at all (NetworkPolicy) and a read-only root filesystem.
// If poppler is compromised, the attacker lands in an empty room.
//
//   POST /render   body: the PDF (application/pdf)   →   { pages: [base64 PNG, ...] }
import { rasterizePdf, DisarmError } from "@/server/extraction/disarm";
import { createService, HttpError, serve } from "./http";

const MAX_PDF_BYTES = 15 * 1024 * 1024;

export function createSandbox() {
  return createService({
    name: "sandbox",
    maxBodyBytes: MAX_PDF_BYTES,
    maxConcurrent: Number(process.env.SANDBOX_CONCURRENCY ?? 2),
    requestTimeoutMs: 30_000,
    routes: {
      "POST /render": async (body, req) => {
        if (req.headers["content-type"] !== "application/pdf") throw new HttpError(415, "expected application/pdf");
        if (body.subarray(0, 5).toString("latin1") !== "%PDF-") throw new HttpError(422, "not a PDF");
        try {
          const pages = await rasterizePdf(body);
          return { json: { pages: pages.map((p) => p.toString("base64")) } };
        } catch (err) {
          if (err instanceof DisarmError) throw new HttpError(422, "rendering failed");
          throw err;
        }
      },
    },
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  serve(createSandbox(), Number(process.env.PORT ?? 8081), "sandbox");
}
