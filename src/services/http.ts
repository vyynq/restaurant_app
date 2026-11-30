// Minimal HTTP runtime shared by the satellite services (sandbox, extraction).
// Deliberately framework-free: a few hundred lines we can audit, no dependency to patch.
//
// What every service gets:
//   - GET /healthz for the orchestrator's probes;
//   - a hard request-body limit, checked while streaming (no unbounded buffering);
//   - a concurrency cap: beyond it the service answers 503 instead of queueing (DoS, T12);
//   - JSON errors without stack traces, and logs without request bodies (they hold invoices).
import { contextFrom, SpanKind, startTelemetry, stopTelemetry, withSpan } from "@/server/telemetry";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export type Handler = (body: Buffer, req: IncomingMessage) => Promise<{ status?: number; json: unknown }>;

export interface ServiceOptions {
  name: string;
  routes: Record<string, Handler>; // "POST /render"
  maxBodyBytes: number;
  maxConcurrent: number;
  requestTimeoutMs: number;
}

async function readBody(req: IncomingMessage, max: number): Promise<Buffer> {
  const declared = Number(req.headers["content-length"] ?? 0);
  if (declared > max) throw new HttpError(413, "payload too large");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > max) throw new HttpError(413, "payload too large");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

function send(res: ServerResponse, status: number, json: unknown) {
  const body = JSON.stringify(json);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

export function createService(o: ServiceOptions): Server {
  let inFlight = 0;
  const server = createServer(async (req, res) => {
    const started = Date.now();
    const route = `${req.method} ${req.url?.split("?")[0]}`;
    if (route === "GET /healthz") return send(res, 200, { ok: true, service: o.name, inFlight });

    const handler = o.routes[route];
    if (!handler) return send(res, 404, { error: "not found" });
    if (inFlight >= o.maxConcurrent) return send(res, 503, { error: "busy" });

    inFlight++;
    let status = 500;
    try {
      const body = await readBody(req, o.maxBodyBytes);
      // Server span, child of the caller's span when a traceparent header is present.
      const out = await withSpan(route, { "http.request.method": req.method ?? "", "copilote.body_bytes": body.length },
        async (span) => {
          const r = await handler(body, req);
          span.setAttribute("http.response.status_code", r.status ?? 200);
          return r;
        }, { kind: SpanKind.SERVER, parent: contextFrom(req.headers) });
      status = out.status ?? 200;
      send(res, status, out.json);
    } catch (err) {
      status = err instanceof HttpError ? err.status : 500;
      // Internal errors stay internal: the caller gets a generic message.
      const message = err instanceof HttpError ? err.message : "internal error";
      if (!(err instanceof HttpError)) console.error(`[${o.name}]`, err instanceof Error ? err.message : err);
      if (!res.headersSent) send(res, status, { error: message });
    } finally {
      inFlight--;
      console.log(JSON.stringify({ service: o.name, route, status, ms: Date.now() - started }));
    }
  });
  server.requestTimeout = o.requestTimeoutMs;
  server.headersTimeout = Math.min(o.requestTimeoutMs, 10_000);
  return server;
}

/** Starts a service and stops it cleanly on SIGTERM (Kubernetes rolling updates). */
export function serve(server: Server, port: number, name: string) {
  startTelemetry(name);
  server.listen(port, "0.0.0.0", () => console.log(`${name} listening on :${port}`));
  const stop = () => server.close(() => void stopTelemetry().then(() => process.exit(0)));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
