#!/usr/bin/env bash
# Distributed tracing end to end: after an invoice went through the pipeline, Jaeger must
# hold ONE trace spanning the app, the worker, the sandbox and the extraction service.
set -uo pipefail
kubectl -n copilote port-forward svc/jaeger 16686:16686 > /tmp/pf-jaeger.log 2>&1 &
PF=$!; trap 'kill $PF 2>/dev/null' EXIT
sleep 3
echo "Distributed tracing (OpenTelemetry → Jaeger)"
# Jaeger v2 serves the api_v3 HTTP API (OTLP JSON); spans are grouped by trace id here.
FROM=$(date -u -d '-1 hour' +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -v-1H +%Y-%m-%dT%H:%M:%SZ)
for i in $(seq 1 12); do
  NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  if curl -s "http://localhost:16686/api/v3/traces?query.service_name=worker&query.start_time_min=$FROM&query.start_time_max=$NOW" | node -e '
    let raw = ""; process.stdin.on("data", (c) => (raw += c)).on("end", () => {
      let rs = [];
      try { rs = JSON.parse(raw).result?.resourceSpans ?? []; } catch { process.exit(1); }
      const traces = new Map();
      for (const r of rs) {
        const svc = r.resource?.attributes?.find((a) => a.key === "service.name")?.value?.stringValue ?? "?";
        for (const ss of r.scopeSpans ?? []) for (const sp of ss.spans ?? []) {
          const t = traces.get(sp.traceId) ?? { services: new Set(), ops: new Set(), n: 0 };
          t.services.add(svc); t.ops.add(sp.name); t.n++; traces.set(sp.traceId, t);
        }
      }
      for (const [id, t] of traces) {
        if (["app", "worker", "sandbox", "extraction"].every((s) => t.services.has(s))) {
          console.log(`  ✓ trace ${id}: ${t.n} spans across ${[...t.services].join(", ")}`);
          console.log(`    operations: ${[...t.ops].join(", ")}`);
          process.exit(0);
        }
      }
      process.exit(1);
    });'; then exit 0; fi
  sleep 5
done
echo "  ✗ no trace spans all four services"
echo "    services known to Jaeger: $(curl -s http://localhost:16686/api/v3/services)"
kubectl -n copilote logs deploy/jaeger -c jaeger --tail=15 || true
exit 1
