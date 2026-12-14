#!/bin/sh
# Release a new version: vp run release beta|patch|minor|major
#
# Raises the version, then pushes the release commit and its tag. The tag
# starts the Release workflow, which publishes the library to npm and the
# extension to the VS Code Marketplace.
#
# `beta` raises the version to the next beta, such as 1.0.0-beta.1, and is
# published to npm only, under the `beta` tag: the Marketplace takes no
# version with a suffix, so the extension keeps its version. Until 1.0.0
# every release is a beta, so once it is on npm `latest` is moved to it too.
# It starts from a clean working tree.
set -eu
cd "$(dirname "$0")/.."

vp run verify
part="${1:?Say which part of the version to raise: beta, patch, minor or major}"
if [ "$part" = beta ]; then
	pnpm version prerelease --preid=beta --no-git-tag-version
	version=$(node -p "require('./package.json').version")
else
	pnpm version "$part" --no-git-tag-version
	version=$(node -p "require('./package.json').version")
	(cd vscode && pnpm version "$version" --no-git-tag-version --no-git-checks)
fi

git commit -am "Release v$version"
git tag "v$version"
git push origin main "v$version"

echo "v$version is on its way: https://github.com/Hello10/diagrams/actions"

if [ "$part" = beta ]; then
	sh scripts/tag-latest.sh
fi
