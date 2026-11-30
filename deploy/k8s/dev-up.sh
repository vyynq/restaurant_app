#!/usr/bin/env bash
# Local Kubernetes for Copilote: cluster, images, random secrets, deploy, port-forward.
#   deploy/k8s/dev-up.sh            # k3d (Mac: brew install k3d kubectl)
#   CLUSTER=kind deploy/k8s/dev-up.sh   # kind (CI)
#   MESH=1 deploy/k8s/dev-up.sh     # with the Linkerd service mesh (mTLS + identity policies)
# Then open http://localhost:8080. Tear down: k3d cluster delete copilote
set -euo pipefail
cd "$(dirname "$0")/../.."

CLUSTER="${CLUSTER:-k3d}"
NAME=copilote
NS=copilote
COMPONENTS=(app worker sandbox extraction)

echo "▸ cluster ($CLUSTER)"
if [ "$CLUSTER" = kind ]; then
  kind get clusters | grep -qx "$NAME" || kind create cluster --name "$NAME" --wait 120s
else
  # k3s ships a NetworkPolicy controller; Traefik is not needed (port-forward in dev).
  k3d cluster list "$NAME" >/dev/null 2>&1 || k3d cluster create "$NAME" --k3s-arg "--disable=traefik@server:0" --wait
fi

if [ "${SKIP_BUILD:-}" != 1 ]; then
  echo "▸ images"
  for c in "${COMPONENTS[@]}"; do
    docker build -q --target "$c" -t "copilote/$c:dev" . >/dev/null
    echo "  built copilote/$c:dev"
  done
fi
for c in "${COMPONENTS[@]}"; do
  if [ "$CLUSTER" = kind ]; then kind load docker-image "copilote/$c:dev" --name "$NAME" >/dev/null
  else k3d image import "copilote/$c:dev" -c "$NAME" >/dev/null; fi
done

OVERLAY=deploy/k8s/overlays/dev
if [ "${MESH:-}" = 1 ]; then
  echo "▸ service mesh"
  deploy/k8s/mesh-up.sh
  OVERLAY=deploy/k8s/overlays/dev-mesh
fi

echo "▸ namespace and secrets (random, generated once, never written to disk)"
kubectl apply -f deploy/k8s/base/namespace.yaml >/dev/null
if ! kubectl -n "$NS" get secret postgres-owner >/dev/null 2>&1; then
  OWNER=$(openssl rand -hex 16); APP=$(openssl rand -hex 16); DET=$(openssl rand -hex 16)
  MASTER=$(openssl rand -base64 32); AUTH=$(openssl rand -base64 32); INBOUND=$(openssl rand -hex 32)
  DB=postgres:5432/copilote
  kubectl -n "$NS" create secret generic postgres-owner --from-literal=password="$OWNER"
  kubectl -n "$NS" create secret generic migrate-secrets \
    --from-literal=DATABASE_URL="postgres://owner:$OWNER@$DB" \
    --from-literal=APP_DB_PASSWORD="$APP" --from-literal=DETECTOR_DB_PASSWORD="$DET"
  kubectl -n "$NS" create secret generic app-secrets \
    --from-literal=APP_DATABASE_URL="postgres://app_user:$APP@$DB" \
    --from-literal=BETTER_AUTH_SECRET="$AUTH" --from-literal=MASTER_KEY="$MASTER" \
    --from-literal=INBOUND_EMAIL_SECRET="$INBOUND"
  kubectl -n "$NS" create secret generic worker-secrets \
    --from-literal=APP_DATABASE_URL="postgres://app_user:$APP@$DB" \
    --from-literal=MASTER_KEY="$MASTER" \
    --from-literal=DETECTOR_DATABASE_URL="postgres://security_detector:$DET@$DB"
fi

echo "▸ deploy"
kubectl -n "$NS" delete job migrate --ignore-not-found >/dev/null
kubectl apply -k "$OVERLAY" >/dev/null
kubectl -n "$NS" rollout status statefulset/postgres --timeout=180s
kubectl -n "$NS" wait --for=condition=complete job/migrate --timeout=240s
for d in app worker sandbox extraction; do
  kubectl -n "$NS" rollout restart deployment/"$d" >/dev/null
  kubectl -n "$NS" rollout status deployment/"$d" --timeout=180s
done

echo "✓ Copilote is running. Open it with:"
echo "  kubectl -n $NS port-forward svc/app 8080:80"
