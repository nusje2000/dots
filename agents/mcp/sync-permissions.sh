#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
MANIFEST="${SCRIPT_DIR}/servers.json"
CLAUDE_SETTINGS="${REPO_ROOT}/agents/adapters/claude/settings.json"
GEMINI_SETTINGS="${HOME}/.gemini/antigravity-cli/settings.json"
TARGET_HARNESS="all"

usage() {
    cat <<'EOF'
Usage: sync-permissions.sh [--harness claude|gemini|all]
EOF
}

while [ $# -gt 0 ]; do
    case "$1" in
        --harness)
            [ $# -ge 2 ] || { echo "--harness requires a value (claude|gemini|all)" >&2; usage >&2; exit 1; }
            TARGET_HARNESS="$2"
            shift
            ;;
        -h|--help) usage; exit 0 ;;
        *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
    esac
    shift
done

case "$TARGET_HARNESS" in
    claude|gemini|all) ;;
    *) echo "Invalid harness: $TARGET_HARNESS (expected claude|gemini|all)" >&2; exit 1 ;;
esac

command -v jq >/dev/null 2>&1 || { echo "jq is required" >&2; exit 1; }

sync_claude() {
    [ -f "$CLAUDE_SETTINGS" ] || return 0
    local managed_prefixes rules
    managed_prefixes=$(jq -c '
        [.servers | to_entries[] | (.value.claudeServerNames // [.key])[] | "mcp__" + .]
    ' "$MANIFEST")
    rules=$(jq -c '
        [
            .servers | to_entries[]
            | .key as $k
            | (.value.claudeServerNames // [$k]) as $names
            | .value.allow as $allow
            | if $allow == "*" then
                ($names[] | "mcp__" + .)
              elif ($allow | type) == "array" then
                ($names[] as $n | $allow[] | "mcp__" + $n + "__" + .)
              else
                empty
              end
        ]
    ' "$MANIFEST")

    jq --argjson prefixes "$managed_prefixes" --argjson rules "$rules" '
        .permissions.allow = (
            [
                (.permissions.allow // [])[]
                | select(. as $item | ($prefixes | any(. as $p | $item == $p or ($item | startswith($p + "__")))) | not)
            ] + $rules
        )
    ' "$CLAUDE_SETTINGS" > "$CLAUDE_SETTINGS.tmp"
    mv "$CLAUDE_SETTINGS.tmp" "$CLAUDE_SETTINGS"
    echo "synced claude MCP permissions -> $CLAUDE_SETTINGS"
}

sync_gemini() {
    mkdir -p "$(dirname "$GEMINI_SETTINGS")"
    [ -f "$GEMINI_SETTINGS" ] || printf '{}\n' > "$GEMINI_SETTINGS"

    local managed_servers rules
    managed_servers=$(jq -c '[.servers | keys[]]' "$MANIFEST")
    rules=$(jq -c '
        [
            .servers | to_entries[]
            | .key as $k
            | .value.allow as $allow
            | if $allow == "*" then
                "mcp(" + $k + "/*)"
              elif ($allow | type) == "array" then
                ($allow[] | "mcp(" + $k + "/" + . + ")")
              else
                empty
              end
        ]
    ' "$MANIFEST")

    jq --argjson servers "$managed_servers" --argjson rules "$rules" '
        .permissions = (.permissions // {})
        | .permissions.allow = (
            [
                (.permissions.allow // [])[]
                | select(. as $item | ($servers | any(. as $s | $item | startswith("mcp(" + $s + "/"))) | not)
            ] + $rules
        )
    ' "$GEMINI_SETTINGS" > "$GEMINI_SETTINGS.tmp"
    mv "$GEMINI_SETTINGS.tmp" "$GEMINI_SETTINGS"
    echo "synced gemini MCP permissions -> $GEMINI_SETTINGS"
}

if [ "$TARGET_HARNESS" = "all" ] || [ "$TARGET_HARNESS" = "claude" ]; then
    sync_claude
fi

if [ "$TARGET_HARNESS" = "all" ] || [ "$TARGET_HARNESS" = "gemini" ]; then
    sync_gemini
fi
