#!/bin/sh
# Makes out/MovieDate-Setup.exe (needs NSIS). Run build.sh first.
set -e; cd "$(dirname "$0")"; makensis -V2 -DAPP=../out/windows/MovieDate -DOUT=../out setup.nsi
