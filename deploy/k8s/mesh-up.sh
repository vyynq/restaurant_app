#!/usr/bin/env bash
# Installs Linkerd (CNI plugin + control plane) on the current cluster.
# The CLI is downloaded from the GitHub release and checked against a pinned SHA-256.
# With the CNI plugin, meshed pods need no privileged init container: they stay compatible
# with Pod Security "restricted".
set -euo pipefail

OS=$(uname -s | tr '[:upper:]' '[:lower:]'); ARCH=$(uname -m)
case "$ARCH" in x86_64) ARCH=amd64 ;; aarch64|arm64) ARCH=arm64 ;; esac

# Pinned release and SHA-256 of each CLI binary, like the GitHub Actions pinned to commits:
# a tampered or replaced download is refused. Linkerd edge releases publish no checksum
# file, so the digests were recorded when the version was chosen. To upgrade, change the
# version and the four digests together (sha256sum of each downloaded binary).
LINKERD_VERSION=edge-26.11.3
case "$OS-$ARCH" in
  linux-amd64)  ASSET_SUFFIX=linux-amd64;  SHA=474466af61cb16b1d411032e75fe758055c8f31354bbd54be658ea8ff9055cb0 ;;
  linux-arm64)  ASSET_SUFFIX=linux-arm64;  SHA=8ba38645ea8958fb763e7b040f8dc9c0074ed4eff61b1fc0cc2022c5452c7b3e ;;
  darwin-arm64) ASSET_SUFFIX=darwin-arm64; SHA=56ea9d82e9ad543b741bd0f0ce83eec2b8e1ddbb61b16895c0b053011f454889 ;;
  darwin-amd64) ASSET_SUFFIX=darwin;       SHA=a4aaf9fc2cfb00bee2a10686fe811466c7ca432ea8ede35aef7283ba3d0e7ff0 ;;
  *) echo "unsupported platform $OS-$ARCH"; exit 1 ;;
esac
echo "▸ Linkerd $LINKERD_VERSION"

BIN="$HOME/.linkerd2/bin/linkerd-$LINKERD_VERSION"
if [ ! -x "$BIN" ]; then
  mkdir -p "$(dirname "$BIN")"
  curl -fsSL -o "$BIN.tmp" \
    "https://github.com/linkerd/linkerd2/releases/download/$LINKERD_VERSION/linkerd2-cli-$LINKERD_VERSION-$ASSET_SUFFIX"
  ACTUAL=$( (sha256sum "$BIN.tmp" 2>/dev/null || shasum -a 256 "$BIN.tmp") | awk '{print $1}')
  [ "$SHA" = "$ACTUAL" ] || { echo "checksum mismatch: got $ACTUAL"; rm -f "$BIN.tmp"; exit 1; }
  echo "  checksum verified"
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
