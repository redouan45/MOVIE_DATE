#!/bin/bash
# Installs and uses Movie Date on a real Mac.
bad=0; ok() { if [ "$2" = 0 ]; then echo "PASS $1"; else echo "FAIL $1"; bad=$((bad+1)); fi; }
up() { for i in $(seq 80); do curl -s -m 2 http://127.0.0.1:8798/hello | grep -q movie-date && return 0; sleep .5; done; return 1; }
down() { for i in $(seq 30); do pgrep -f 'Movie Date.app/Contents/MacOS/node' >/dev/null || return 0; sleep .5; done; return 1; }
A="/Applications/Movie Date.app"; L="$HOME/Movies/cashed_movies"; sw_vers | tr '\n' ' '; uname -m
[ "$(uname -m)" = arm64 ] && { sudo softwareupdate --install-rosetta --agree-to-license >/dev/null 2>&1; }
hdiutil attach -quiet -nobrowse dl/MovieDate-Mac.dmg; ls "/Volumes/Movie Date"; cp -R "/Volumes/Movie Date/Movie Date.app" /Applications/; ok "copies from the disk image" $?
codesign --verify --deep --strict "$A"; ok "signature is whole" $?
defaults write com.redouan.moviedate Welcomed -bool true
mkdir -p "$HOME/Library/Application Support/Google/Chrome"; touch "$HOME/Library/Application Support/Google/Chrome/First Run"
open -a "Google Chrome" --args --no-first-run --no-default-browser-check --use-mock-keychain about:blank; sleep 8
open "$A"; up; ok "starts" $?; sleep 5; [ "$(pgrep -f 'Movie Date.app/Contents/MacOS/Movie Date' | wc -l | tr -d ' ')" = 1 ]; ok "one copy running" $?
pgrep -l "Chrome" | head -1; [ -d "$L/.unfinished" ]; ok "folder in Movies" $?
curl -s -X POST -H 'x-movie-date: 1' -d '{"us":{"name":"Test","room":"ABCDEFGHJK","partner":"","seat":0}}' http://127.0.0.1:8798/memory >/dev/null
MAGNET_OUT=$PWD/link.txt WAIT_FOR_LINK=1 node test/engine.js "$A/Contents/MacOS/ffmpeg" "$L" keep > engine.txt & J=$!
for i in $(seq 60); do [ -s link.txt ] && break; sleep 1; done; sleep 2; open -b com.redouan.moviedate "$(cat link.txt)"; ok "takes a magnet link" $?
sleep 15; pgrep -lf 'Google Chrome$|Safari$' | head -3; echo "tabs: $(osascript -e 'tell application "Google Chrome" to get {URL, title} of tabs of windows' 2>&1 | head -c 600)"; echo "still waiting for a page: $(curl -s -H 'x-movie-date: 1' http://127.0.0.1:8798/link | head -c 200)"
wait $J; ok "engine test" $?; cat engine.txt
osascript -e 'tell application "System Events" to tell process "Movie Date" to get name of every menu item of menu 1 of menu bar item 1 of menu bar 1' 2>&1 | head -2
osascript -e 'tell application "System Events" to tell process "Movie Date"' -e 'click menu bar item 1 of menu bar 1' -e 'delay 1' -e 'click menu item "Open at Login" of menu 1 of menu bar item 1 of menu bar 1' -e 'end tell' ; sleep 1
P="$HOME/Library/LaunchAgents/com.redouan.moviedate.plist"; [ -f "$P" ] && plutil -lint "$P"; ok "open at login" $?
pkill -9 -f 'Contents/MacOS/node.*helper.cjs'; sleep 4; up; ok "restarts the engine after a crash" $?
osascript -e 'tell application "Movie Date" to quit'; down; ok "quits cleanly" $?; sleep 2; ! pgrep -f 'Movie Date.app/Contents/MacOS/Movie Date' >/dev/null; ok "nothing left running" $?
if [ -f "$P" ]; then launchctl load "$P"; up; ok "starts the way it does at login" $?; open "$A"; sleep 3; [ "$(pgrep -f 'Movie Date.app/Contents/MacOS/Movie Date' | wc -l | tr -d ' ')" = 1 ]; ok "opening it again doesn't start a second one" $?; fi
rm -rf "$A"; cp -R "/Volumes/Movie Date/Movie Date.app" /Applications/; [ -f "$L/Test Film 2026.mkv" ]; ok "replacing the app keeps the movie" $?
pkill -9 -f 'Movie Date.app/Contents/MacOS/Movie Date'; down; ok "engine stops if the menu bar app dies" $?
mkdir -p q && cp -R "$A" q/ && xattr -w com.apple.quarantine "0083;00000000;Safari;" "q/Movie Date.app"; spctl -a -vv "q/Movie Date.app" 2>&1 | head -2
node test/safari.js; ok "page and player work in the Safari engine" $?
tail -15 "$HOME/.movie-date/log.txt"; echo "failed: $bad"; [ $bad = 0 ]
