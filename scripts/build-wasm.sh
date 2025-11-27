#!/usr/bin/env bash
set -euo pipefail

# from repo root
echo "[build-wasm] building dcr.wasm..."

# ensure output dir
mkdir -p src/wasm

# build wasm from go/ directory (adjust path if needed)
pushd go > /dev/null
# set GOOS/GOARCH
GOOS=js GOARCH=wasm go build -o ../src/wasm/dcr.wasm ../go
popd > /dev/null

# copy wasm_exec.js from GOROOT
WASM_EXEC="$(go env GOROOT)/misc/wasm/wasm_exec.js"
if [ ! -f "$WASM_EXEC" ]; then
  echo "ERROR: wasm_exec.js not found at $WASM_EXEC"
  exit 1
fi

cp "$WASM_EXEC" src/wasm/wasm_exec.js

echo "[build-wasm] done. created src/wasm/dcr.wasm and src/wasm/wasm_exec.js"