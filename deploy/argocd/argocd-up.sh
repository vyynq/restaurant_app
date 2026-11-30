#!/usr/bin/env bash
# Installs Argo CD (pinned release, manifest checked against its SHA-256), then the Copilote
# project and application. Optional: REVISION=<commit> and IMAGE_TAG=<tag> to deploy a
# specific commit (CI rehearsal) instead of following main.
set -euo pipefail
cd "$(dirname "$0")"

ARGOCD_VERSION=v3.3.19
ARGOCD_SHA256=383632a950f78e58b2354ad4dbe519d5d307b13d8b90562a0fc1352f50faf668

if ! kubectl get ns argocd >/dev/null 2>&1; then
  echo "▸ Argo CD $ARGOCD_VERSION"
  TMP=$(mktemp)
  curl -fsSL -o "$TMP" "https://raw.githubusercontent.com/argoproj/argo-cd/$ARGOCD_VERSION/manifests/install.yaml"
  ACTUAL=$( (sha256sum "$TMP" 2>/dev/null || shasum -a 256 "$TMP") | awk '{print $1}')
  [ "$ACTUAL" = "$ARGOCD_SHA256" ] || { echo "Argo CD manifest checksum mismatch: $ACTUAL"; exit 1; }
  kubectl create namespace argocd
  kubectl -n argocd apply --server-side -f "$TMP" >/dev/null
  rm -f "$TMP"
fi
for d in argocd-server argocd-repo-server argocd-applicationset-controller argocd-redis; do
  kubectl -n argocd rollout status deployment/"$d" --timeout=240s >/dev/null
done
kubectl -n argocd rollout status statefulset/argocd-application-controller --timeout=240s >/dev/null
echo "✓ Argo CD ready"

kubectl apply -f project.yaml >/dev/null
if [ -n "${REVISION:-}" ]; then
  # Rehearsal of one commit: same application, pinned revision and image tag.
  sed -e "s/targetRevision: main/targetRevision: $REVISION/" application.yaml | kubectl apply -f - >/dev/null
  if [ -n "${IMAGE_TAG:-}" ]; then
    images=""
    for c in app worker sandbox extraction postgres; do images="$images\"ghcr.io/vyynq/restaurant_app/$c:$IMAGE_TAG\","; done
    kubectl -n argocd patch application copilote --type merge \
      -p "{\"spec\":{\"source\":{\"kustomize\":{\"images\":[${images%,}]}}}}" >/dev/null
  fi
else
  kubectl apply -f application.yaml >/dev/null
fi
echo "✓ application copilote registered"
