#!/bin/bash
# Downloads what libs.txt names into vendor/player, and refuses anything that isn't exactly what it was.
set -e; cd "$(dirname "$0")"; D=../vendor/player; mkdir -p $D
while read -r sum url; do
  [ "$sum" = '#' ] && continue; f=$D/$(basename "$url")
  [ -f "$f" ] || curl -fsSL "$url" -o "$f"
  echo "$sum  $f" | sha256sum -c --quiet || { rm -f "$f"; exit 1; }
  case $f in
    *.aar) unzip -qo -p "$f" classes.jar > "${f%.aar}.jar" ;;
    */platform-*.zip) [ -f $D/android.jar ] || unzip -qo -j "$f" '*/android.jar' -d $D ;;
  esac
done < libs.txt
