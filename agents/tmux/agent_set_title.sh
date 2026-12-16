#!/usr/bin/env bash
set -euo pipefail

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
    cat <<'EOF'
Usage: agent-title <title> | --clear
EOF
    exit 0
fi

title_dir="/tmp/agent-titles-$(id -u)"
mkdir -p "$title_dir"
chmod 700 "$title_dir" 2>/dev/null || true

conv_id=""
if [ -n "${ANTIGRAVITY_SOURCE_METADATA:-}" ] && command -v jq >/dev/null 2>&1; then
    conv_id=$(jq -r '.tool.conversationId // empty' <<<"$ANTIGRAVITY_SOURCE_METADATA" 2>/dev/null || true)
fi

pane_num=""
if [ -n "${TMUX_PANE:-}" ]; then
    pane_num="${TMUX_PANE#%}"
fi

if [ "${1:-}" = "--clear" ]; then
    [ -n "$conv_id" ] && rm -f "$title_dir/conv-${conv_id}" "$title_dir/conv-${conv_id}.applied"
    [ -n "$pane_num" ] && rm -f "$title_dir/pane-${pane_num}" "$title_dir/pane-${pane_num}.applied"
    exit 0
fi

raw="$*"
title=$(printf '%s' "$raw" | tr '\r\n\t' '   ' | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//; s/[[:space:]]+/ /g' | cut -c1-60)
[ -z "$title" ] && exit 0

if [ -n "$conv_id" ]; then
    printf '%s' "$title" > "$title_dir/conv-${conv_id}.tmp"
    mv "$title_dir/conv-${conv_id}.tmp" "$title_dir/conv-${conv_id}"
fi

if [ -n "$pane_num" ]; then
    printf '%s' "$title" > "$title_dir/pane-${pane_num}.tmp"
    mv "$title_dir/pane-${pane_num}.tmp" "$title_dir/pane-${pane_num}"
    tmux select-pane -t "$TMUX_PANE" -T "$title" 2>/dev/null || true
fi
