// Distributed tracing (OpenTelemetry). One invoice = one trace across four processes:
//   app (upload) → PostgreSQL queue → worker → sandbox (render) → extraction (model) → guard.
//
// Spans are created explicitly at the few places that matter instead of auto-instrumenting
// every library: it survives bundling (esbuild, Next.js), and we choose what leaves the
// process. Context crosses process boundaries in W3C `traceparent` form: HTTP headers to
// the services, and a field of the pg-boss job between app and worker.
//
// Privacy: span attributes carry ids, sizes and outcomes, never file names, labels or prices.
// Disabled (no-op) unless OTEL_EXPORTER_OTLP_ENDPOINT is set.
import { context, propagation, trace, SpanKind, SpanStatusCode, type Attributes, type Context, type Span } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchSpanProcessor, TracerProvider } from "@opentelemetry/sdk-trace";

export { SpanKind };

const g = globalThis as unknown as { copiloteTracing?: TracerProvider };

export function startTelemetry(serviceName: string): void {
  if (g.copiloteTracing || !process.env.OTEL_EXPORTER_OTLP_ENDPOINT) return;
  const provider = new TracerProvider({
    resource: resourceFromAttributes({ "service.name": serviceName, "service.namespace": "copilote" }),
    spanProcessors: [new BatchSpanProcessor({ exporter: new OTLPTraceExporter(), scheduledDelayMillis: 2000 })],
  });
  trace.setGlobalTracerProvider(provider);
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  g.copiloteTracing = provider;
}

export async function stopTelemetry(): Promise<void> {
  await g.copiloteTracing?.shutdown().catch(() => {});
}

/** Runs `fn` inside a span; errors are recorded and re-thrown. */
export function withSpan<T>(
  name: string,
  attributes: Attributes,
  fn: (span: Span) => Promise<T>,
  options: { kind?: SpanKind; parent?: Context } = {},
): Promise<T> {
  return trace.getTracer("copilote").startActiveSpan(
    name,
    { kind: options.kind ?? SpanKind.INTERNAL, attributes },
    options.parent ?? context.active(),
    async (span) => {
      try {
        return await fn(span);
      } catch (err) {
        span.recordException(err instanceof Error ? err : new Error(String(err)));
        span.setStatus({ code: SpanStatusCode.ERROR });
        throw err;
      } finally {
        span.end();
      }
    },
  );
}

/** The current trace context as W3C headers (`traceparent`), to hand to another process. */
export function currentTraceHeaders(): Record<string, string> {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  return carrier;
}

/** Context received from another process (HTTP headers or a job field). */
export function contextFrom(carrier: Record<string, string | string[] | undefined> | undefined): Context {
  return propagation.extract(context.active(), carrier ?? {});
}
