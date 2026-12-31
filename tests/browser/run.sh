#!/bin/sh
# Builds, then runs the browser tests given at the same time, by default all that need no container. Each has its own server and browser.
cd "$(dirname "$0")" && (cd ../.. && cargo build -q) || exit 1
sed -n '/<script type="module">/,/<\/script>/p' ../../src/page.html | sed '1d;$d' | node --input-type=module --check || exit 1
logs=$(mktemp -d); [ $# -gt 0 ] || set -- flow keys two trouble agents refused flag queue inside tab session quiet live deaf
for name; do (node "$name.mjs" > "$logs/$name" 2>&1; echo "exit $?" >> "$logs/$name") & done; wait
for name; do echo "== $name"; cat "$logs/$name"; done; ! grep -L "^exit 0" "$logs"/* | grep .
