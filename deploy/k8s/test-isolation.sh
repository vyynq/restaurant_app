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

# probe <deployment> <node binary> <host> <port>  → exit 0 if the SERVICE answers within 4 s.
# A bare TCP connect is not enough: with a service mesh the local proxy accepts every
# connection, so we require an application-level answer (PostgreSQL SSLRequest reply, or an
# HTTP status below 500; a 502/503/504 comes from a proxy that could not reach the target).
probe() {
  kubectl -n "$NS" exec "deploy/$1" -c "$1" -- "$2" -e "
    const [host, port] = ['$3', $4];
    const done = (ok) => process.exit(ok ? 0 : 1);
    setTimeout(() => done(false), 4000);
    if (port === 5432) {
      const s = require('net').connect({ host, port }, () => s.write(Buffer.from([0,0,0,8,4,210,22,47])));
      s.on('data', () => done(true)); s.on('error', () => done(false)); s.on('close', () => done(false));
    } else {
      const url = port === 443 ? 'https://' + host : 'http://' + host + ':' + port + '/';
      fetch(url, { signal: AbortSignal.timeout(3500) }).then((r) => done(r.status < 500), () => done(false));
    }" >/dev/null 2>&1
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
expect allowed "app → postgres (needed)"              app "$NODE_DISTROLESS" postgres 5432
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
