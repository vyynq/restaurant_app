#!/usr/bin/env bash
# Distributed tracing end to end: after an invoice went through the pipeline, Jaeger must
# hold ONE trace spanning the app, the worker, the sandbox and the extraction service.
set -uo pipefail
kubectl -n copilote port-forward svc/jaeger 16686:16686 > /tmp/pf-jaeger.log 2>&1 &
PF=$!; trap 'kill $PF 2>/dev/null' EXIT
sleep 3
echo "Distributed tracing (OpenTelemetry → Jaeger)"
for i in $(seq 1 12); do
  if curl -sf "http://localhost:16686/api/traces?service=worker&limit=50&lookback=1h" | node -e '
    let raw = ""; process.stdin.on("data", (c) => (raw += c)).on("end", () => {
      const traces = JSON.parse(raw).data ?? [];
      const want = ["app", "worker", "sandbox", "extraction"];
      for (const t of traces) {
        const services = new Set(Object.values(t.processes).map((p) => p.serviceName));
        if (want.every((s) => services.has(s))) {
          const names = [...new Set(t.spans.map((s) => s.operationName))].join(", ");
          console.log(`  ✓ trace ${t.traceID}: ${t.spans.length} spans across ${[...services].join(" → ")}`);
          console.log(`    operations: ${names}`);
          process.exit(0);
        }
      }
      process.exit(1);
    });'; then exit 0; fi
  sleep 5
done
echo "  ✗ no trace spans all four services"; exit 1
