#!/usr/bin/env bash
# Download the MediaPipe web files into app/lib (they are not in git to keep the repo small).
#   app/lib/vision_bundle.mjs
#   app/lib/wasm/vision_wasm_internal.{js,wasm}, vision_wasm_nosimd_internal.{js,wasm}
#   app/lib/hand_landmarker.task
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LIB="$ROOT/app/lib"
VER="0.10.14"
mkdir -p "$LIB/wasm"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Lade @mediapipe/tasks-vision@$VER ..."
curl -fsSL -o "$TMP/tv.tgz" "https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-$VER.tgz"
tar xzf "$TMP/tv.tgz" -C "$TMP"
cp "$TMP/package/vision_bundle.mjs" "$LIB/"
cp "$TMP"/package/wasm/* "$LIB/wasm/"

echo "Lade hand_landmarker.task ..."
curl -fsSL -o "$LIB/hand_landmarker.task" \
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task"

echo "Fertig:"
ls -lh "$LIB" "$LIB/wasm"
