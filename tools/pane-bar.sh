#!/usr/bin/env bash

set -u

interval=3
default_color=$(tmux show -gqv @nut_default_color 2>/dev/null)
default_color=${default_color:-colour245}

walk_up() {
    local dir=$1
    while :; do
        printf '%s\n' "$dir"
        [ "$dir" = "$2" ] || [ "$dir" = / ] && return
        dir=$(dirname "$dir")
    done
}

conf_candidates() {
    local top common
    top=$(git -C "$1" rev-parse --show-toplevel 2>/dev/null)
    [ -n "$top" ] || { walk_up "$1" /; return; }
    common=$(git -C "$1" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
    walk_up "$1" "$top"
    [ -n "$common" ] && dirname "$common"
    [ "$top" = / ] || walk_up "$(dirname "$top")" /
}

find_conf() {
    local dir
    while read -r dir; do
        [ -f "$dir/.nut.conf" ] && { printf '%s' "$dir/.nut.conf"; return; }
    done < <(conf_candidates "$1")
}

conf_value() {
    [ -n "$1" ] || return 0
    awk -v key="$2" '
        /^[[:space:]]*(#|$)/ { next }
        {
            i = index($0, "=")
            if (!i) next
            k = substr($0, 1, i - 1); v = substr($0, i + 1)
            gsub(/^[ \t]+|[ \t]+$/, "", k); gsub(/^[ \t]+|[ \t]+$/, "", v)
            if (v ~ /^".*"$/) v = substr(v, 2, length(v) - 2)
            if (k == key) found = v
        }
        END { printf "%s", found }' "$1"
}

parse_color() {
    [[ "$1" =~ ^(#[0-9a-fA-F]{6}|colou?r[0-9]{1,3}|[a-z]+)$ ]] && printf '%s' "$1"
}

contrast_text() {
    awk -v c="$1" '
        BEGIN {
            split("0 95 135 175 215 255", cube, " ")
            split("black red green yellow blue magenta cyan white", names, " ")
            split("0 205 0 205 0 205 0 229", br, " ")
            split("0 0 205 205 0 0 205 229", bg_, " ")
            split("0 0 0 0 238 205 205 229", bb, " ")
            for (i = 1; i <= 8; i++) idx[names[i]] = i - 1
            if (c ~ /^#/) {
                r = hex(substr(c, 2, 2)); g = hex(substr(c, 4, 2)); b = hex(substr(c, 6, 2))
            } else {
                n = c ~ /^colou?r/ ? substr(c, index(c, "r") + 1) + 0 : (c in idx ? idx[c] : 7)
                if (n < 8) { r = br[n + 1]; g = bg_[n + 1]; b = bb[n + 1] }
                else if (n < 16) { r = g = b = 200 }
                else if (n < 232) { n -= 16; r = cube[int(n / 36) + 1]; g = cube[int(n / 6) % 6 + 1]; b = cube[n % 6 + 1] }
                else { r = g = b = 8 + 10 * (n - 232) }
            }
            print ((0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) > 0.179) ? "#000000" : "#ffffff")
        }
        function lin(c) {
            c /= 255
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ^ 2.4
        }
        function hex(s,   i, v) {
            v = 0
            for (i = 1; i <= 2; i++) v = v * 16 + index("0123456789abcdef", tolower(substr(s, i, 1))) - 1
            return v
        }'
}

escape() {
    printf '%s' "${1//#/##}"
}

git_segment() {
    local out
    out=$(git -C "$1" --no-optional-locks status --porcelain=v2 --branch 2>/dev/null) || return 0
    awk '
        /^# branch.oid/ { oid = substr($3, 1, 7) }
        /^# branch.head/ { head = $3 }
        /^# branch.ab/ { ahead = substr($3, 2) + 0; behind = substr($4, 2) + 0 }
        /^[^#]/ { dirty = 1 }
        END {
            name = head == "(detached)" ? oid : head
            gsub(/#/, "##", name)
            s = "#[fg=magenta] " name
            if (dirty) s = s "#[fg=yellow] *"
            if (behind) s = s "#[fg=red] ↓" behind
            if (ahead) s = s "#[fg=green] ↑" ahead
            printf "%s ", s
        }' <<<"$out"
}

current() {
    awk -v pane="$1" -v key="$2" '$1 == pane && $2 == key { sub(/^[^ ]+ [^ ]+ ?/, ""); print; exit }' <<<"$snapshot"
}

run_segment() {
    [ -x "$1" ] && "$1" 2>/dev/null
}

tick() {
    local cmds=() pane path conf color text prefix git snapshot
    snapshot=$(tmux list-panes -a -F '#{pane_id} color #{@nut_color}' \; \
        list-panes -a -F '#{pane_id} text #{@nut_text}' \; \
        list-panes -a -F '#{pane_id} prefix #{@nut_prefix}' \; \
        list-panes -a -F '#{pane_id} git #{@nut_git}')
    while read -r pane path; do
        conf=$(find_conf "$path")
        color=$(parse_color "$(conf_value "$conf" color)")
        color=${color:-$default_color}
        text=$(parse_color "$(conf_value "$conf" text)")
        text=${text:-$(contrast_text "$color")}
        prefix=$(escape "$(conf_value "$conf" prefix)")
        git=$(git_segment "$path")
        [ "$color" != "$(current "$pane" color)" ] && cmds+=(set -p -t "$pane" @nut_color "$color" ";")
        [ "$text" != "$(current "$pane" text)" ] && cmds+=(set -p -t "$pane" @nut_text "$text" ";")
        [ "$prefix" != "$(current "$pane" prefix)" ] && cmds+=(set -p -t "$pane" @nut_prefix "$prefix" ";")
        [ "$git" != "$(current "$pane" git)" ] && cmds+=(set -p -t "$pane" @nut_git "$git" ";")
    done < <(tmux list-panes -a -F '#{pane_id} #{?@agent_cwd,#{@agent_cwd},#{pane_current_path}}')

    local usage
    run_segment "$HOME/.local/share/agent-tmux/agent_tmux_status.sh" >/dev/null
    usage=$(run_segment "$HOME/.local/share/agent-tmux/claude_usage_status.sh")
    [ "$usage" != "$(tmux show -gqv @nut_usage)" ] && cmds+=(set -g @nut_usage "$usage" ";")

    [ ${#cmds[@]} -eq 0 ] || tmux "${cmds[@]}"
}

daemon() {
    local running
    running=$(tmux show -gqv @nut_daemon_pid)
    [ -n "$running" ] && kill -0 "$running" 2>/dev/null && exit 0
    tmux set -g @nut_daemon_pid "$$"
    while tmux has-session 2>/dev/null; do
        tick
        sleep "$interval"
    done
}

restart() {
    local running
    running=$(tmux show -gqv @nut_daemon_pid)
    [ -n "$running" ] && kill "$running" 2>/dev/null
    tmux set -gu @nut_daemon_pid
    daemon
}

case "${1:-}" in
    tick) tick ;;
    daemon) daemon ;;
    restart) restart ;;
    *) echo "usage: $0 tick|daemon|restart" >&2; exit 1 ;;
esac
