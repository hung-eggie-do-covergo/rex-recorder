#!/bin/bash
# Makes dist/rex-recorder-macos-arm64.tar.gz: the program, the skill and the licenses. It builds in a folder of its own, as an installed link may lead to target/release.
set -euo pipefail
cd "$(dirname "$0")"
out=target/package/out
export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-$PWD/target/package}
# Without this, the paths of whoever built it are in the program.
RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=$PWD=/rex-recorder" cargo build --release --locked --target aarch64-apple-darwin -q
rm -rf "$out"; mkdir -p "$out" dist
cp "$CARGO_TARGET_DIR/aarch64-apple-darwin/release/rex-recorder" "$out/"
cp -R skill "$out/skill"
cp LICENSE "$out/"
cp "$(rustc --print sysroot)/share/doc/rust/COPYRIGHT-library.html" "$out/LICENSES-rust.html"
{ cargo metadata --format-version 1 --locked --filter-platform aarch64-apple-darwin; cargo tree --locked --target aarch64-apple-darwin -e normal,no-proc-macro --prefix none -f '{p}'; } | python3 -c '
import json, pathlib, sys
packages = {(p["name"], p["version"]): p for p in json.loads(sys.stdin.readline())["packages"]}
texts = {}
for name, version in sorted({tuple(line.split()[:2]) for line in sys.stdin if not line.startswith("rex-recorder ")}):
    package = packages[name, version[1:]]
    files = [f for f in sorted(pathlib.Path(package["manifest_path"]).parent.iterdir()) if f.is_file() and any(word in f.name.upper() for word in ("LICEN", "NOTICE", "COPYING", "COPYRIGHT"))]
    # Of two licenses to choose from, MIT is the short one. A third file is there for a reason, so it stays.
    if any("MIT" in f.name.upper() for f in files): files = [f for f in files if not any(word in f.name.upper() for word in ("APACHE", "UNLICENSE"))]
    if not files: sys.exit(f"{name} has no license file")
    for f in files: texts.setdefault(f.read_text().strip(), []).append("%s %s (%s)" % (name, version[1:], package["license"]))
print("The program contains these Rust libraries.\n")
for text, names in texts.items(): print("=" * 80 + "\n" + "\n".join(names) + "\n\n" + text + "\n")
' > "$out/LICENSES-crates.txt"
find "$out" -name .DS_Store -delete
codesign --sign - --force --identifier rex-recorder "$out/rex-recorder" 2>/dev/null
if grep -raqF -e "$HOME" -e "$PWD" -e "$CARGO_TARGET_DIR" "$out"; then echo "A path of this Mac is in the package" >&2; exit 1; fi
COPYFILE_DISABLE=1 tar czf dist/rex-recorder-macos-arm64.tar.gz --no-xattrs --no-mac-metadata --uid 0 --gid 0 --uname '' --gname '' -C "$out" rex-recorder skill LICENSE LICENSES-crates.txt LICENSES-rust.html
shasum -a 256 dist/rex-recorder-macos-arm64.tar.gz
