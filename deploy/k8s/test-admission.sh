#!/usr/bin/env bash
# Proves admission control: a pod is admitted only with an image signed by our CI.
# Each case is a server-side dry run (full admission chain, nothing is created).
#   UNSIGNED_IMAGE=<an image in our registry that was pushed without a signature>
set -uo pipefail
NS=copilote
fail=0

try() { # try <image> → prints the API server's answer
  kubectl -n "$NS" apply --dry-run=server -o name -f - 2>&1 <<YAML
apiVersion: v1
kind: Pod
metadata: { name: admission-probe, labels: { app.kubernetes.io/name: admission-probe } }
spec:
  automountServiceAccountToken: false
  securityContext: { runAsNonRoot: true, runAsUser: 65532, seccompProfile: { type: RuntimeDefault } }
  containers:
    - name: probe
      image: $1
      securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL] } }
YAML
}

expect() { # expect <admitted|denied> <description> <image> [pattern the denial must mention]
  out=$(try "$3"); if printf '%s' "$out" | grep -q "pod/admission-probe"; then got=admitted; else got=denied; fi
  if [ "$got" = "$1" ] && { [ -z "${4:-}" ] || printf '%s' "$out" | grep -qi "$4"; }; then
    echo "  ✓ $2: $got"
  else
    echo "  ✗ $2: $got, expected $1"; echo "$out" | sed 's/^/      /' | head -5; fail=1
  fi
}

echo "Admission control (Kyverno + cosign)"
expect admitted "image signed by our CI on main"            "${SIGNED_IMAGE:-ghcr.io/vyynq/restaurant_app/sandbox:latest}"
expect denied   "unsigned image in our own registry"         "${UNSIGNED_IMAGE:?}" "signature\|verif"
expect denied   "image from another registry (Docker Hub)"  "docker.io/library/busybox:1.37" "registr"
exit $fail
