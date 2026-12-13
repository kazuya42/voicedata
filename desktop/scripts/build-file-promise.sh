#!/usr/bin/env bash
# Baut das macOS-AppKit-Addon (NSFilePromiseReceiver für direkten E-Mail-Drop aus Outlook/Mail).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/vendor/vd-file-promise.node"
NODE_BIN="$(node -p 'process.execPath')"
NODE_INC="$(cd "$(dirname "$NODE_BIN")/../include/node" && pwd)"

mkdir -p "$(dirname "$OUT")"
clang -O2 -fobjc-arc -ObjC -arch arm64 -mmacosx-version-min=14.2 \
  -dynamiclib -undefined dynamic_lookup \
  -I"$NODE_INC" \
  -framework AppKit -framework Foundation \
  "$ROOT/scripts/file-promise.m" -o "$OUT"

if otool -L "$OUT" | tail -n +2 | grep -v -E '^\s+(/usr/lib/|/System/Library/|@rpath/|/.+\/vd-file-promise\.node)'; then
  echo "Fehler: vd-file-promise.node hängt von Nicht-System-Bibliotheken ab" >&2
  exit 1
fi
echo "vd-file-promise gebaut: $OUT"
