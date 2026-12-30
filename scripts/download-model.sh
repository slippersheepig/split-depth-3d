#!/bin/sh
# Downloads Depth Anything V2 Small (q8) files required for 100% offline local inference.

set -eu

MODEL_ID="onnx-community/depth-anything-v2-small"
HF_ENDPOINT="${HF_ENDPOINT:-https://huggingface.co}"
# Strip trailing slash if present
HF_ENDPOINT="${HF_ENDPOINT%/}"

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
ROOT_DIR="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
TARGET_DIR="$ROOT_DIR/public/models/$MODEL_ID"

mkdir -p "$TARGET_DIR/onnx"

FILES="
config.json
preprocessor_config.json
quantize_config.json
onnx/model_quantized.onnx
"

echo "[download-model] Model: $MODEL_ID"
echo "[download-model] Endpoint: $HF_ENDPOINT"
echo "[download-model] Destination: $TARGET_DIR"

for REL_PATH in $FILES; do
  DEST_FILE="$TARGET_DIR/$REL_PATH"
  if [ "${FORCE_DOWNLOAD:-0}" != "1" ] && [ -s "$DEST_FILE" ]; then
    echo "[download-model] Skipping existing $REL_PATH"
    continue
  fi

  URL="$HF_ENDPOINT/$MODEL_ID/resolve/main/$REL_PATH"
  TMP_FILE="$DEST_FILE.tmp"
  echo "[download-model] Downloading $REL_PATH ..."

  if command -v curl >/dev/null 2>&1; then
    curl -fSL --retry 5 --retry-delay 2 -o "$TMP_FILE" "$URL"
  elif command -v wget >/dev/null 2>&1; then
    wget -q --tries=5 -O "$TMP_FILE" "$URL"
  else
    echo "[download-model] Error: neither curl nor wget is installed." >&2
    exit 1
  fi

  mv "$TMP_FILE" "$DEST_FILE"
done

echo "[download-model] All 4 model files are ready in $TARGET_DIR"
