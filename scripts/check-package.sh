#!/bin/sh
# Installs the packed package the way the README does, in clean prefixes, then upgrades a kept
# profile from the published release (PREVIOUS, default latest). Needs npm registry access.
set -eu
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
root=$(pwd)
npm pack --silent --pack-destination "$work" >/dev/null
tarball=$(ls "$work"/*.tgz)
echo "packed $(basename "$tarball")"

echo "== clean global install"
HOME="$work/home-global"; export HOME
npm install --global --prefix "$work/global" --ignore-scripts --no-audit --no-fund "$tarball" >/dev/null
PATH="$work/global/bin:$PATH" sh -c 'poly bootstrap && poly bootstrap && poly validate >/dev/null && poly doctor >/dev/null && echo "global: bootstrap twice, validate and doctor passed"'

echo "== clean project install"
HOME="$work/home-project"; export HOME
mkdir -p "$work/project" && cd "$work/project" && npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund "$tarball" >/dev/null
npx --no-install poly bootstrap && npx --no-install poly validate >/dev/null && npx --no-install poly doctor >/dev/null && echo "project: bootstrap, validate and doctor passed"

cd "$root"
echo "== upgrade from @jabez007/pi-poly-agent@${PREVIOUS:-latest} with a kept profile"
HOME="$work/home-upgrade"; export HOME
npm install --global --prefix "$work/upgrade" --ignore-scripts --no-audit --no-fund "@jabez007/pi-poly-agent@${PREVIOUS:-latest}" >/dev/null
PATH="$work/upgrade/bin:$PATH" poly bootstrap
cp "$HOME/.poly/agent/poly.json" "$work/poly-before.json"
npm install --global --prefix "$work/upgrade" --ignore-scripts --no-audit --no-fund "$tarball" >/dev/null
PATH="$work/upgrade/bin:$PATH" sh -c 'poly bootstrap && poly bootstrap && poly validate >/dev/null && poly doctor >/dev/null'
cmp "$work/poly-before.json" "$HOME/.poly/agent/poly.json" && echo "upgrade: poly.json kept unchanged"
# Bootstrap must leave exactly one extension entry, pointing at the upgraded package.
node -e '
const fs = require("node:fs");
const list = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).extensions || [];
const poly = list.filter((path) => path.includes("pi-poly-agent"));
const version = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).version;
if (poly.length !== 1 || !fs.existsSync(poly[0])) throw new Error("expected one existing Poly extension entry");
console.log(`upgrade: one extension entry, package version ${version}`);
' "$HOME/.poly/agent/settings.json" "$work/upgrade/lib/node_modules/@jabez007/pi-poly-agent/package.json"
