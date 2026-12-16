#!/usr/bin/env bash
# ngrok passthrough that shows the public URL as a QR code in a tmux popup once a tunnel is up.
# Usage: qrok <any ngrok args>   e.g. qrok http 8000, qrok http 3000 --basic-auth user:pass
set -u

case "${1:-}" in
	http | tcp | tls | start) ;;
	*) exec ngrok "$@" ;;
esac

command -v qrencode >/dev/null || { echo "qrok: qrencode not installed" >&2; exit 1; }

LOG=$(mktemp -t qrok)
POPUP_PID=""

wait_for_url() {
	local url=""
	while [ -z "$url" ]; do
		kill -0 "$$" 2>/dev/null || return 1
		url=$(jq -r 'select(.msg == "started tunnel") | .url' "$LOG" 2>/dev/null | head -n1)
		[ -n "$url" ] || sleep 0.3
	done
	echo "$url"
}

show_qr() {
	local url qr lines width
	url=$(wait_for_url) || return
	qr=$(qrencode -t ANSIUTF8 -m 2 "$url")

	# Non-tty means a script (or Claude) is driving: the URL on stdout is the useful part.
	[ -t 1 ] || echo "qrok: $url"

	if [ -z "${TMUX:-}" ]; then
		[ -t 1 ] || printf '%s\n' "$qr"
		return
	fi

	lines=$(printf '%s\n' "$qr" | wc -l | tr -d ' ')
	width=$((lines * 2 > ${#url} ? lines * 2 : ${#url}))
	tmux display-popup -E -w $((width + 4)) -h $((lines + 5)) -T " ngrok " \
		-e "QROK_QR=$qr" -e "QROK_URL=$url" \
		"bash -c 'printf \"%s\\n\\n %s\\n\" \"\$QROK_QR\" \"\$QROK_URL\"; read -rsn1'"
}

cleanup() {
	[ -n "$POPUP_PID" ] && kill -0 "$POPUP_PID" 2>/dev/null && tmux display-popup -C 2>/dev/null
	[ -n "$POPUP_PID" ] && kill "$POPUP_PID" 2>/dev/null
	rm -f "$LOG"
}
trap cleanup EXIT

show_qr &
POPUP_PID=$!

ngrok "$@" --log "$LOG" --log-format json
