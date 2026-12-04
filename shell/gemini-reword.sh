#!/usr/bin/env bash
# Rewords technical Markdown through gemini-api without changing its meaning; prints the result on stdout.
# Usage: gemini-reword [-l low|medium|high] [-m model] [-t seconds] [file]   (reads stdin without a file)
set -euo pipefail

LEVEL=medium
MODEL=gemini-4-carbon
TIMEOUT=120

read -r -d '' SYSTEM <<'EOF' || true
You reword technical Markdown so it reads naturally and clearly, in a plain human engineering register.
Do not change the meaning. Do not add, drop, generalise or narrow any claim; keep every qualifier and condition
(for example "an object literal with ..." stays that specific).
Keep every backticked identifier, link, number, ticket and PR reference exactly as written, and keep the source's
casing of terms (if the source writes "id", do not write "ID").
Keep the Markdown structure exactly: headings, bold lead sentences, lists and their order.
Plain declarative sentences; no marketing tone, no filler, no "We will".
Never use an em-dash, and never use a hyphen as a clause separator; use a colon, parentheses, a semicolon or two sentences.
Wrap lines near 120 characters. Output only the reworded Markdown.
EOF

usage() {
	sed -n '2,3p' "$0" | sed 's/^# //' >&2
	exit 2
}

while getopts "l:m:t:h" opt; do
	case "$opt" in
	l) LEVEL=$OPTARG ;;
	m) MODEL=$OPTARG ;;
	t) TIMEOUT=$OPTARG ;;
	*) usage ;;
	esac
done
shift $((OPTIND - 1))

TIMEOUT_CMD=$(command -v gtimeout || command -v timeout) || { echo "gemini-reword: needs gtimeout or timeout" >&2; exit 1; }
command -v jq >/dev/null || { echo "gemini-reword: needs jq" >&2; exit 1; }
[ $# -le 1 ] || usage

INPUT=$(cat "${1:-/dev/stdin}")
[ -n "$INPUT" ] || { echo "gemini-reword: empty input" >&2; exit 2; }

START=$(date +%s)
RESPONSE=$(printf '%s' "$INPUT" | "$TIMEOUT_CMD" "$TIMEOUT" gemini-api generate \
	--model "$MODEL" \
	--system "$SYSTEM" \
	--body "{\"generation_config\":{\"thinking_level\":\"$LEVEL\"}}" \
	--stream=false \
	--output-format json \
	--stdin) || { echo "gemini-reword: gemini-api failed or timed out after ${TIMEOUT}s" >&2; exit 1; }

printf '%s' "$RESPONSE" | jq -r '[.steps[] | select(.type == "model_output") | .content[] | select(.type == "text") | .text] | join("")'
printf '%s' "$RESPONSE" | jq -r --arg secs "$(($(date +%s) - START))" --arg level "$LEVEL" \
	'"gemini-reword: \($level), \($secs)s, \(.usage.total_tokens) tokens (\(.usage.total_thought_tokens // 0) thinking)"' >&2
