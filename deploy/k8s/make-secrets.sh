#!/usr/bin/env bash
# Creates the namespace and one Secret per component with random values, once.
# For local clusters and CI rehearsals; production gets them from OpenBao (deploy/secrets).
# Nothing is written to disk or printed.
set -euo pipefail
cd "$(dirname "$0")/../.."
NS=copilote
echo "▸ namespace and secrets (random, generated once, never written to disk)"
kubectl apply -f deploy/k8s/base/namespace.yaml >/dev/null
kubectl -n "$NS" get secret postgres-owner >/dev/null 2>&1 && exit 0

OWNER=$(openssl rand -hex 16); APP=$(openssl rand -hex 16); DET=$(openssl rand -hex 16)
MASTER=$(openssl rand -base64 32); AUTH=$(openssl rand -base64 32); INBOUND=$(openssl rand -hex 32); RUNTIME=$(openssl rand -hex 32)
DB=postgres:5432/copilote
kubectl -n "$NS" create secret generic postgres-owner --from-literal=password="$OWNER" >/dev/null
kubectl -n "$NS" create secret generic migrate-secrets \
  --from-literal=DATABASE_URL="postgres://owner:$OWNER@$DB" \
  --from-literal=APP_DB_PASSWORD="$APP" --from-literal=DETECTOR_DB_PASSWORD="$DET" >/dev/null
kubectl -n "$NS" create secret generic app-secrets \
  --from-literal=APP_DATABASE_URL="postgres://app_user:$APP@$DB" \
  --from-literal=BETTER_AUTH_SECRET="$AUTH" --from-literal=MASTER_KEY="$MASTER" \
  --from-literal=INBOUND_EMAIL_SECRET="$INBOUND" --from-literal=RUNTIME_ALERT_TOKEN="$RUNTIME" >/dev/null
kubectl -n "$NS" create secret generic worker-secrets \
  --from-literal=APP_DATABASE_URL="postgres://app_user:$APP@$DB" \
  --from-literal=MASTER_KEY="$MASTER" \
  --from-literal=DETECTOR_DATABASE_URL="postgres://security_detector:$DET@$DB" >/dev/null
