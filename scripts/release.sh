#!/bin/sh
# Release a new version of everything: vp run release patch|minor|major
#
# Raises the version, then pushes the release commit and its tag. The tag
# starts the Release workflow, which publishes the library to npm, the
# extension to the VS Code Marketplace, and the docs to diagrams.hello10.com.
# It starts from a clean working tree.
set -eu
cd "$(dirname "$0")/.."

vp run verify
pnpm version "${1:?Say which part of the version to raise: patch, minor or major}" --no-git-tag-version
version=$(node -p "require('./package.json').version")
(cd vscode && pnpm version "$version" --no-git-tag-version --no-git-checks)

git commit -am "Release v$version"
git tag "v$version"
git push origin main "v$version"

echo "v$version is on its way: https://github.com/Hello10/diagrams/actions"
