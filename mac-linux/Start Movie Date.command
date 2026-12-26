#!/bin/bash
cd "$(dirname "$0")/app" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then echo "Movie Date needs Node.js. Install it from https://nodejs.org, then open this again."; read -r; exit 1; fi
command -v ffmpeg >/dev/null || echo "Tip: install ffmpeg (brew install ffmpeg) so MKV files play with sound."
node helper.cjs
