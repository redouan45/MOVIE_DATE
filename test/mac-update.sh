#!/bin/bash
# The Mac app replaces itself with a newer version from a pretend GitHub, on a real Mac.
bad=0; ok() { if [ "$2" = 0 ]; then echo "PASS $1"; else echo "FAIL $1"; bad=$((bad+1)); fi; }
A="/Applications/Movie Date.app"; API=http://127.0.0.1:8798; W=$PWD/new; mkdir -p "$W/app"; sw_vers | tr '\n' ' '; uname -m
[ "$(uname -m)" = arm64 ] && sudo softwareupdate --install-rosetta --agree-to-license >/dev/null 2>&1
version() { curl -s -m 2 $API/hello | sed -n 's/.*"version":"\([^"]*\)".*/\1/p'; }
is() { for i in $(seq "$2"); do [ "$(version)" = "$1" ] && return 0; sleep 1; done; echo "version is '$(version)'"; return 1; }
post() { curl -s -m 30 -X POST -H 'x-movie-date: 1' -d "${2:-{\}}" $API/$1; }
state() { for i in $(seq 60); do curl -s -m 2 $API/update | grep -q "$1" && return 0; sleep .5; done; curl -s $API/update; echo; return 1; }
count() { pgrep -f 'Movie Date.app/Contents/MacOS/Movie Date' | wc -l | tr -d ' '; }
hdiutil attach -quiet -nobrowse dl/MovieDate-Mac.dmg; cp -R "/Volumes/Movie Date/Movie Date.app" "$W/app/"; cp -R "$W/app/Movie Date.app" /Applications/; hdiutil detach -quiet "/Volumes/Movie Date"
OLD=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$A/Contents/Info.plist")
FULL=$OLD; [[ $OLD = *.*.* ]] || FULL=$OLD.0 # as it is in the engine: 3.1 is 3.1.0 there

# make <file> <version> [what to change]: a disk image like the real one
make() {
  rm -rf "$W/s"; mkdir "$W/s"; cp -R "$W/app/Movie Date.app" "$W/s/"; local a="$W/s/Movie Date.app"
  /usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $2" "$a/Contents/Info.plist"; sed -i '' "s/version: \"$FULL\"/version: \"$2.0\"/" "$a/Contents/Resources/app/helper.cjs"
  [ "$3" = stranger ] && /usr/libexec/PlistBuddy -c 'Set :CFBundleIdentifier com.example.other' "$a/Contents/Info.plist"
  [ "$3" = broken ] && { printf '#!/bin/bash\nexit 1\n' > "$a/Contents/MacOS/node"; codesign --force -s - "$a/Contents/MacOS/node"; }
  codesign --force -s - "$a"; [ "$3" = changed ] && echo "// changed after signing" >> "$a/Contents/Resources/app/helper.cjs"
  for i in 1 2 3 4; do hdiutil create -quiet -ov -volname "Movie Date" -srcfolder "$W/s" -fs HFS+ -format UDZO "$W/$1.dmg" && break; sleep 5; done # sometimes the disk is busy
}
# offer <file> <version> [fingerprint]: what the pretend GitHub says is newest
offer() { echo "{\"tag_name\":\"v$2\",\"assets\":[{\"name\":\"MovieDate-Mac.1.dmg\",\"size\":$(stat -f %z "$W/$1.dmg"),\"digest\":\"sha256:${3:-$(shasum -a 256 "$W/$1.dmg" | cut -d' ' -f1)}\",\"browser_download_url\":\"http://127.0.0.1:9381/$1.dmg\"}]}" > "$W/latest"; post update/check | grep -q "\"latest\":\"$2\""; }
make good 90.1; make stranger 91.1 stranger; make changed 91.1 changed; make broken 92.1 broken
(cd "$W" && exec python3 -m http.server 9381 >/dev/null 2>&1) & H=$!
for i in $(seq 40); do curl -s -m 2 http://127.0.0.1:9381/ >/dev/null && break; sleep .5; done

launchctl setenv MOVIEDATE_RELEASES http://127.0.0.1:9381/latest; defaults write com.redouan.moviedate Welcomed -bool true
open "$A" --args --quiet; is "$OLD" 60; ok "starts, version $OLD" $?
post memory '{"us":{"name":"Test","room":"ABCDEFGHJK","partner":"","seat":0}}' >/dev/null
[ "$(xattr "$A" | grep -c quarantine)" = 0 ]; ok "not marked as a download to begin with" $?

offer good 90.1 "$(printf '0%.0s' {1..64})"; ok "hears about a new version" $?
post update/go >/dev/null; state damaged; ok "refuses a damaged file" $?
offer stranger 91.1; post update/go >/dev/null; state 'isn’t Movie Date'; ok "refuses another app" $?
offer changed 91.1; post update/go >/dev/null; state 'couldn’t be unpacked'; ok "refuses an app changed after signing" $?
offer good 93.1; post update/go >/dev/null; state 'older version'; ok "refuses an older app than it says" $?
[ "$(version)" = "$OLD" ] && [ ! -e /Applications/.movie-date-new.app ]; ok "nothing changed so far" $?

offer good 90.1; T=$SECONDS; post update/go >/dev/null; is 90.1 90; ok "replaces itself, in $((SECONDS-T)) seconds" $?
sleep 4; [ "$(count)" = 1 ]; ok "one copy running" $?
xattr -r "$A" | grep -c quarantine | grep -qx 0; ok "macOS has no reason to block it" $?
codesign --verify --deep --strict "$A"; ok "its signature is whole" $?
curl -s $API/memory | grep -q ABCDEFGHJK; ok "the room is still there" $?
[ -z "$(ls -A /Applications | grep '^\.movie-date')" ]; ok "nothing left lying around" $?
osascript -e 'tell application "System Events" to tell process "Movie Date" to get name of every menu item of menu 1 of menu bar item 1 of menu bar 1' 2>&1 | head -2

offer broken 92.1; post update/go >/dev/null; sleep 12; is 90.1 100; ok "one that doesn't start: the old one comes back" $?
sleep 2; post update/check | grep -q 'didn’t start'; ok "and says so" $?
[ "$(count)" = 1 ] && [ -z "$(ls -A /Applications | grep '^\.movie-date')" ]; ok "and nothing is left over" $?

# Started by macOS at login, where everything it started normally ends with it
osascript -e 'with timeout of 20 seconds' -e 'tell application "Movie Date" to quit' -e 'end timeout'; sleep 5
P="$HOME/Library/LaunchAgents/com.redouan.moviedate.plist"; mkdir -p "$(dirname "$P")"
/usr/libexec/PlistBuddy -c 'Add :Label string com.redouan.moviedate' -c 'Add :ProgramArguments array' -c "Add :ProgramArguments:0 string $A/Contents/MacOS/Movie Date" -c 'Add :ProgramArguments:1 string --quiet' -c 'Add :RunAtLoad bool true' "$P" >/dev/null
launchctl load "$P"; is 90.1 40; ok "starts at login" $?
make later 94.1; offer later 94.1; post update/go >/dev/null; is 94.1 90; ok "replaces itself then too" $?

kill $H; tail -12 "$HOME/.movie-date/log.txt"; echo "failed: $bad"; [ $bad = 0 ]
