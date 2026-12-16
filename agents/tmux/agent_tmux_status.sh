#!/usr/bin/env bash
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
    tmux list-windows -a -F '#{window_id} #{@agent_state}' 2>/dev/null | while read -r win current; do
        want=$(awk -v w="$win" '$1 == w { print $2 }' <<<"$badges")
        [ "$want" = "$current" ] && continue
        [ -z "$want" ] && { tmux set -w -t "$win" -u @agent_state; continue; }
        tmux set -w -t "$win" @agent_state "$want"
    done
}
trap update_window_badges EXIT

session_dir="$HOME/.cache/agent-state"
title_dir="/tmp/agent-titles-$(id -u)"
[ -d "$session_dir" ] || exit 0

shopt -s nullglob
files=("$session_dir"/*.json)
[ ${#files[@]} -eq 0 ] && exit 0

live_panes=" $(tmux list-panes -a -F '#{pane_id}' 2>/dev/null | tr '\n' ' ')"
live_agent_pids=" $(ps -eo pid=,comm= 2>/dev/null \
    | awk '{ n = split($2, path, "/"); base = path[n];
             if (base == "claude" || base == "agy" || base == "antigravity" || base == "gemini" || base == "node" || base == "bun") print $1 }' \
    | tr '\n' ' ')"

json_field() {
    grep -oE "\"$2\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" "$1" 2>/dev/null | head -1 | sed -E 's/.*"([^"]*)"$/\1/'
}

running=0; waiting=0; idle=0; delegating=0
for f in "${files[@]}"; do
    pane_id=$(json_field "$f" "tmux_pane_id")
    if [ -n "$pane_id" ] && [[ "$live_panes" != *" $pane_id "* ]]; then
        session_id=$(json_field "$f" "session_id")
        rm -f "$f" "$title_dir/pane-${pane_id#%}" "$title_dir/pane-${pane_id#%}.applied"
        [ -n "$session_id" ] && rm -f "$title_dir/conv-${session_id}" "$title_dir/conv-${session_id}.applied"
        continue
    fi
    agent_pid=$(json_field "$f" "agent_pid")
    if [ -n "$agent_pid" ] && [[ "$live_agent_pids" != *" $agent_pid "* ]]; then
        session_id=$(json_field "$f" "session_id")
        rm -f "$f"
        [ -n "$session_id" ] && rm -f "$title_dir/conv-${session_id}" "$title_dir/conv-${session_id}.applied"
        if [ -n "$pane_id" ]; then
            rm -f "$title_dir/pane-${pane_id#%}" "$title_dir/pane-${pane_id#%}.applied"
            tmux set -p -t "$pane_id" -u @agent_cwd 2>/dev/null
            tmux set -p -t "$pane_id" -u @agent_pane 2>/dev/null
        fi
        continue
    fi
    harness=$(json_field "$f" "harness")
    state=$(json_field "$f" "state")

    if [ "$harness" = "claude" ] && [ -n "$pane_id" ]; then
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

printf '%s' "${out% }"
