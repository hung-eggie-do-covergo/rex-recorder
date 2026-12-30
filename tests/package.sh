#!/bin/bash
# Installs the package as the README says, word for word, in an empty home with a short PATH. Then asks for a line, updates while it waits, and uninstalls.
set -uo pipefail
cd "$(dirname "$0")/.."
package=$PWD/dist/rex-recorder-macos-arm64.tar.gz
block() { awk -v start="$1" 'index($0, start)==1{on=1} on&&/^```$/{exit} on&&code{print} on&&/^```sh$/{code=1}' README.md; }
steps=$(block "With the package") remove=$(block "**Uninstall:**")
home=$(mktemp -d) bad=0
clean() { env -i HOME="$home" PATH=/usr/bin:/bin:/usr/sbin:/sbin:"$home/.local/bin" REX_RECORDER_PORT=$port TERM=dumb "$@"; }
port=$((20000 + RANDOM))
check() { if [ "$1" = 0 ]; then echo "ok   $2"; else echo "BAD  $2"; bad=1; fi; }
server() { lsof -ti "tcp:$port" -sTCP:LISTEN; }
until_true() { for _ in $(seq 80); do "$@" >/dev/null 2>&1 && return 0; sleep .5; done; return 1; }

mkdir "$home/Downloads" "$home/work"; cp "$package" "$home/Downloads/"
clean bash -ec "$steps"; check $? "the README's lines run"
[ "$(clean which rex-recorder)" = "$home/.local/bin/rex-recorder" ]; check $? "the command is found"
[ -f "$home/.claude/skills/rex-recorder/SKILL.md" ]; check $? "the skill is found"
cd "$home/work"
clean rex-recorder ask "Hello there." --out hello.wav >"$home/out" 2>"$home/err" & asks=$!
until_true grep -q 'http://localhost' "$home/err"; check $? "it asks, and prints the link"
until_true grep -q 'Install Rex' "$home/err"; check $? "without Rex it says what to install: $(grep -i rex.com "$home/err" || cat "$home/err")"
link=$(grep -o 'http://[^ ]*' "$home/err" | head -1)
[ "$(curl -s -o /dev/null -w '%{http_code}' "$link")" = 200 ]; check $? "the page is there"
first=$(server)
sleep 11
clean bash -ec "$(grep -E '^(cd|tar) ' <<<"$steps")"; check $? "an update unpacks while it runs"
changed() { local new; new=$(server) && [ -n "$new" ] && [ "$new" != "$first" ]; }
until_true changed; check $? "and the new one takes over by itself"
kill -0 $asks; check $? "the agent still waits"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$link")" = 200 ]; check $? "at the same link"
id=$(grep -o 'Request [0-9a-f]*' "$home/err" | head -1 | cut -d' ' -f2)
curl -s -X POST -H 'content-type: application/json' -d "{\"request\":\"$id\"}" "${link%%\?*}finish" >/dev/null
wait $asks; [ $? = 3 ]; check $? "and gets the answer: Not now"
grep -h panicked "$home"/Library/Application\ Support/rex-recorder/server.log; cat "$home"/Library/Application\ Support/rex-recorder/server.log
last=$(server); [ -n "$last" ] && kill $last
cd /; clean bash -ec "$remove" && [ -z "$(ls -A "$home/.local/bin" "$home/.claude/skills" "$home/.local/share" | grep -v :)" ]; check $? "the lines to uninstall leave only the takes"
[ $bad = 0 ] && rm -rf "$home" && echo "all passed" || { echo "failed, see $home"; exit 1; }
