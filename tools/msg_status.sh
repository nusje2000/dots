#!/usr/bin/env bash
# Tmux status segment: latest pushed chat-line message (see src/msg.ts).
# Reads the last line of the TSV store directly, no bun startup cost, since
# this runs every status-interval tick.

set -u

store="$HOME/.local/state/tmux-msg/messages.tsv"
[ -f "$store" ] || exit 0

line=$(tail -n 1 "$store" 2>/dev/null)
[ -n "$line" ] || exit 0

IFS=$'\t' read -r _epoch source message <<<"$line"
[ -n "$message" ] || exit 0

# Keep source+message under ~60 visible chars so the segment stays compact;
# a single-char ellipsis marks a cut message.
budget=60
combined="[${source}] ${message}"
if [ "${#combined}" -gt "$budget" ]; then
    keep=$((budget - 1 - ${#source} - 3))
    [ "$keep" -lt 0 ] && keep=0
    message="${message:0:$keep}…"
fi

# Escape # so tmux's status-line parser doesn't treat pushed text as a style
# sequence.
source="${source//#/##}"
message="${message//#/##}"

printf ' #[fg=#a6da95]󰍡 #[fg=#cf87e8][%s]#[fg=#9ca3af] %s ' "$source" "$message"
