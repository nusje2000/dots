#!/usr/bin/env bash
set -eu

pane=${1:-$(tmux display -p '#{pane_id}')}
origin=$(tmux display -p -t "$pane" '#{@origin_window}')

move_back() {
    tmux set -p -t "$pane" -u @origin_window

    if [ "$origin" = "$(tmux display -p -t "$pane" '#{window_id}')" ]; then
        tmux display-message "pane-to-window: pane already is in its original window"
        return
    fi

    if ! tmux list-windows -a -F '#{window_id}' | grep -qx "$origin"; then
        tmux display-message "pane-to-window: original window is gone, pane stays here"
        return
    fi

    tmux join-pane -h -s "$pane" -t "$origin"
    tmux select-window -t "$origin"
    tmux select-pane -t "$pane"
}

if [ -n "$origin" ]; then
    move_back
    exit 0
fi

path=$(tmux display -p -t "$pane" '#{pane_current_path}')
dir=$(git -C "$path" rev-parse --show-toplevel 2>/dev/null || echo "$path")

tmux set -p -t "$pane" @origin_window "$(tmux display -p -t "$pane" '#{window_id}')"
tmux break-pane -s "$pane" -n "$(basename "$dir")"
tmux set -w -t "$pane" @project "$dir"
tmux set -w -t "$pane" automatic-rename off

nvim_pane=$(tmux split-window -hb -P -F '#{pane_id}' -t "$pane" -c "$dir")
tmux send-keys -t "$nvim_pane" "v ." Enter
tmux select-pane -t "$pane"
