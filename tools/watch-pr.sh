#!/usr/bin/env bash
# Refreshing status table for a GitHub PR's checks; exits when all checks conclude.
# Usage: watch-pr.sh <pr-number> [owner/repo]  (repo defaults to the current directory's)
set -u
PR="${1:?usage: watch-pr.sh <pr-number> [owner/repo]}"
REPO="${2:-$(gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null)}"
[ -n "$REPO" ] || { echo "not in a repo and no owner/repo given" >&2; exit 1; }
INTERVAL="${WATCH_PR_INTERVAL:-20}"
GREEN=$(tput setaf 2) RED=$(tput setaf 1) YELLOW=$(tput setaf 3) BOLD=$(tput bold) RESET=$(tput sgr0)

while true; do
	json=$(gh pr checks "$PR" --repo "$REPO" --json name,bucket 2>/dev/null)
	clear
	printf '%s%s PR #%s checks%s  (refresh %ss)  %s\n\n' "$BOLD" "$REPO" "$PR" "$RESET" "$INTERVAL" "$(date '+%H:%M:%S')"
	if [ -z "$json" ] || [ "$json" = "[]" ]; then
		printf '%s[....]%s no check runs reported yet\n' "$YELLOW" "$RESET"
	else
		echo "$json" | jq -r '.[] | [.bucket, .name] | @tsv' | while IFS=$'\t' read -r bucket name; do
			case "$bucket" in
				pass) printf '%s[pass]%s %s\n' "$GREEN" "$RESET" "$name" ;;
				fail) printf '%s[fail]%s %s\n' "$RED" "$RESET" "$name" ;;
				*)    printf '%s[live]%s %s\n' "$YELLOW" "$RESET" "$name" ;;
			esac
		done
		pending=$(echo "$json" | jq '[.[] | select(.bucket != "pass" and .bucket != "fail")] | length')
		failed=$(echo "$json" | jq '[.[] | select(.bucket == "fail")] | length')
		if [ "$pending" -eq 0 ]; then
			echo
			if [ "$failed" -eq 0 ]; then
				printf '%sall checks green, party over%s\n' "$GREEN$BOLD" "$RESET"
			else
				printf '%s%s check(s) failed%s\n' "$RED$BOLD" "$failed" "$RESET"
			fi
			exit 0
		fi
	fi
	sleep "$INTERVAL"
done
