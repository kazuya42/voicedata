#!/usr/bin/env bash
# Baut den Texterkennungs-Helfer (scripts/ocr.swift, Apple Vision) für Apple Silicon.
# Ergebnis: vendor/vd-ocr. Voraussetzung: Xcode Command Line Tools (swiftc).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/vendor/vd-ocr"

mkdir -p "$(dirname "$OUT")"
swiftc -O -target arm64-apple-macos14.0 "$ROOT/scripts/ocr.swift" -o "$OUT"
chmod +x "$OUT"

# Darf nur System-Bibliotheken/-Frameworks referenzieren.
if otool -L "$OUT" | tail -n +2 | grep -v -E '^\s+(/usr/lib/|/System/Library/)'; then
  echo "Fehler: vd-ocr hängt von Nicht-System-Bibliotheken ab" >&2
  exit 1
fi
echo "vd-ocr gebaut: $OUT"
