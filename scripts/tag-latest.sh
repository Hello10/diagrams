#!/bin/sh
# Point npm's `latest` at this version: vp run tag:latest
#
# The Release workflow publishes a beta under the `beta` tag only, and the
# identity it publishes by cannot move a tag. Until 1.0.0 every release is a
# beta, so this moves `latest` as well and both tags name the newest version.
# It waits for the version to reach npm, then asks for a sign-in in the browser.
set -eu
cd "$(dirname "$0")/.."

name=$(node -p "require('./package.json').name")
version=$(node -p "require('./package.json').version")
tags="https://registry.npmjs.org/-/package/$(echo "$name" | sed 's|/|%2f|')/dist-tags"

tries=0
until curl -fsS "$tags" | grep -q "\"$version\""; do
	tries=$((tries + 1))
	if [ "$tries" -gt 40 ]; then
		echo "$name@$version has not reached npm. Run vp run tag:latest once it has." >&2
		exit 1
	fi
	echo "Waiting for $name@$version to reach npm..."
	sleep 15
done

if curl -fsS "$tags" | grep -q "\"latest\":\"$version\""; then
	echo "$name@$version is already latest"
	exit 0
fi

pnpm dist-tag add "$name@$version" latest
