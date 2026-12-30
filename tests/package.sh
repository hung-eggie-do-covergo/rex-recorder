#!/bin/bash
# Installs the package with the README's own lines, in an empty home with a short PATH. Then asks for a line, updates while it waits, and uninstalls.
set -uo pipefail
cd "$(dirname "$0")/.."
package=$PWD/dist/rex-recorder-macos-arm64.tar.gz web=$((40000 + RANDOM % 9000))
# All commands under a heading. Only GitHub's address is replaced, by a server on this Mac.
block() { awk -v start="## $2" '/^## /{on=($0==start)} on&&/^```$/{code=0} on&&code{print} on&&/^```sh$/{code=1}' "$1" | sed "s|https://github.com|http://localhost:$web|"; }
steps=$(block README.md Install) remove=$(block docs/install.md Uninstall)
home=$(mktemp -d) bad=0
clean() { env -i HOME="$home" PATH=/usr/bin:/bin:/usr/sbin:/sbin:"$home/.local/bin" REX_RECORDER_PORT=$port TERM=dumb "$@"; }
port=$((20000 + RANDOM))
check() { if [ "$1" = 0 ]; then echo "ok   $2"; else echo "BAD  $2"; bad=1; fi; }
server() { lsof -ti "tcp:$port" -sTCP:LISTEN; }
until_true() { for _ in $(seq 80); do "$@" >/dev/null 2>&1 && return 0; sleep .5; done; return 1; }

served=$home/web/hung-eggie-do-covergo/rex-recorder/releases/latest/download
mkdir -p "$home/work" "$served"; cp "$package" "$served/"
python3 -m http.server "$web" --bind localhost --directory "$home/web" 2>/dev/null & serves=$!; trap 'kill $serves' EXIT
until_true curl -sf "http://localhost:$web/"; cd "$home"
clean bash -ec "$steps"; check $? "the README's lines run"
[ "$(clean which rex-recorder)" = "$home/.local/bin/rex-recorder" ]; check $? "the command is found"
[ -f "$home/.claude/skills/rex-recorder/SKILL.md" ]; check $? "the skill is found"
[ -s "$home/rex-recorder/LICENSE" ] && [ -s "$home/rex-recorder/LICENSES-crates.txt" ] && [ -s "$home/rex-recorder/LICENSES-rust.html" ]; check $? "the licenses are there"
cd "$home/work"
clean rex-recorder ask "Hello there." --out hello.wav >"$home/out" 2>"$home/err" & asks=$!
until_true grep -q 'http://localhost' "$home/err"; check $? "it asks, and prints the link"
until_true grep -q 'Install Rex' "$home/err"; check $? "without Rex it says what to install: $(grep -i rex.com "$home/err" || cat "$home/err")"
link=$(grep -o 'http://[^ ]*' "$home/err" | head -1)
[ "$(curl -s -o /dev/null -w '%{http_code}' "$link")" = 200 ]; check $? "the page is there"
first=$(server)
sleep 11; cd "$home"
clean bash -ec "cd rex-recorder; $(grep '^curl ' <<<"$steps")"; check $? "an update unpacks while it runs"
changed() { local new; new=$(server) && [ -n "$new" ] && [ "$new" != "$first" ]; }
until_true changed; check $? "and the new one takes over by itself"
kill -0 $asks; check $? "the agent still waits"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$link")" = 200 ]; check $? "at the same link"
id=$(grep -o 'Request [0-9a-f]*' "$home/err" | head -1 | cut -d' ' -f2)
curl -s -X POST -H 'content-type: application/json' -d "{\"request\":\"$id\"}" "${link%%\?*}finish" >/dev/null
wait $asks; [ $? = 3 ]; check $? "and gets the answer: Not now"
grep -h panicked "$home"/Library/Application\ Support/rex-recorder/server.log; cat "$home"/Library/Application\ Support/rex-recorder/server.log
last=$(server); [ -n "$last" ] && kill $last
clean bash -ec "$remove" && [ -z "$(ls -A "$home/.local/bin" "$home/.claude/skills" | grep -v :)" ]; check $? "the lines to uninstall take the links away"
kill $serves; wait $serves 2>/dev/null; trap - EXIT
[ $bad = 0 ] && rm -rf "$home" && echo "all passed" || { echo "failed, see $home"; exit 1; }
