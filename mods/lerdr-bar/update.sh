#!/bin/sh
# Brings Lerdr up to date from its GitHub repo. The top row runs it once a day.
#
# Usage: sh update.sh look|install HOME_DIR
#   look      only says whether there is a newer version
#   install   tries the new version in a folder of its own first (its installer
#             and `herdr-app check` on every mod); only when all of that passes
#             does its installer run on HOME_DIR
#
# Prints one line, and for `new` a second one, what changed:
#   current            nothing newer
#   new VERSION        there is one (look)
#   installing VERSION it passed and is being installed (install)
#   edited VERSION     there is one, but Lerdr's files here were changed by hand:
#                      nothing is replaced
#   unmanaged          not put here by install.sh, so nothing to go by
#   failed WHY         nothing was changed
#
# LERDR_UPDATE_FROM: a URL holding VERSION and lerdr.tar.gz, for trying it out.
set -u
MODE=$1 HOME_DIR=$2
if [ -n "${LERDR_UPDATE_FROM:-}" ]; then
	VERSION_URL=$LERDR_UPDATE_FROM/VERSION PACKAGE_URL=$LERDR_UPDATE_FROM/lerdr.tar.gz PROTO='=https,file'
else
	VERSION_URL=https://raw.githubusercontent.com/melik-droid/Lerdr/main/VERSION
	PACKAGE_URL=https://codeload.github.com/melik-droid/Lerdr/tar.gz/refs/heads/main PROTO='=https'
fi
fail() { echo "failed $*"; exit 0; }
get() { curl -fsSL --proto "$PROTO" --connect-timeout 10 --max-time "$1" -o "$3" "$2" 2>/dev/null; }
# version FILE: its first line, if that is a version.
version() { sed -n 1p "$1" 2>/dev/null | grep -E '^[0-9]+(\.[0-9]+){0,2}$'; }
newer() { # A B: true when A > B, dot by dot
	echo "$1 $2" | awk '{ split($1, a, "."); split($2, b, ".")
		for (i = 1; i <= 3; i++) { if (a[i] + 0 > b[i] + 0) exit 0; if (a[i] + 0 < b[i] + 0) exit 1 }
		exit 1 }'
}

# What install.sh wrote down: the version, then a checksum for each file.
OWNED=$HOME_DIR/layouts/.lerdr-owned-lerdr
have=$(sed -n 's/^version //p' "$OWNED" 2>/dev/null)
[ -n "$have" ] || { echo unmanaged; exit 0; }

tmp=$(mktemp -d) || fail "no temporary folder"
trap 'rm -rf "$tmp"' EXIT
get 20 "$VERSION_URL" "$tmp/VERSION" || fail "could not reach GitHub"
new=$(version "$tmp/VERSION") || fail "no version to read"
newer "$new" "$have" || { echo current; exit 0; }

sums=$(grep -E '^[0-9a-f]{64}  ' "$OWNED")
if [ -n "$sums" ] && ! (cd "$HOME_DIR" && echo "$sums" | shasum -a 256 -c --status 2>/dev/null); then
	echo "edited $new"; exit 0
fi
if [ "$MODE" != install ]; then echo "new $new"; sed -n 2p "$tmp/VERSION"; exit 0; fi

mkdir "$tmp/new" "$tmp/home"
get 120 "$PACKAGE_URL" "$tmp/new.tar.gz" || fail "could not download $new"
tar -xzf "$tmp/new.tar.gz" -C "$tmp/new" --strip-components 1 2>/dev/null || fail "could not unpack $new"
new=$(version "$tmp/new/VERSION") && newer "$new" "$have" || fail "the package is not the new version yet"
HERDR_APP_HOME=$tmp/home sh "$tmp/new/install.sh" --home "$tmp/home" --no-switch >"$tmp/log" 2>&1 \
	|| fail "$new did not pass: $(grep '^lerdr:' "$tmp/log" | tail -1)"

# Installing replaces this very mod, and Herdr then starts it again: the
# installer runs on its own, and clears up after itself.
trap - EXIT
nohup sh -c 'sh "$1/new/install.sh" --home "$2" --no-check --no-switch; rm -rf "$1"' sh "$tmp" "$HOME_DIR" >/dev/null 2>&1 &
echo "installing $new"
