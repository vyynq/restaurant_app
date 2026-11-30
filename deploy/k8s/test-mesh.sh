#!/usr/bin/env bash
# Proves the service mesh layer (MESH=1 clusters):
#   1. every Copilote pod carries a Linkerd proxy;
#   2. worker → sandbox traffic is mutual TLS, authenticated as the worker's ServiceAccount;
#   3. defense in depth: with the sandbox NetworkPolicy DELETED, the app still cannot use the
#      sandbox (403 from the identity policy), while the worker still can.
set -uo pipefail
NS=copilote
L=$(ls -t "$HOME"/.linkerd2/bin/linkerd-* | head -1)
fail=0
ok() { echo "  ✓ $1"; }
ko() { echo "  ✗ $1"; fail=1; }

# status <deployment> → HTTP status of POST http://sandbox:8081/render with a non-PDF body
status() {
  kubectl -n "$NS" exec "deploy/$1" -c "$1" -- /nodejs/bin/node -e "
    fetch('http://sandbox:8081/render', { method: 'POST', body: 'x', signal: AbortSignal.timeout(5000) })
      .then(r => console.log(r.status), () => console.log('unreachable'))" 2>/dev/null
}

echo "Mesh"
for d in app worker sandbox extraction; do
  if kubectl -n "$NS" get pod -l "app.kubernetes.io/name=$d" -o jsonpath='{.items[0].spec.initContainers[*].name} {.items[0].spec.containers[*].name}' | grep -q linkerd-proxy; then
    ok "$d has a Linkerd proxy"
  else ko "$d is not meshed"; fi
done

status worker >/dev/null # generate traffic
if "$L" diagnostics proxy-metrics -n "$NS" deploy/sandbox 2>/dev/null \
  | grep 'inbound_http_authz_allow_total' | grep -q 'client_id="worker.copilote.serviceaccount.identity'; then
  ok "sandbox saw mTLS requests authenticated as the worker"
else ko "no mTLS-authenticated worker traffic on the sandbox"; fi

echo "Defense in depth (sandbox NetworkPolicy removed)"
kubectl -n "$NS" delete networkpolicy sandbox >/dev/null
# Simulate a NetworkPolicy mistake: open the sandbox to everyone and let the app call out.
# Only Linkerd's identity policy is left between the app and the sandbox.
kubectl -n "$NS" apply -f - >/dev/null <<'YAML'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: sandbox-wide-open }
spec:
  podSelector: { matchLabels: { app.kubernetes.io/name: sandbox } }
  policyTypes: [Ingress]
  ingress: [{}]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: app-egress-wide-open }
spec:
  podSelector: { matchLabels: { app.kubernetes.io/name: app } }
  policyTypes: [Egress]
  egress: [{}]
YAML
sleep 3
s=$(status app);    [ "$s" = 403 ] && ok "app → sandbox refused by identity policy ($s)" || ko "app → sandbox answered $s, expected 403"
s=$(status worker); [ "$s" = 415 ] && ok "worker → sandbox still served ($s: reached the service)" || ko "worker → sandbox answered $s, expected 415"
kubectl -n "$NS" delete networkpolicy sandbox-wide-open app-egress-wide-open >/dev/null
# Restore: under Argo CD, selfHeal does it (and is tested separately); otherwise re-apply.
kubectl -n argocd get application copilote >/dev/null 2>&1 \
  || kubectl apply -k "$(dirname "$0")/overlays/dev-mesh" >/dev/null
exit $fail
