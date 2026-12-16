#!/usr/bin/env bash
set -eu

pane=${1:-$(tmux display -p '#{pane_id}')}
nvim_command=${2:-}

owner_of_nvim_pane() {
    tmux list-panes -t "$1" -F '#{pane_id} #{@nvim_pane}' | awk -v p="$1" '$2 == p { print $1; exit }'
}

if [ -z "$nvim_command" ]; then
    owner=$(owner_of_nvim_pane "$pane")
    pane=${owner:-$pane}
fi

origin=$(tmux display -p -t "$pane" '#{@origin_window}')
origin_layout=$(tmux display -p -t "$pane" '#{@origin_layout}')
origin_anchor=$(tmux display -p -t "$pane" '#{@origin_anchor}')
nvim_pane=$(tmux display -p -t "$pane" '#{@nvim_pane}')

close_lone_nvim() {
    [ -n "$nvim_pane" ] || return 0
    [ "$(tmux display -p -t "$nvim_pane" '#{window_panes}' 2>/dev/null)" = "1" ] || return 0
    tmux kill-pane -t "$nvim_pane"
}

anchor_of() {
    local panes index
    panes=$(tmux list-panes -t "$1" -F '#{pane_id}')
    index=$(grep -nx "$1" <<<"$panes" | cut -d: -f1)
    if [ "$index" -gt 1 ]; then
        echo "after:$(sed -n "$((index - 1))p" <<<"$panes")"
        return
    fi
    local next
    next=$(sed -n "$((index + 1))p" <<<"$panes")
    [ -n "$next" ] && echo "before:$next"
    return 0
}

rejoin() {
    local side=${origin_anchor%%:*} target=${origin_anchor#*:}
    if [ -n "$origin_anchor" ] && [ "$(tmux display -p -t "$target" '#{window_id}' 2>/dev/null)" = "$origin" ]; then
        tmux join-pane -h $([ "$side" = before ] && echo -b) -s "$pane" -t "$target"
        return
    fi
    tmux join-pane -h -s "$pane" -t "$origin"
}

move_back() {
    tmux set -p -t "$pane" -u @origin_window
    tmux set -p -t "$pane" -u @origin_layout
    tmux set -p -t "$pane" -u @origin_anchor
    tmux set -p -t "$pane" -u @nvim_pane

    if [ "$origin" = "$(tmux display -p -t "$pane" '#{window_id}')" ]; then
        tmux display-message "pane-to-window: pane already is in its original window"
        return
    fi

    if ! tmux list-windows -a -F '#{window_id}' | grep -qx "$origin"; then
        tmux display-message "pane-to-window: original window is gone, pane stays here"
        return
    fi

    rejoin
    close_lone_nvim
    if [ -n "$origin_layout" ]; then
        tmux select-layout -t "$origin" "$origin_layout" 2>/dev/null || true
    fi
    tmux select-window -t "$origin"
    tmux select-pane -t "$pane"
}

if [ -n "$origin" ] && [ -z "$nvim_command" ]; then
    move_back
    exit 0
fi

path=$(tmux display -p -t "$pane" '#{?@agent_cwd,#{@agent_cwd},#{pane_current_path}}')
dir=$(git -C "$path" rev-parse --show-toplevel 2>/dev/null || echo "$path")

tmux set -p -t "$pane" @origin_window "$(tmux display -p -t "$pane" '#{window_id}')"
tmux set -p -t "$pane" @origin_layout "$(tmux display -p -t "$pane" '#{window_layout}')"
tmux set -p -t "$pane" @origin_anchor "$(anchor_of "$pane")"
tmux break-pane -s "$pane" -n "$(basename "$dir")"
tmux set -w -t "$pane" @project "$dir"
tmux set -w -t "$pane" automatic-rename off

nvim_pane=$(tmux split-window -hb -P -F '#{pane_id}' -t "$pane" -c "$dir")
tmux set -p -t "$pane" @nvim_pane "$nvim_pane"
tmux send-keys -t "$nvim_pane" -l "${nvim_command:-v .}"
tmux send-keys -t "$nvim_pane" Enter
tmux select-pane -t "$nvim_pane"
