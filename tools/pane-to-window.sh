#!/usr/bin/env bash
set -eu

pane=${1:-$(tmux display -p '#{pane_id}')}
path=$(tmux display -p -t "$pane" '#{pane_current_path}')
dir=$(git -C "$path" rev-parse --show-toplevel 2>/dev/null || echo "$path")

tmux break-pane -s "$pane" -n "$(basename "$dir")"
tmux set -w -t "$pane" @project "$dir"
tmux set -w -t "$pane" automatic-rename off

nvim_pane=$(tmux split-window -hb -P -F '#{pane_id}' -t "$pane" -c "$dir")
tmux send-keys -t "$nvim_pane" "v ." Enter
tmux select-pane -t "$pane"
