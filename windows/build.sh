#!/bin/sh
# Makes out/MovieDate-Windows.zip
set -e; cd "$(dirname "$0")"; O=../out/windows/MovieDate; mkdir -p "$O/app"
x86_64-w64-mingw32-windres app.rc -O coff -o ../out/app.res
x86_64-w64-mingw32-gcc -O2 -s -municode -mwindows -finput-charset=UTF-8 main.c ../out/app.res -o "$O/Movie Date.exe" -static -lwinhttp -lshell32 -ladvapi32 -luser32
cp README.txt "$O/"; cp ../dist/helper.cjs ../dist/index.html ../vendor/node.exe ../vendor/ffmpeg.exe "$O/app/"
cd ../out/windows; zip -qr -9 -FS ../MovieDate-Windows.zip MovieDate
