#!/bin/sh
# Lerdr: keeps Claude Code's plan limits for the status bar. Claude Code hands
# its status line a JSON with "rate_limits"; pipe that same input through this
# script from your status line command:
#
#   input=$(cat)
#   printf '%s' "$input" | sh ~/.config/herdr-app/mods/lerdr-status/claude-usage.sh
#
# It prints nothing and keeps only the latest input that has limits, in
# <Herdr app home>/data/merdr/claude-usage.json, as { "at": ms, "input": ... }.
payload=$(cat)
case "$payload" in *'"rate_limits"'*) ;; *) exit 0 ;; esac
dir="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/merdr"
mkdir -p "$dir" || exit 0
tmp="$dir/.claude-usage.$$"
printf '{"at":%s000,"input":%s}\n' "$(date +%s)" "$payload" > "$tmp" && mv "$tmp" "$dir/claude-usage.json"
rm -f "$tmp"
exit 0
