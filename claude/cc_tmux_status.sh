#!/usr/bin/env bash
# Tmux status segment: compact counts of live Claude sessions.
# Reads ~/.claude/sessions/*.json, prunes entries whose tmux pane is gone,
# emits `●N ⏸N ✓N` (only non-zero states). Empty output if no live sessions.
# Also sets each window's @cc_state badge, used by window-status-format.

set -u

window_states=""

update_window_badges() {
    local badges
    badges=$(printf '%s' "$window_states" | awk '
        BEGIN {
            rank["waiting"] = 3; glyph["waiting"] = "⏸"
            rank["running"] = 2; glyph["running"] = "●"
            rank["delegating"] = 1; glyph["delegating"] = "✻"
        }
        $1 != "" && rank[$2] > best[$1] + 0 { best[$1] = rank[$2]; badge[$1] = glyph[$2] }
        END { for (w in badge) print w, badge[w] }')
    tmux list-windows -a -F '#{window_id} #{@cc_state}' 2>/dev/null | while read -r win current; do
        want=$(awk -v w="$win" '$1 == w { print $2 }' <<<"$badges")
        [ "$want" = "$current" ] && continue
        [ -z "$want" ] && { tmux set -w -t "$win" -u @cc_state; continue; }
        tmux set -w -t "$win" @cc_state "$want"
    done
}
trap update_window_badges EXIT

session_dir="$HOME/.claude/cc_state"
[ -d "$session_dir" ] || exit 0

shopt -s nullglob
files=("$session_dir"/*.json)
[ ${#files[@]} -eq 0 ] && exit 0

live_panes=" $(tmux list-panes -a -F '#{pane_id}' 2>/dev/null | tr '\n' ' ')"
# Restricted to Claude-looking processes so a recycled pid can't resurrect a
# dead session.
live_claude_pids=" $(ps -eo pid=,comm= 2>/dev/null \
    | awk '{ n = split($2, path, "/"); base = path[n];
             if (base == "claude" || base == "node" || base == "bun") print $1 }' \
    | tr '\n' ' ')"

running=0; waiting=0; idle=0; delegating=0
for f in "${files[@]}"; do
    pane_id=$(grep -oE '"tmux_pane_id"[[:space:]]*:[[:space:]]*"[^"]*"' "$f" 2>/dev/null | head -1 | sed -E 's/.*"([^"]*)"$/\1/')
    if [ -n "$pane_id" ] && [[ "$live_panes" != *" $pane_id "* ]]; then
        rm -f "$f"
        continue
    fi
    claude_pid=$(grep -oE '"claude_pid"[[:space:]]*:[[:space:]]*"[^"]*"' "$f" 2>/dev/null | head -1 | sed -E 's/.*"([^"]*)"$/\1/')
    if [ -n "$claude_pid" ] && [[ "$live_claude_pids" != *" $claude_pid "* ]]; then
        rm -f "$f"
        continue
    fi
    state=$(grep -oE '"state"[[:space:]]*:[[:space:]]*"[^"]*"' "$f" 2>/dev/null | head -1 | sed -E 's/.*"([^"]*)"$/\1/')

    # Interrupting a turn fires no hook at all, so a "running" entry outlives the
    # work it describes. The pane's own indicator is the only signal that says
    # whether Claude is still busy right now. A backgrounded subagent leaves the
    # main loop idle (no "esc to interrupt"), yet the session isn't done, so its
    # "waiting for N background agent" footer gets its own state.
    if [ -n "$pane_id" ]; then
        pane=$(tmux capture-pane -p -t "$pane_id" 2>/dev/null)
        if grep -qi 'esc to interrupt' <<<"$pane"; then
            state="running"
        elif grep -qiE 'waiting for [0-9]+ background' <<<"$pane"; then
            state="delegating"
        elif [ "$state" = "running" ]; then
            state="idle"
        fi
    fi

    [ -n "$pane_id" ] && window_states+="$(tmux display -p -t "$pane_id" '#{window_id}' 2>/dev/null) $state"$'\n'

    case "$state" in
        running)    running=$((running+1));;
        waiting)    waiting=$((waiting+1));;
        delegating) delegating=$((delegating+1));;
        idle)       idle=$((idle+1));;
    esac
done

out=""
[ "$waiting"    -gt 0 ] && out+="#[fg=#ffcb6b]⏸${waiting} "
[ "$running"    -gt 0 ] && out+="#[fg=#80ff80]●${running} "
[ "$delegating" -gt 0 ] && out+="#[fg=#89ddff]✻${delegating} "
[ "$idle"       -gt 0 ] && out+="#[fg=#808080]✓${idle} "

toast_dir="$session_dir/_toasts"
toasts=""
if [ -d "$toast_dir" ]; then
    now_epoch=$(date +%s)
    for tf in "$toast_dir"/*.toast; do
        [ -f "$tf" ] || continue
        expiry=$(head -1 "$tf" 2>/dev/null)
        if [ -n "$expiry" ] && [ "$expiry" -gt "$now_epoch" ] 2>/dev/null; then
            toast_msg=$(tail -n +2 "$tf")
            toasts+="${toast_msg}  "
        else
            rm -f "$tf"
        fi
    done
fi

if [ -n "$toasts" ]; then
    out="${toasts}  #[default]${out% }"
fi

# Clean up old single-toast file from the previous design.
rm -f "$session_dir/_toast" 2>/dev/null

printf '%s' "${out% }"
