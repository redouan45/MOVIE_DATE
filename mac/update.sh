#!/bin/bash
# Puts a new version in place of this one: update.sh "/Applications/Movie Date.app" <process to wait for>
# If the new one doesn't start, the old one comes back.
app=$1 pid=$2 dir=$(dirname "$1") box="$HOME/.movie-date/update"
new="$dir/.movie-date-new.app" old="$dir/.movie-date-old.app" want=$(cat "$box/version")
answers() { for i in $(seq "$1"); do curl -s -m 2 http://127.0.0.1:8798/hello | grep -q "\"version\":\"$want\"" && return 0; sleep 1; done; return 1; }
for i in $(seq 60); do kill -0 "$pid" 2>/dev/null || break; sleep .5; done
[ -d "$new" ] || { open "$app" --args --quiet; exit 1; }
rm -rf "$old"
mv "$app" "$old" && mv "$new" "$app" || { [ -d "$app" ] || mv "$old" "$app"; echo "$want" > "$box/failed"; open "$app" --args --quiet; exit 1; }
open "$app" --args --quiet
if answers 60; then rm -rf "$old"; exit 0; fi
pkill -9 -f "$app/Contents/MacOS/"; sleep 1
rm -rf "$app"; mv "$old" "$app"; echo "$want" > "$box/failed"
open "$app" --args --quiet
