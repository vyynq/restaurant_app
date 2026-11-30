#!/usr/bin/env bash
# The secrets layer: OpenBao (store) + External Secrets Operator (sync into Kubernetes).
# Charts are pinned and checked against their SHA-256 before Helm sees them.
#
#   deploy/secrets/secrets-up.sh
#
# Bootstrap material (unseal key, root token) is written to $BAO_INIT_FILE
# (default ~/.copilote/openbao-init.json, mode 600), never to the repository.
# REVOKE_ROOT=1 revokes the root token once configuration is done.
set -euo pipefail
cd "$(dirname "$0")"

BAO_CHART=https://github.com/openbao/openbao-helm/releases/download/openbao-0.30.8/openbao-0.30.8.tgz
BAO_CHART_SHA256=a1a202d6300de36b3be9d924d52ba7dd24c6a1c7cd5b660b9bbda975f725f02b
ESO_CHART=https://github.com/external-secrets/external-secrets/releases/download/helm-chart-2.15.0/external-secrets-2.15.0.tgz
ESO_CHART_SHA256=ed94d41cc67e392ea45e370345eb491b0fdc21387f1aaaefcf8e2e6c85089e1d
INIT_FILE="${BAO_INIT_FILE:-$HOME/.copilote/openbao-init.json}"

fetch() { # fetch <url> <sha256> → path of the verified file
  local f; f=$(mktemp --suffix=.tgz 2>/dev/null || mktemp)
  curl -fsSL -o "$f" "$1"
  local got; got=$( (sha256sum "$f" 2>/dev/null || shasum -a 256 "$f") | awk '{print $1}')
  [ "$got" = "$2" ] || { echo "checksum mismatch for $1: $got" >&2; exit 1; }
  echo "$f"
}

echo "▸ OpenBao"
kubectl create namespace openbao --dry-run=client -o yaml | kubectl apply -f - >/dev/null
kubectl label namespace openbao pod-security.kubernetes.io/enforce=restricted --overwrite >/dev/null
helm upgrade --install openbao "$(fetch "$BAO_CHART" "$BAO_CHART_SHA256")" -n openbao -f openbao-values.yaml >/dev/null
kubectl apply -f networkpolicy.yaml >/dev/null
for i in $(seq 1 60); do # image pull and volume binding can take a few minutes
  [ "$(kubectl -n openbao get pod openbao-0 -o jsonpath='{.status.phase}' 2>/dev/null)" = Running ] && break
  [ "$i" = 60 ] && { kubectl -n openbao describe pod openbao-0 | tail -20; exit 1; }
  sleep 5
done
sleep 5 # let the server open its listener

bao() { kubectl -n openbao exec openbao-0 -- env BAO_ADDR=http://127.0.0.1:8200 bao "$@"; }
# Authenticated calls: the token travels on stdin, never on a command line.
bao_auth() {
  jq -r .root_token "$INIT_FILE" | kubectl -n openbao exec -i openbao-0 -- sh -c \
    'read -r BAO_TOKEN; export BAO_TOKEN BAO_ADDR=http://127.0.0.1:8200; '"$1"
}

# `bao status` exits 2 while sealed: read its JSON without letting pipefail end the script.
status() { bao status -format=json 2>/dev/null || true; }
mkdir -p "$(dirname "$INIT_FILE")"
if status | jq -e '.initialized == false' >/dev/null; then
  (umask 077; bao operator init -key-shares=1 -key-threshold=1 -format=json > "$INIT_FILE")
  echo "  initialized (bootstrap material in $INIT_FILE)"
fi
if status | jq -e '.sealed == true' >/dev/null; then
  bao operator unseal "$(jq -r '.unseal_keys_b64[0]' "$INIT_FILE")" >/dev/null
  echo "  unsealed"
fi
kubectl -n openbao wait --for=condition=Ready pod/openbao-0 --timeout=120s >/dev/null

echo "▸ configuration"
bao_auth 'bao secrets list -format=json | grep -q "\"secret/\"" || bao secrets enable -path=secret kv-v2 >/dev/null'
bao_auth 'bao audit list -format=json 2>/dev/null | grep -q "file/" || bao audit enable file file_path=/openbao/audit/audit.log >/dev/null'
# Values are generated INSIDE OpenBao's pod: they never exist on this machine.
bao_auth 'bao kv get secret/copilote/database >/dev/null 2>&1 || {
  r() { head -c 24 /dev/urandom | od -An -tx1 | tr -d " \n"; }
  bao kv put secret/copilote/database owner_password=$(r) app_password=$(r) detector_password=$(r) >/dev/null
  bao kv put secret/copilote/app auth_secret=$(head -c 32 /dev/urandom | base64) inbound_secret=$(r)$(r) runtime_token=$(r)$(r) >/dev/null
  bao kv put secret/copilote/keys master_key=$(head -c 32 /dev/urandom | base64) >/dev/null
  echo "  secrets generated"
}'
bao_auth 'bao auth list -format=json | grep -q "\"kubernetes/\"" || bao auth enable kubernetes >/dev/null
  bao write auth/kubernetes/config kubernetes_host=https://kubernetes.default.svc >/dev/null
  echo "path \"secret/data/copilote/*\" { capabilities = [\"read\"] }" | bao policy write copilote-read - >/dev/null
  bao write auth/kubernetes/role/copilote-eso \
    bound_service_account_names=openbao-reader bound_service_account_namespaces=copilote \
    policies=copilote-read ttl=15m >/dev/null'
echo "✓ OpenBao ready: kv secret/copilote/*, Kubernetes auth, read-only policy, audit log"

echo "▸ External Secrets"
helm upgrade --install external-secrets "$(fetch "$ESO_CHART" "$ESO_CHART_SHA256")" \
  -n external-secrets --create-namespace --set installCRDs=true --wait --timeout 5m >/dev/null
echo "✓ External Secrets ready"

if [ "${REVOKE_ROOT:-}" = 1 ]; then
  bao_auth 'bao token revoke -self >/dev/null'
  echo "✓ root token revoked (a new one needs the unseal key holder: bao operator generate-root)"
fi
