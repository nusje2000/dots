#!/usr/bin/env bash
# Tmux status segment: weekly Claude plan usage as a bar, e.g. `󰚩 ▰▰▰▰▰▰▰▱▱▱ 72% 4h`.
# The endpoint is undocumented and rate-sensitive, so this runs every tick but
# only prints the cache; a detached refresh updates it at most every $ttl secs.

set -u

cache_dir="$HOME/.cache/cc-usage"
cache="$cache_dir/usage.json"
lock="$cache_dir/refresh.lock"
ttl=300

read_token() {
    local creds
    creds=$(security find-generic-password -s "Claude Code-credentials" -w 2>/dev/null \
        || cat "$HOME/.claude/.credentials.json" 2>/dev/null)
    jq -r '.claudeAiOauth.accessToken // empty' <<<"$creds" 2>/dev/null
}

refresh() {
    local token tmp
    token=$(read_token)
    [ -n "$token" ] || return 1
    tmp=$(mktemp "$cache_dir/usage.XXXXXX")
    if curl -sf --max-time 10 https://api.anthropic.com/api/oauth/usage \
        -H "Authorization: Bearer $token" \
        -H "anthropic-beta: oauth-2025-04-20" >"$tmp" \
        && jq -e '.seven_day' "$tmp" >/dev/null 2>&1; then
        mv "$tmp" "$cache"
        return 0
    fi
    rm -f "$tmp"
    touch "$cache"
}

cache_age() {
    [ -f "$cache" ] || { echo "$((ttl + 1))"; return; }
    echo "$(($(date +%s) - $(stat -f %m "$cache" 2>/dev/null || stat -c %Y "$cache")))"
}

mkdir -p "$cache_dir"

# mkdir is atomic, so concurrent ticks from several clients spawn one refresh.
if [ "$(cache_age)" -gt "$ttl" ] && mkdir "$lock" 2>/dev/null; then
    ( refresh; rmdir "$lock" ) >/dev/null 2>&1 &
    disown
fi

[ -s "$cache" ] || exit 0

jq -r --argjson now "$(date +%s)" '
    .seven_day // empty
    | (.utilization | floor) as $pct
    | ((.resets_at | sub("\\.[0-9]+"; "") | sub("\\+00:00$"; "Z") | fromdateiso8601) - $now) as $left
    | (($pct + 5) / 10 | floor | if . > 10 then 10 else . end) as $filled
    | (if $pct >= 90 then "#ff5189" elif $pct >= 70 then "#ffcb6b" else "#80ff80" end) as $color
    | (if $left >= 86400 then "\($left / 86400 | floor)d"
       elif $left >= 3600 then "\($left / 3600 | floor)h"
       else "\([$left / 60 | floor, 0] | max)m" end) as $reset
    | "#[fg=\($color)]󰚩 \("▰" * $filled)#[fg=#4b5263]\("▱" * (10 - $filled))#[fg=\($color)] \($pct)%#[fg=#808080] \($reset)"
' "$cache" 2>/dev/null
