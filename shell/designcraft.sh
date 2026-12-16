#!/usr/bin/env bash
# Launches DesignCraft with its control socket open, so `designcraft-cli mcp --connect` can attach.
# Usage: designcraft [FILE...] | designcraft status | designcraft restart [FILE...]
set -u

APP_BIN="/Applications/DesignCraft.app/Contents/MacOS/DesignCraft"
CLI="$HOME/.local/bin/designcraft-cli"
PORT="${DESIGNCRAFT_CONTROL_PORT:-7979}"

is_running() {
	pgrep -f "$APP_BIN" >/dev/null
}

is_listening() {
	lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1
}

wait_until() {
	local check=$1
	for _ in $(seq 1 40); do
		"$check" && return 0
		sleep 0.25
	done
	return 1
}

is_stopped() {
	! is_running
}

open_files() {
	local file
	for file in "$@"; do
		"$CLI" app --port "$PORT" file.open "$(jq -cn --arg path "$(realpath "$file")" '{path: $path}')" >/dev/null ||
			echo "designcraft: could not open $file" >&2
	done
}

start() {
	if is_listening; then
		open_files "$@"
		return
	fi

	if is_running; then
		echo "designcraft: running without a control socket; use \`designcraft restart\`" >&2
		return 1
	fi

	nohup "$APP_BIN" --control "$PORT" >/dev/null 2>&1 &
	wait_until is_listening || {
		echo "designcraft: started, but nothing listens on 127.0.0.1:$PORT" >&2
		return 1
	}
	open_files "$@"
	echo "designcraft: control socket on 127.0.0.1:$PORT"
}

status() {
	is_listening && { echo "running, control socket on 127.0.0.1:$PORT"; return; }
	is_running && { echo "running WITHOUT control socket (designcraft restart)"; return 1; }
	echo "not running"
	return 1
}

restart() {
	is_running && osascript -e 'quit app "DesignCraft"'
	wait_until is_stopped || {
		echo "designcraft: still running (unsaved changes dialog?)" >&2
		return 1
	}
	start "$@"
}

case "${1:-}" in
	status) status ;;
	restart) shift; restart "$@" ;;
	*) start "$@" ;;
esac
