#!/bin/bash
# Makes dist/rex-recorder-macos-arm64.tar.gz: the program and the skill. It builds in a folder of its own, as an installed link may lead to target/release.
set -euo pipefail
cd "$(dirname "$0")"
out=target/package/out
export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-$PWD/target/package}
# Without this, the paths of whoever built it are in the program.
RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=$PWD=/rex-recorder" cargo build --release --locked --target aarch64-apple-darwin -q
rm -rf "$out"; mkdir -p "$out" dist
cp "$CARGO_TARGET_DIR/aarch64-apple-darwin/release/rex-recorder" "$out/"
cp -R skill "$out/skill"
find "$out" -name .DS_Store -delete
codesign --sign - --force --identifier rex-recorder "$out/rex-recorder" 2>/dev/null
if grep -raqF -e "$HOME" -e "$PWD" -e "$CARGO_TARGET_DIR" "$out"; then echo "A path of this Mac is in the package" >&2; exit 1; fi
COPYFILE_DISABLE=1 tar czf dist/rex-recorder-macos-arm64.tar.gz --no-xattrs --no-mac-metadata --uid 0 --gid 0 --uname '' --gname '' -C "$out" rex-recorder skill
shasum -a 256 dist/rex-recorder-macos-arm64.tar.gz
