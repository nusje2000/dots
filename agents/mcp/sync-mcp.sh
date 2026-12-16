#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MANIFEST="${SCRIPT_DIR}/servers.json"
FORCE=false
TARGET_HARNESS="all"

usage() {
    cat <<'EOF'
Usage: sync-mcp.sh [--force] [--harness claude|gemini|all]
EOF
}

while [ $# -gt 0 ]; do
    case "$1" in
        --force) FORCE=true ;;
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

resolve_secret() {
    local spec="$1"
    local op_ref op_account prefix optional value
    op_ref=$(jq -r '.op // empty' <<<"$spec")
    if [ -z "$op_ref" ]; then
        jq -r '.value // empty' <<<"$spec"
        return 0
    fi
    op_account=$(jq -r '.opAccount // empty' <<<"$spec")
    prefix=$(jq -r '.prefix // empty' <<<"$spec")
    optional=$(jq -r '.optional // false' <<<"$spec")

    if ! command -v op >/dev/null 2>&1; then
        [ "$optional" = "true" ] && return 0
        return 1
    fi

    if [ -n "$op_account" ]; then
        value=$(OP_ACCOUNT="$op_account" op read "$op_ref" 2>/dev/null || true)
    else
        value=$(op read "$op_ref" 2>/dev/null || true)
    fi

    if [ -z "$value" ]; then
        [ "$optional" = "true" ] && return 0
        return 1
    fi
    printf '%s%s' "$prefix" "$value"
}

claude_has() {
    [ -f "$HOME/.claude.json" ] && jq -e --arg n "$1" '.mcpServers[$n] != null' "$HOME/.claude.json" >/dev/null 2>&1
}

gemini_has() {
    local cfg="$HOME/.gemini/config/mcp_config.json"
    [ -f "$cfg" ] && jq -e --arg n "$1" '.mcpServers[$n] != null' "$cfg" >/dev/null 2>&1
}

sync_server() {
    local harness="$1" name="$2" server="$3"
    local transport url cmd req_exec
    transport=$(jq -r '.transport' <<<"$server")
    req_exec=$(jq -r '.requireExecutable // false' <<<"$server")

    if [ "$transport" = "stdio" ]; then
        cmd=$(jq -r '.command' <<<"$server")
        if [ "$req_exec" = "true" ] && [ ! -x "$cmd" ]; then
            echo "skip $harness/$name ($cmd not executable)"
            return 0
        fi
    fi

    if [ "$FORCE" = "false" ]; then
        if [ "$harness" = "claude" ] && claude_has "$name"; then
            echo "ok $harness/$name (already configured)"
            return 0
        fi
        if [ "$harness" = "gemini" ] && gemini_has "$name"; then
            echo "ok $harness/$name (already configured)"
            return 0
        fi
    fi

    local header_flags=() env_flags=() key spec resolved
    while IFS= read -r key; do
        [ -z "$key" ] && continue
        spec=$(jq -c --arg k "$key" '.headers[$k]' <<<"$server")
        if ! resolved=$(resolve_secret "$spec"); then
            echo "skip $harness/$name (could not resolve header $key from 1Password)"
            return 0
        fi
        [ -n "$resolved" ] && header_flags+=(--header "${key}: ${resolved}")
    done < <(jq -r '.headers // {} | keys[]' <<<"$server")

    while IFS= read -r key; do
        [ -z "$key" ] && continue
        spec=$(jq -c --arg k "$key" '.env[$k]' <<<"$server")
        if ! resolved=$(resolve_secret "$spec"); then
            echo "skip $harness/$name (could not resolve env $key from 1Password)"
            return 0
        fi
        [ -n "$resolved" ] && env_flags+=(--env "${key}=${resolved}")
    done < <(jq -r '.env // {} | keys[]' <<<"$server")

    if [ "$harness" = "claude" ]; then
        command -v claude >/dev/null 2>&1 || return 0
        [ "$FORCE" = "true" ] && claude mcp remove --scope user "$name" >/dev/null 2>&1 || true
        if [ "$transport" = "http" ]; then
            url=$(jq -r '.url' <<<"$server")
            if ! claude mcp add --scope user --transport http "$name" "$url" ${header_flags[@]+"${header_flags[@]}"}; then
                echo "warn: failed to add $harness/$name" >&2
                return 0
            fi
        else
            local args=()
            while IFS= read -r a; do args+=("$a"); done < <(jq -r '.args // [] | .[]' <<<"$server")
            if ! claude mcp add --scope user --transport stdio "$name" ${env_flags[@]+"${env_flags[@]}"} -- "$cmd" ${args[@]+"${args[@]}"}; then
                echo "warn: failed to add $harness/$name" >&2
                return 0
            fi
        fi
        echo "added $harness/$name"
        return 0
    fi

    if [ "$harness" = "gemini" ]; then
        command -v agy >/dev/null 2>&1 || return 0
        if [ "$transport" = "http" ]; then
            url=$(jq -r '.url' <<<"$server")
            if ! agy mcp add --type http ${header_flags[@]+"${header_flags[@]}"} "$name" "$url"; then
                echo "warn: failed to add $harness/$name" >&2
                return 0
            fi
        else
            local args=()
            while IFS= read -r a; do args+=("$a"); done < <(jq -r '.args // [] | .[]' <<<"$server")
            if ! agy mcp add --type stdio ${env_flags[@]+"${env_flags[@]}"} "$name" -- "$cmd" ${args[@]+"${args[@]}"}; then
                echo "warn: failed to add $harness/$name" >&2
                return 0
            fi
        fi
        echo "added $harness/$name"
    fi
}

while IFS= read -r name; do
    server=$(jq -c --arg n "$name" '.servers[$n]' "$MANIFEST")
    while IFS= read -r harness; do
        if [ "$TARGET_HARNESS" != "all" ] && [ "$TARGET_HARNESS" != "$harness" ]; then
            continue
        fi
        sync_server "$harness" "$name" "$server"
    done < <(jq -r '.harnesses[]' <<<"$server")
done < <(jq -r '.servers | keys[]' "$MANIFEST")
