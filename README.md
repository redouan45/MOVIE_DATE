# Movie Date by Redouan

Watch torrent magnet movies Together!

Watch movies in sync from two homes, with chat and reactions over the picture. Made for two people, each on any of their devices.

## Your phone and your laptop

Use the same name and the same room code on all your devices. The one you open last is the one in use, and your other one steps aside until you choose **Use it here instead** there. If you change your name, change it on each device.

| Version | Latest | Notes |
| --- | --- | --- |
| Windows | 3.1.3 | Installer. Own window, runs from the tray, keeps finished movies in `cashed_movies` |
| Android and Android TV | 3.1.3 | One app for phones and TVs. Keeps finished movies in Movies > `cashed_movies`, or a folder you choose |
| Mac | 3.1.3 | Menu bar app for macOS 10.15 and newer. Keeps finished movies in Movies > `cashed_movies` |

Downloads are under **Releases**. What changed is in [CHANGELOG.md](CHANGELOG.md).

## On a TV

The Android app also runs on Android TV and Google TV, with only the remote. During a movie: OK plays and pauses, left and right skip 10 seconds, up brings the reactions, down the controls, and Back closes what's open.

To install it, get the app **Downloader** from the TV's store, and open `github.com/redouan45/MOVIE_DATE/releases/latest/download/MovieDate-Android.apk` in it. After that the app downloads new versions itself. H.264 movies up to 1080p are the safe choice, because most TVs are slow at converting other formats.

## Search and posters

Titles, ratings and posters come from Stremio's public list (`v3-cinemeta.strem.io` and `images.metahub.space`). The names of links you paste are looked up there too. Versions to watch come from the Stremio addons you add yourself. The addresses are shared between the two of you, directly.

## How it fits together

- `src/helper/`: the program that runs on each device. It downloads the movie and hands it to the page. It only listens on 127.0.0.1.
- `src/page/`: everything you see. The two pages talk directly to each other over WebRTC (PeerJS introduces them).
- `build.js` joins the files of each into one, in the order it lists. They share their variables, so they aren't separate modules.
- `windows/`: the tray program, Movie Date.exe
- `android/`: the Android app, for phones and TVs. What's different on a TV is in `src/page/tv.js`
- `mac/`: the Mac menu bar app
- `test/`: installs and uses the app on real Windows and Mac machines. `npm test` checks the rest on one computer (needs ffmpeg and Playwright)

## Building

Every upload is built and tested on GitHub's own Windows and Mac machines. Open the newest run under **Actions** to download `MovieDate-Setup` and `MovieDate-Mac`.

Needs Node.js. `npm install`, then `npm run build` makes `dist/helper.cjs` and `dist/index.html`, which every version uses.

**Windows:** `windows/build.sh` (needs mingw-w64). Put these in `vendor/` first: `node.exe` (Node 24) and `ffmpeg.exe` (6.1.1).

The window uses Microsoft's WebView2. Its loader, version 1.0.3296.44, is in `windows/webview2/`. Then `windows/setup.sh` (needs NSIS) makes the installer.

**Mac:** `mac/build.sh`, on a Mac. Put Intel builds of Node 20 and ffmpeg 6.1.1 in `vendor/` first, as `node-mac` and `ffmpeg-mac`.

**Layout of the code:** Prettier for the page and the engine, `clang-format` (settings in `.clang-format`) for the Android, Windows and Mac programs.

**Android:** `android/build.sh` (needs the Android build tools with platform 23, clang and lld). Put these in `vendor/` first:

- `nm/`: npm package `nodejs-mobile-react-native` 18.20.4, unpacked, with its libnode files uncompressed
- `rn/x/`: `libc++_shared.so` for each processor type, from npm package `react-native` 0.70.15
- `ffmpeg-linux-arm64` and `ffmpeg-linux-arm`: static ffmpeg 6.1.1

The signing key is **not** in this repository. Updates only install over the current app if they're signed with the same key, so keep a private backup. Point `KEYSTORE` at it and set `KEYPASS` to its password when building.

After building, `node test/apk.js` checks that the app has every part its code uses.
