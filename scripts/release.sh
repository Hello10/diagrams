#!/bin/sh
# Release a new version of everything: vp run release patch|minor|major
#
# Publishes the library to npm, deploys the docs site, packages the
# extension for upload to the VS Code Marketplace, and pushes the release
# commit and its tag. It starts from a clean working tree.
set -eu
cd "$(dirname "$0")/.."

vp run verify
pnpm version "${1:?Say which part of the version to raise: patch, minor or major}" --no-git-tag-version
version=$(node -p "require('./package.json').version")
(cd vscode && pnpm version "$version" --no-git-tag-version --no-git-checks)

pnpm publish --no-git-checks
vp run site:deploy
(cd vscode && pnpm dlx @vscode/vsce package)

git commit -am "Release v$version"
git tag "v$version"
git push origin main "v$version"

echo "Upload vscode/diagrams-$version.vsix at https://marketplace.visualstudio.com/manage"
