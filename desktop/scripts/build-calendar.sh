#!/usr/bin/env bash
# Baut den Apple-Kalender-Helfer (scripts/calendar.swift, EventKit) für Apple Silicon.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/vendor/vd-calendar"

mkdir -p "$(dirname "$OUT")"
swiftc -O -target arm64-apple-macos14.0 \
  -module-cache-path /tmp/vd-swift-cache \
  -framework EventKit \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker "$ROOT/scripts/calendar-info.plist" \
  "$ROOT/scripts/calendar.swift" -o "$OUT"
chmod +x "$OUT"

if otool -L "$OUT" | tail -n +2 | grep -v -E '^\s+(/usr/lib/|/System/Library/)'; then
  echo "Fehler: vd-calendar hängt von Nicht-System-Bibliotheken ab" >&2
  exit 1
fi
echo "vd-calendar gebaut: $OUT"
