#!/usr/bin/env bash
# Claude Code hook script — records per-session state under ~/.claude/cc_state/.
# Invoked from settings.json with event name as $1
# and the hook JSON payload on stdin. Must exit 0 — never block Claude.

set -u

event="${1:-}"
[ -z "$event" ] && exit 0

input=$(cat)
[ -z "$input" ] && exit 0

if ! command -v jq >/dev/null 2>&1; then
    exit 0
fi

session_id=$(jq -r '.session_id // empty' <<<"$input" 2>/dev/null)
[ -z "$session_id" ] && exit 0

session_dir="$HOME/.claude/cc_state"
mkdir -p "$session_dir"
state_file="$session_dir/$session_id.json"

if [ "$event" = "SessionEnd" ]; then
    rm -f "$state_file"
    [ -n "${TMUX_PANE:-}" ] && tmux set -p -t "$TMUX_PANE" -u @cc_cwd 2>/dev/null
    tmux refresh-client -S 2>/dev/null
    exit 0
fi

now=$(date -u +%Y-%m-%dT%H:%M:%SZ)

# Approving a permission prompt fires no hook of its own, so a tool running is
# the only signal that a "waiting" session is working again. This fires on every
# tool call — keep the already-correct path to a single grep.
if [ "$event" = "PostToolUse" ] && [ -f "$state_file" ]; then
    if grep -q '"state"[[:space:]]*:[[:space:]]*"waiting"' "$state_file" 2>/dev/null; then
        jq -c --arg now "$now" '.state = "running" | .updated_at = $now' \
            "$state_file" > "$state_file.tmp" 2>/dev/null \
            && mv "$state_file.tmp" "$state_file"
        tmux refresh-client -S 2>/dev/null
    fi
    exit 0
fi
# A PostToolUse with no state file means the entry was dropped while the session
# was still alive; fall through to rebuild it rather than stay invisible until
# the next prompt.

cwd=$(jq -r '.new_cwd // .cwd // empty' <<<"$input" 2>/dev/null)

# Hooks run in a shell spawned by Claude, and neither the payload nor the
# environment exposes Claude's pid — walk up the ancestors to find it. Consumers
# use it to drop sessions that died without firing SessionEnd.
claude_pid=""
walk_pid=$PPID
for _ in 1 2 3 4 5 6 7 8; do
    [ -z "$walk_pid" ] && break
    [ "$walk_pid" -le 1 ] 2>/dev/null && break
    walk_comm=$(ps -o comm= -p "$walk_pid" 2>/dev/null)
    case "${walk_comm##*/}" in
        claude|node|bun) claude_pid="$walk_pid"; break;;
    esac
    walk_pid=$(ps -o ppid= -p "$walk_pid" 2>/dev/null | tr -d ' ')
done

tmux_pane_id=""
if [ -n "${TMUX:-}" ] && [ -n "${TMUX_PANE:-}" ]; then
    tmux_pane_id=$(tmux display-message -p -t "$TMUX_PANE" '#{pane_id}' 2>/dev/null) || tmux_pane_id=""
fi

existing="{}"
if [ -f "$state_file" ]; then
    existing=$(cat "$state_file" 2>/dev/null || echo "{}")
    [ -z "$existing" ] && existing="{}"
fi

state=""; new_started=""; new_prompt=""

case "$event" in
    PostToolUse)
        state="running"
        ;;
    UserPromptSubmit)
        state="running"
        new_started="$now"
        new_prompt=$(jq -r '.prompt // empty' <<<"$input" 2>/dev/null | tr '\n' ' ' | cut -c1-120)
        ;;
    Stop)
        state="idle"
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
                exit 0
                ;;
        esac
        ;;
    *)
        exit 0
        ;;
esac

jq -c -n \
    --arg session_id   "$session_id" \
    --arg state        "${state:-}" \
    --arg cwd          "$cwd" \
    --arg tmux_pane_id "$tmux_pane_id" \
    --arg claude_pid   "$claude_pid" \
    --arg now          "$now" \
    --arg new_started  "$new_started" \
    --arg new_prompt   "$new_prompt" \
    --argjson existing "$existing" '
    ($existing // {}) as $e
    | {
        session_id:      $session_id,
        state:           (if $state == "" then ($e.state // "running") else $state end),
        cwd:             (if $cwd   == "" then ($e.cwd // "") else $cwd end),
        tmux_pane_id:    (if $tmux_pane_id    == "" then ($e.tmux_pane_id    // "") else $tmux_pane_id end),
        claude_pid:      (if $claude_pid      == "" then ($e.claude_pid      // "") else $claude_pid end),
        started_at:      (if $new_started == "" then ($e.started_at // $now) else $new_started end),
        updated_at:      $now,
        last_prompt:     (if $new_prompt  == "" then ($e.last_prompt // "") else $new_prompt end)
    }' > "$state_file.tmp" 2>/dev/null && mv "$state_file.tmp" "$state_file"

if [ -n "$tmux_pane_id" ] && [ -n "$cwd" ]; then
    tmux set -p -t "$tmux_pane_id" @cc_cwd "$cwd" 2>/dev/null
fi

exit 0
