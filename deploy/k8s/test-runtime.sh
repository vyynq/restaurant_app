#!/usr/bin/env bash
# Runtime detection end to end: an attacker-like shell in the PDF sandbox must surface as a
# detection alert (Falco → Falcosidekick → app → security_events → rule R9) within 2 min.
# Needs DETECTOR_DATABASE_URL pointing at the cluster's database (port-forward).
set -uo pipefail
cd "$(dirname "$0")/../.."
echo "Runtime detection (Falco)"
kubectl -n copilote exec deploy/sandbox -c sandbox -- sh -c 'id > /dev/null; cat /etc/hostname > /dev/null'
for i in $(seq 1 24); do
  if npx tsx scripts/detect.ts --all 2>/dev/null | grep -q "R9-runtime"; then
    npx tsx scripts/detect.ts --all 2>/dev/null | grep "R9-runtime" | head -3
    echo "  ✓ shell in the sandbox detected and alerted (rule R9) after ~$((i*5))s"
    exit 0
  fi
  sleep 5
done
echo "  ✗ no runtime alert"; kubectl -n falco logs -l app.kubernetes.io/name=falco --tail=20 -c falco || true
kubectl -n falco logs -l app.kubernetes.io/name=falcosidekick --tail=20 || true
exit 1
