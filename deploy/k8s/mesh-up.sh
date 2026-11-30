#!/usr/bin/env bash
# Installs Linkerd (CNI plugin + control plane) on the current cluster.
# The CLI is downloaded from the GitHub release and checked against its published SHA-256.
# With the CNI plugin, meshed pods need no privileged init container: they stay compatible
# with Pod Security "restricted".
set -euo pipefail

OS=$(uname -s | tr '[:upper:]' '[:lower:]'); ARCH=$(uname -m)
case "$ARCH" in x86_64) ARCH=amd64 ;; aarch64|arm64) ARCH=arm64 ;; esac

if [ -z "${LINKERD_VERSION:-}" ]; then
  LINKERD_VERSION=$(curl -fsSL ${GITHUB_TOKEN:+-H "Authorization: Bearer $GITHUB_TOKEN"} \
    "https://api.github.com/repos/linkerd/linkerd2/releases?per_page=30" \
    | grep -o '"tag_name": *"edge-[^"]*"' | head -1 | sed 's/.*"\(edge-[^"]*\)"/\1/')
fi
echo "▸ Linkerd $LINKERD_VERSION"

BIN="$HOME/.linkerd2/bin/linkerd-$LINKERD_VERSION"
if [ ! -x "$BIN" ]; then
  mkdir -p "$(dirname "$BIN")"
  ASSET="linkerd2-cli-$LINKERD_VERSION-$OS-$ARCH"
  URL="https://github.com/linkerd/linkerd2/releases/download/$LINKERD_VERSION/$ASSET"
  curl -fsSL -o "$BIN.tmp" "$URL"
  EXPECTED=$(curl -fsSL "$URL.sha256" | awk '{print $1}')
  ACTUAL=$( (sha256sum "$BIN.tmp" 2>/dev/null || shasum -a 256 "$BIN.tmp") | awk '{print $1}')
  [ "$EXPECTED" = "$ACTUAL" ] || { echo "checksum mismatch for $ASSET"; rm -f "$BIN.tmp"; exit 1; }
  chmod +x "$BIN.tmp" && mv "$BIN.tmp" "$BIN"
fi
L="$BIN"

if ! kubectl get ns linkerd >/dev/null 2>&1; then
  "$L" install-cni | kubectl apply -f - >/dev/null
  kubectl -n linkerd-cni rollout status daemonset/linkerd-cni --timeout=180s
  "$L" install --crds --set installGatewayAPI=true | kubectl apply -f - >/dev/null
  "$L" install --linkerd-cni-enabled | kubectl apply -f - >/dev/null
fi
"$L" check --wait 5m >/dev/null && echo "✓ Linkerd control plane healthy"
