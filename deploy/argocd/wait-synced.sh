#!/usr/bin/env bash
# Waits until Argo CD reports the application Synced and Healthy (default 10 minutes).
set -uo pipefail
deadline=$(( $(date +%s) + ${TIMEOUT:-600} ))
while [ "$(date +%s)" -lt "$deadline" ]; do
  s=$(kubectl -n argocd get application copilote -o jsonpath='{.status.sync.status}/{.status.health.status}' 2>/dev/null)
  [ "$s" = "Synced/Healthy" ] && { echo "✓ Argo CD: $s"; exit 0; }
  echo "  … $s"; sleep 10
done
kubectl -n argocd get application copilote -o jsonpath='{.status.conditions}{"\n"}{.status.operationState.message}{"\n"}'
echo "Out of sync:"
kubectl -n argocd get application copilote \
  -o jsonpath='{range .status.resources[?(@.status=="OutOfSync")]}  {.kind}/{.name}{"\n"}{end}'
exit 1
