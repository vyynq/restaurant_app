#!/usr/bin/env bash
# Installs Linkerd (CNI plugin + control plane) on the current cluster.
# The CLI is downloaded from the GitHub release and checked against its published SHA-256.
# With the CNI plugin, meshed pods need no privileged init container: they stay compatible
# with Pod Security "restricted".
set -euo pipefail

OS=$(uname -s | tr '[:upper:]' '[:lower:]'); ARCH=$(uname -m)
case "$ARCH" in x86_64) ARCH=amd64 ;; aarch64|arm64) ARCH=arm64 ;; esac

# The newest edge release that already ships a CLI for this platform (assets are uploaded a
# while after the tag), unless LINKERD_VERSION pins one.
RELEASES=$(curl -fsSL ${GITHUB_TOKEN:+-H "Authorization: Bearer $GITHUB_TOKEN"} \
  "https://api.github.com/repos/linkerd/linkerd2/releases?per_page=30")
URLS=$(printf '%s' "$RELEASES" | grep -o '"browser_download_url": *"[^"]*"' | sed 's/.*"\(https[^"]*\)"/\1/')
if [ -z "${LINKERD_VERSION:-}" ]; then
  LINKERD_VERSION=$(printf '%s\n' "$URLS" | grep -E "/download/edge-[^/]+/linkerd2-cli-edge-[^/]+-$OS-$ARCH\$" \
    | head -1 | sed 's#.*/download/\([^/]*\)/.*#\1#')
fi
[ -n "$LINKERD_VERSION" ] || { echo "no Linkerd release found for $OS-$ARCH"; exit 1; }
echo "▸ Linkerd $LINKERD_VERSION"

BIN="$HOME/.linkerd2/bin/linkerd-$LINKERD_VERSION"
if [ ! -x "$BIN" ]; then
  mkdir -p "$(dirname "$BIN")"
  URL="https://github.com/linkerd/linkerd2/releases/download/$LINKERD_VERSION/linkerd2-cli-$LINKERD_VERSION-$OS-$ARCH"
  ASSET=$(basename "$URL")
  # Checksum: "<asset>.sha256", or a checksums file of the release listing the asset.
  SUMS=$(printf '%s\n' "$URLS" | grep "/download/$LINKERD_VERSION/" | grep -E "($ASSET\.sha256|checksums?[^/]*|sha256sums?[^/]*)$" | head -1)
  [ -n "$SUMS" ] || { echo "no published checksum for $ASSET: refusing. Assets:"; printf '%s\n' "$URLS" | grep "/download/$LINKERD_VERSION/"; exit 1; }
  curl -fsSL -o "$BIN.tmp" "$URL"
  EXPECTED=$(curl -fsSL "$SUMS" | grep -E "$ASSET\$|^[0-9a-f]{64}\$|^[0-9a-f]{64} *\$" | head -1 | awk '{print $1}')
  [ -n "$EXPECTED" ] || EXPECTED=$(curl -fsSL "$SUMS" | awk 'NR==1{print $1}')
  ACTUAL=$( (sha256sum "$BIN.tmp" 2>/dev/null || shasum -a 256 "$BIN.tmp") | awk '{print $1}')
  [ "$EXPECTED" = "$ACTUAL" ] || { echo "checksum mismatch for $URL"; rm -f "$BIN.tmp"; exit 1; }
  echo "  checksum verified ($ACTUAL)"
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
