#!/usr/bin/env bash
# Runtime detection: Falco (modern eBPF) with Copilote rules; Falcosidekick forwards alerts
# to the app (POST /api/security/runtime), which stores them as security events.
# The webhook token is read from the app's own Secret (RUNTIME_ALERT_TOKEN).
set -euo pipefail
cd "$(dirname "$0")"

FALCO_CHART=https://github.com/falcosecurity/charts/releases/download/falco-9.2.2/falco-9.2.2.tgz
FALCO_CHART_SHA256=b8a1aa984c3d513ab1639be760e6a07a9eb203d4da77a45a1512d382b6d3687d

CHART=$(mktemp)
curl -fsSL -o "$CHART" "$FALCO_CHART"
ACTUAL=$( (sha256sum "$CHART" 2>/dev/null || shasum -a 256 "$CHART") | awk '{print $1}')
[ "$ACTUAL" = "$FALCO_CHART_SHA256" ] || { echo "Falco chart checksum mismatch: $ACTUAL"; exit 1; }

TOKEN=$(kubectl -n copilote get secret app-secrets -o jsonpath='{.data.RUNTIME_ALERT_TOKEN}' | base64 -d)
[ -n "$TOKEN" ] || { echo "RUNTIME_ALERT_TOKEN missing in app-secrets"; exit 1; }

echo "▸ Falco"
kubectl create namespace falco --dry-run=client -o yaml | kubectl apply -f - >/dev/null
# Falco needs kernel access: the only privileged namespace, by design.
kubectl label namespace falco pod-security.kubernetes.io/enforce=privileged --overwrite >/dev/null
helm upgrade --install falco "$CHART" -n falco -f copilote-rules.yaml \
  --set driver.kind=modern_ebpf \
  --set tty=true \
  --set falco.json_output=true \
  --set falcosidekick.enabled=true \
  --set falcosidekick.config.webhook.address=http://app.copilote.svc/api/security/runtime \
  --set falcosidekick.config.webhook.minimumpriority=warning \
  --set-string "falcosidekick.config.webhook.customHeaders=Authorization:Bearer $TOKEN" \
  --wait --timeout 8m >/dev/null
rm -f "$CHART"
echo "✓ Falco watching the copilote namespace, alerts → /api/security/runtime"
