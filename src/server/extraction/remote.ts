// Clients for the satellite services. The worker stays the only component that holds tenant
// keys and talks to the database; the services receive the minimum and return untrusted data
// (responses are validated, and extraction results still go through the guard).
import { ExtractedInvoice, type ExtractionInput, type InvoiceExtractor } from "@/domain/invoice";
import { z } from "zod";
import { currentTraceHeaders, SpanKind, withSpan } from "@/server/telemetry";

const Pages = z.object({ pages: z.array(z.string().max(20 * 1024 * 1024)).min(1).max(10) });

async function call(url: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
  const target = new URL(url);
  return withSpan(`POST ${target.pathname}`, { "server.address": target.hostname, "http.request.method": "POST" }, async (span) => {
    // traceparent: the service continues this trace.
    const headers = { ...(init.headers as Record<string, string>), ...currentTraceHeaders() };
    const res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) });
    span.setAttribute("http.response.status_code", res.status);
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${target.pathname} answered ${res.status}: ${(body as { error?: string } | null)?.error ?? "no body"}`);
    return body;
  }, { kind: SpanKind.CLIENT });
}

/** Disarm through the sandbox service (SANDBOX_URL). */
export function remoteDisarm(baseUrl: string) {
  return async (pdf: Buffer): Promise<Buffer[]> => {
    const body = Pages.parse(await call(`${baseUrl}/render`, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: new Uint8Array(pdf),
    }, 40_000));
    return body.pages.map((p) => Buffer.from(p, "base64"));
  };
}

/** Extraction through the extraction service (EXTRACTION_URL). Never sends the original file. */
export class RemoteExtractor implements InvoiceExtractor {
  readonly name = "remote";
  constructor(private readonly baseUrl: string) {}

  async extract(input: ExtractionInput): Promise<ExtractedInvoice> {
    const out = await call(`${this.baseUrl}/extract`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        originalSha256: input.originalSha256,
        mimeType: input.mimeType,
        pages: input.pages.map((p) => p.toString("base64")),
      }),
    }, 120_000);
    return ExtractedInvoice.parse(out);
  }
}
