#!/usr/bin/env bash
set -u

input=$(cat)
title_dir="/tmp/agent-titles-$(id -u)"

conv_id=""
cwd=""
branch=""
if [ -n "$input" ] && command -v jq >/dev/null 2>&1; then
    conv_id=$(jq -r '.conversation_id // .conversationId // empty' <<<"$input" 2>/dev/null)
    cwd=$(jq -r '.workspace.current_dir // .cwd // empty' <<<"$input" 2>/dev/null)
    branch=$(jq -r '.vcs.branch // empty' <<<"$input" 2>/dev/null)
fi

if [ -n "$conv_id" ] && [ -s "$title_dir/conv-${conv_id}" ]; then
    cat "$title_dir/conv-${conv_id}"
    exit 0
fi

if [ -n "${TMUX_PANE:-}" ] && [ -s "$title_dir/pane-${TMUX_PANE#%}" ]; then
    cat "$title_dir/pane-${TMUX_PANE#%}"
    exit 0
fi

label=""
if [ -n "$cwd" ]; then
    if [ "$cwd" = "$HOME" ]; then
        label="~"
    else
        label=$(basename "$cwd")
    fi
fi

if [ -n "$branch" ] && [ "$branch" != "main" ] && [ "$branch" != "master" ] && [ "$branch" != "HEAD" ]; then
    if [ -n "$label" ] && [ "$label" != "~" ]; then
        printf '%s: %s' "$label" "$branch" | cut -c1-60
    else
        printf '%s' "$branch" | cut -c1-60
    fi
    exit 0
fi

if [ -n "$label" ]; then
    printf '%s' "$label"
    exit 0
fi

printf 'agy'
