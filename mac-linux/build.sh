#!/bin/sh
# Makes out/MovieDate-Mac-Linux.zip
set -e; cd "$(dirname "$0")"; O=../out/mac-linux/MovieDate; mkdir -p "$O/app"
cp README.txt "Start Movie Date.command" "$O/"; chmod +x "$O/Start Movie Date.command"; cp ../dist/helper.cjs ../dist/index.html "$O/app/"
cd ../out/mac-linux; zip -qr -9 -FS ../MovieDate-Mac-Linux.zip MovieDate
