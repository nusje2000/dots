#!/usr/bin/env bash
# Claude Code hook (on|off): toggle the tmux pane border on windows hosting a Claude session.

set -u

[ -n "${TMUX:-}" ] && [ -n "${TMUX_PANE:-}" ] || exit 0

pane="$TMUX_PANE"

claude_panes_in_window() {
    tmux list-panes -t "$pane" -F '#{@claude}' 2>/dev/null | grep -c '^1$'
}

case "${1:-}" in
    on)
        tmux set -p -t "$pane" @claude 1 2>/dev/null
        tmux set -w -t "$pane" pane-border-status top 2>/dev/null
        ;;
    off)
        tmux set -p -t "$pane" -u @claude 2>/dev/null
        [ "$(claude_panes_in_window)" -eq 0 ] && tmux set -w -t "$pane" -u pane-border-status 2>/dev/null
        ;;
esac

exit 0
