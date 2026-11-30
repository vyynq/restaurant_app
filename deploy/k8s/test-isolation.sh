#!/usr/bin/env bash
# Proves the cluster's isolation from the inside: every blocked flow must fail, every needed
# flow must work (positive controls, so a broken cluster cannot pass by blocking everything).
set -uo pipefail
NS=copilote
fail=0
NODE_DISTROLESS=/nodejs/bin/node # app, worker, extraction images
NODE_SLIM=node                    # sandbox image

ip_of() { kubectl -n "$NS" get svc "$1" -o jsonpath='{.spec.clusterIP}'; }
PG=$(ip_of postgres); SANDBOX=$(ip_of sandbox); APP=$(ip_of app)

# probe <deployment> <node binary> <host> <port>  → exit 0 if a TCP connection opens within 4 s
probe() {
  kubectl -n "$NS" exec "deploy/$1" -c "$1" -- "$2" -e "
    const s = require('net').connect({ host: '$3', port: $4 });
    s.setTimeout(4000, () => process.exit(1));
    s.on('connect', () => process.exit(0));
    s.on('error', () => process.exit(1));" >/dev/null 2>&1
}

expect() { # expect <allowed|blocked> <description> <probe args...>
  local want=$1 what=$2; shift 2
  if probe "$@"; then got=allowed; else got=blocked; fi
  if [ "$got" = "$want" ]; then echo "  ✓ $what: $got"; else echo "  ✗ $what: $got, expected $want"; fail=1; fi
}

echo "Network policies"
expect allowed "worker → sandbox (needed)"            worker "$NODE_DISTROLESS" sandbox 8081
expect allowed "worker → extraction (needed)"         worker "$NODE_DISTROLESS" extraction 8082
expect allowed "worker → postgres (needed)"           worker "$NODE_DISTROLESS" postgres 5432
expect blocked "sandbox → internet"                   sandbox "$NODE_SLIM" 1.1.1.1 443
expect blocked "sandbox → postgres"                   sandbox "$NODE_SLIM" "$PG" 5432
expect blocked "sandbox → app"                        sandbox "$NODE_SLIM" "$APP" 80
expect blocked "extraction → postgres"                extraction "$NODE_DISTROLESS" "$PG" 5432
expect blocked "app → sandbox (only the worker may)"  app "$NODE_DISTROLESS" "$SANDBOX" 8081
expect blocked "worker → internet (holds the master key)" worker "$NODE_DISTROLESS" 1.1.1.1 443

echo "Pod Security Admission (restricted)"
if kubectl -n "$NS" run psa-probe --image=busybox --restart=Never --privileged --dry-run=server >/dev/null 2>&1; then
  echo "  ✗ a privileged pod was admitted"; fail=1
else echo "  ✓ privileged pod refused"; fi
if kubectl -n "$NS" run psa-probe --image=busybox --restart=Never --dry-run=server >/dev/null 2>&1; then
  echo "  ✗ a pod running as root without seccomp was admitted"; fail=1
else echo "  ✓ root pod without seccomp refused"; fi

echo "Secrets"
if kubectl -n "$NS" get deploy sandbox -o json | grep -q 'secretRef\|secretKeyRef'; then
  echo "  ✗ sandbox references a secret"; fail=1
else echo "  ✓ sandbox has no secret at all"; fi
if kubectl -n "$NS" get deploy extraction -o json | grep -q 'MASTER_KEY\|DATABASE_URL\|worker-secrets\|app-secrets'; then
  echo "  ✗ extraction can see database or master-key secrets"; fail=1
else echo "  ✓ extraction holds neither database access nor the master key"; fi

exit $fail
