#!/bin/sh
# Removes what install.sh put in your Herdr app home: the lerdr layout, mods and
# themes it installed (only those carrying its marker) and the layout:lerdr
# section of keys.json (only while it is still the one lerdr added; backed up
# first), and lerdr's alert sound in settings.json. Switches the window to Herdr's main layout first when lerdr is showing.
#
# Usage: sh uninstall.sh [--home DIR] [--no-switch]
set -u

TOOLS=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)/tools
SRC=${LERDR_SRC:-$(dirname -- "$TOOLS")}
HOME_DIR=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
SWITCH=1
while [ $# -gt 0 ]; do
	case "$1" in
	--home) HOME_DIR=$2; shift 2 ;;
	--no-switch) SWITCH=0; shift ;;
	*) echo "uninstall.sh: unknown argument $1" >&2; exit 2 ;;
	esac
done
say() { echo "lerdr: $*"; }

if [ "$SWITCH" -eq 1 ] && command -v herdr-app >/dev/null 2>&1 \
	&& herdr-app status 2>/dev/null | grep -q '"layout": *"lerdr"'; then
	herdr-app do layout.switch '{"name":"main"}' >/dev/null && say "switched to Herdr's main layout"
fi

for d in "$HOME_DIR"/mods/lerdr-*/; do
	[ -e "$d/.lerdr-owned" ] || continue
	rm -rf "$d" && say "removed mods/$(basename "$d")"
done
# Markers carry no .json; earlier installs named them with it.
for marker in "$HOME_DIR"/themes/.lerdr-owned-*; do
	[ -e "$marker" ] || continue
	n=${marker##*/.lerdr-owned-}
	n=${n%.json}
	rm -f "$HOME_DIR/themes/$n.json" "$marker" && say "removed themes/$n.json"
done
if [ -e "$HOME_DIR/layouts/.lerdr-owned-lerdr" ] || [ -e "$HOME_DIR/layouts/.lerdr-owned-lerdr.json" ]; then
	rm -f "$HOME_DIR/layouts/lerdr.json" "$HOME_DIR/layouts/.lerdr-owned-lerdr" "$HOME_DIR/layouts/.lerdr-owned-lerdr.json" \
		"$HOME_DIR/layouts/.lerdr-owned-keys" \
		&& say "removed layouts/lerdr.json"
fi

if grep -qs 'mods/lerdr-bar/' "$HOME_DIR/settings.json"; then
	r=$(osascript -l JavaScript "$TOOLS/sounds.js" "$HOME_DIR/settings.json" "$(date +%Y%m%d-%H%M%S)")
	if [ "$r" = removed ]; then say "settings: Herdr's own alert sound is back"
	else echo "lerdr: could not update $HOME_DIR/settings.json; remove lerdr's files from \"sounds\" by hand" >&2; fi
fi

if [ -f "$HOME_DIR/keys.json" ] && [ -f "$SRC/keys.json" ]; then
	r=$(osascript -l JavaScript "$TOOLS/keys.js" remove "$HOME_DIR/keys.json" "$SRC/keys.json" "$(date +%Y%m%d-%H%M%S)")
	case "$r" in
	missing) ;;
	unreadable|invalid|failed) echo "lerdr: could not update $HOME_DIR/keys.json ($r); left it alone, remove layout:lerdr by hand" >&2 ;;
	*)
		echo "$r" | while read -r what name; do
			case "$what" in
			removed) say "keys: removed $name" ;;
			kept) say "keys: $name was changed since install, left as is" ;;
			esac
		done ;;
	esac
fi
