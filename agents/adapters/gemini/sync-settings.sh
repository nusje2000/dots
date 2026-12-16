#!/usr/bin/env bash
set -euo pipefail

GEMINI_SETTINGS="${HOME}/.gemini/antigravity-cli/settings.json"

command -v jq >/dev/null 2>&1 || { echo "jq is required" >&2; exit 1; }

mkdir -p "$(dirname "$GEMINI_SETTINGS")"
[ -f "$GEMINI_SETTINGS" ] || printf '{}\n' > "$GEMINI_SETTINGS"

jq '
    .title = {
        type: "command",
        command: "~/.local/share/agent-tmux/agent_title.sh",
        enabled: true
    }
' "$GEMINI_SETTINGS" > "$GEMINI_SETTINGS.tmp"
mv "$GEMINI_SETTINGS.tmp" "$GEMINI_SETTINGS"
echo "synced gemini title command -> $GEMINI_SETTINGS"
