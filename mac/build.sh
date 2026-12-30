#!/bin/bash
# Makes out/MovieDate-Mac.dmg. Runs on a Mac. Needs vendor/node-mac and vendor/ffmpeg-mac (both Intel) and dist/.
set -euo pipefail; cd "$(dirname "$0")"; S=../out/mac/stage; A="$S/Movie Date.app"; mkdir -p "$A/Contents/MacOS" "$A/Contents/Resources/app" ../out/mac/icon.iconset
clang -arch x86_64 -mmacosx-version-min=10.15 -fobjc-arc -O2 -Wall -Wno-dangling-else -Wno-misleading-indentation -framework Cocoa main.m -o "$A/Contents/MacOS/Movie Date"
cp Info.plist "$A/Contents/"; cp ../dist/helper.cjs ../dist/index.html "$A/Contents/Resources/app/"; cp update.sh menu.png menu@2x.png "$A/Contents/Resources/"
cp ../vendor/node-mac "$A/Contents/MacOS/node"; cp ../vendor/ffmpeg-mac "$A/Contents/MacOS/ffmpeg"; chmod +x "$A/Contents/MacOS/"*
for s in 16 32 128 256 512; do sips -z $s $s icon.png --out ../out/mac/icon.iconset/icon_${s}x$s.png >/dev/null; sips -z $((s*2)) $((s*2)) icon.png --out ../out/mac/icon.iconset/icon_${s}x$s@2x.png >/dev/null; done
iconutil -c icns ../out/mac/icon.iconset -o "$A/Contents/Resources/icon.icns"
# Signed for this Mac only (there's no paid Apple certificate), which stops "the app is damaged" on newer Macs.
for x in node ffmpeg; do codesign --force -s - "$A/Contents/MacOS/$x"; done; codesign --force -s - "$A"; codesign --verify --deep --strict "$A"
ln -sfn /Applications "$S/Applications"; cp "Read me first.txt" "$S/"
hdiutil create -quiet -ov -volname "Movie Date" -srcfolder "$S" -fs HFS+ -format UDZO ../out/MovieDate-Mac.dmg
