#!/usr/bin/env bash
set -euo pipefail

PERSONAS_DIR="${1:?personas directory required}"
OUT_DIR="${2:?output directory required}"

mkdir -p "$OUT_DIR"

render_one() {
    local src="$1" dst="$2"
    awk '
        BEGIN { in_fm = 0 }
        NR == 1 && $0 == "---" { in_fm = 1; print; next }
        in_fm && $0 == "---" { in_fm = 0; print; next }
        in_fm && /^tier:[[:space:]]*/ {
            tier = $0
            sub(/^tier:[[:space:]]*/, "", tier)
            if (tier == "reasoning") print "model: opus"
            else if (tier == "coding") print "model: sonnet"
            else if (tier == "fast") print "model: haiku"
            else print "model: " tier
            next
        }
        in_fm && /^claude_tools:[[:space:]]*/ {
            sub(/^claude_tools:/, "tools:")
            print
            next
        }
        { print }
    ' "$src" > "$dst.tmp"
    mv "$dst.tmp" "$dst"
}

shopt -s nullglob
for src in "$PERSONAS_DIR"/*.md; do
    base="$(basename "$src")"
    render_one "$src" "$OUT_DIR/$base"
done
