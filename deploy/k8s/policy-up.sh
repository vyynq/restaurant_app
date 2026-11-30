#!/usr/bin/env bash
# Installs Kyverno (pinned release, manifest checked against its SHA-256) and the
# supply-chain policy. A read-only registry token lets Kyverno fetch signatures:
#   GHCR_USER=<github user> GHCR_TOKEN=<token with read:packages> deploy/k8s/policy-up.sh
set -euo pipefail
cd "$(dirname "$0")"

KYVERNO_VERSION=v1.19.2
KYVERNO_SHA256=4f785937dc7fe49a0731108b15def1538923c73d9236255bc69d94d498037969

if ! kubectl get ns kyverno >/dev/null 2>&1; then
  echo "▸ Kyverno $KYVERNO_VERSION"
  TMP=$(mktemp)
  curl -fsSL -o "$TMP" "https://github.com/kyverno/kyverno/releases/download/$KYVERNO_VERSION/install.yaml"
  ACTUAL=$( (sha256sum "$TMP" 2>/dev/null || shasum -a 256 "$TMP") | awk '{print $1}')
  [ "$ACTUAL" = "$KYVERNO_SHA256" ] || { echo "Kyverno manifest checksum mismatch: $ACTUAL"; exit 1; }
  kubectl apply --server-side -f "$TMP" >/dev/null
  rm -f "$TMP"
fi
for d in kyverno-admission-controller kyverno-background-controller kyverno-cleanup-controller kyverno-reports-controller; do
  kubectl -n kyverno rollout status deployment/"$d" --timeout=240s >/dev/null
done
echo "✓ Kyverno ready"

kubectl -n kyverno create secret docker-registry ghcr-pull --docker-server=ghcr.io \
  --docker-username="${GHCR_USER:?}" --docker-password="${GHCR_TOKEN:?}" \
  --dry-run=client -o yaml | kubectl apply -f - >/dev/null
# The admission webhook can lag a few seconds behind the rollout: retry.
for i in $(seq 1 20); do
  kubectl apply -f policies/signed-images.yaml >/dev/null 2>&1 && break
  [ "$i" = 20 ] && kubectl apply -f policies/signed-images.yaml
  sleep 5
done
kubectl wait --for=condition=Ready clusterpolicy/copilote-supply-chain --timeout=120s >/dev/null
echo "✓ supply-chain policy enforced in namespace copilote"
