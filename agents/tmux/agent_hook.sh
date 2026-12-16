#!/usr/bin/env bash
set -u

harness="${1:-}"
event="${2:-}"
border_script="$(cd "$(dirname "$0")" && pwd)/agent_pane_border.sh"

finish() {
    [ "$harness" = "gemini" ] && printf '{}\n'
    exit 0
}

[ -z "$harness" ] || [ -z "$event" ] && finish

input=$(cat)
[ -z "$input" ] && finish

command -v jq >/dev/null 2>&1 || finish

session_id=$(jq -r '.session_id // .conversationId // empty' <<<"$input" 2>/dev/null)
[ -z "$session_id" ] && finish

agent_pid=""
agent_comm=""
walk_pid=$PPID
for _ in 1 2 3 4 5 6 7 8; do
    [ -z "$walk_pid" ] && break
    [ "$walk_pid" -le 1 ] 2>/dev/null && break
    walk_comm=$(ps -o comm= -p "$walk_pid" 2>/dev/null)
    base="${walk_comm##*/}"
    case "$base" in
        claude|agy|antigravity|gemini|node|bun)
            agent_pid="$walk_pid"
            agent_comm="$base"
            break
            ;;
    esac
    walk_pid=$(ps -o ppid= -p "$walk_pid" 2>/dev/null | tr -d ' ')
done

session_dir="$HOME/.cache/agent-state"
title_dir="/tmp/agent-titles-$(id -u)"
mkdir -p "$session_dir"
if [ "$harness" = "gemini" ] && [ -n "$agent_pid" ]; then
    state_file="$session_dir/${harness}-pid-${agent_pid}.json"
else
    state_file="$session_dir/${harness}-${session_id}.json"
fi

sync_pane_title() {
    [ "$harness" = "gemini" ] && [ -n "${TMUX:-}" ] && [ -n "${TMUX_PANE:-}" ] || return 0
    local title_file="" applied_file title
    if [ -s "$title_dir/conv-${session_id}" ]; then
        title_file="$title_dir/conv-${session_id}"
    elif [ -s "$title_dir/pane-${TMUX_PANE#%}" ]; then
        title_file="$title_dir/pane-${TMUX_PANE#%}"
    else
        return 0
    fi
    applied_file="${title_file}.applied"
    if [ ! -f "$applied_file" ] || [ "$title_file" -nt "$applied_file" ]; then
        title=$(cat "$title_file" 2>/dev/null)
        [ -n "$title" ] && tmux select-pane -t "$TMUX_PANE" -T "$title" 2>/dev/null
        touch "$applied_file" 2>/dev/null || true
    fi
}

if [ "$event" = "SessionEnd" ]; then
    rm -f "$state_file"
    [ -n "${TMUX_PANE:-}" ] && tmux set -p -t "$TMUX_PANE" -u @agent_cwd 2>/dev/null
    [ -x "$border_script" ] && "$border_script" off
    tmux refresh-client -S 2>/dev/null
    finish
fi

now=$(date -u +%Y-%m-%dT%H:%M:%SZ)

if [ "$event" = "PostToolUse" ] && [ -f "$state_file" ]; then
    sync_pane_title
    if grep -q '"state"[[:space:]]*:[[:space:]]*"waiting"' "$state_file" 2>/dev/null; then
        jq -c --arg now "$now" '.state = "running" | .updated_at = $now' \
            "$state_file" > "$state_file.tmp" 2>/dev/null \
            && mv "$state_file.tmp" "$state_file"
        tmux refresh-client -S 2>/dev/null
    fi
    finish
fi

cwd=$(jq -r '.new_cwd // .cwd // empty' <<<"$input" 2>/dev/null)

tmux_pane_id=""
if [ -n "${TMUX:-}" ] && [ -n "${TMUX_PANE:-}" ]; then
    tmux_pane_id=$(tmux display-message -p -t "$TMUX_PANE" '#{pane_id}' 2>/dev/null) || tmux_pane_id=""
fi

existing="{}"
if [ -f "$state_file" ]; then
    existing=$(cat "$state_file" 2>/dev/null || echo "{}")
    [ -z "$existing" ] && existing="{}"
fi

state=""
new_started=""
new_prompt=""

case "$event" in
    SessionStart)
        state="idle"
        [ -x "$border_script" ] && "$border_script" on
        ;;
    PostToolUse)
        state="running"
        ;;
    UserPromptSubmit|PreInvocation)
        state="running"
        new_started="$now"
        new_prompt=$(jq -r '(.prompt // .lastUserInput // "") | gsub("[\r\n]+"; " ") | gsub("^ +| +$"; "") | .[0:120]' <<<"$input" 2>/dev/null)
        ;;
    Stop)
        if [ "$harness" = "gemini" ] && [ "$(jq -r 'if has("fullyIdle") then .fullyIdle else true end' <<<"$input" 2>/dev/null)" = "false" ]; then
            state="delegating"
        else
            state="idle"
        fi
        ;;
    CwdChanged)
        ;;
    Notification)
        msg=$(jq -r '.message // empty' <<<"$input" 2>/dev/null)
        lower=$(printf '%s' "$msg" | tr '[:upper:]' '[:lower:]')
        case "$lower" in
            *permission*|*approval*|*"choose an option"*)
                state="waiting"
                ;;
            *)
                finish
                ;;
        esac
        ;;
    *)
        finish
        ;;
esac

jq -c -n \
    --arg harness      "$harness" \
    --arg session_id   "$session_id" \
    --arg state        "${state:-}" \
    --arg cwd          "$cwd" \
    --arg tmux_pane_id "$tmux_pane_id" \
    --arg agent_pid    "$agent_pid" \
    --arg agent_comm   "$agent_comm" \
    --arg now          "$now" \
    --arg new_started  "$new_started" \
    --arg new_prompt   "$new_prompt" \
    --argjson existing "$existing" '
    ($existing // {}) as $e
    | {
        harness:      $harness,
        session_id:   $session_id,
        state:        (if $state == "" then ($e.state // "running") else $state end),
        cwd:          (if $cwd == "" then ($e.cwd // "") else $cwd end),
        tmux_pane_id: (if $tmux_pane_id == "" then ($e.tmux_pane_id // "") else $tmux_pane_id end),
        agent_pid:    (if $agent_pid == "" then ($e.agent_pid // "") else $agent_pid end),
        agent_comm:   (if $agent_comm == "" then ($e.agent_comm // "") else $agent_comm end),
        started_at:   (if $new_started == "" then ($e.started_at // $now) else $new_started end),
        updated_at:   $now,
        last_prompt:  (if $new_prompt == "" then ($e.last_prompt // "") else $new_prompt end)
    }' > "$state_file.tmp" 2>/dev/null && mv "$state_file.tmp" "$state_file"

if [ -n "$tmux_pane_id" ] && [ -n "$cwd" ]; then
    tmux set -p -t "$tmux_pane_id" @agent_cwd "$cwd" 2>/dev/null
fi

sync_pane_title

finish
