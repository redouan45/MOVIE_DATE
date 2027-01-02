# Changelog

Version numbers are shared, but not every version came out for every device. The code of older versions is in the branches `code/two-seats`, `code/1.3`, `code/2.0`, `code/2.1` and `code/2.2`. Versions 1.0 to 1.2 are notes only.

## 3.2 (2 January 2027), Windows, Mac and Android

- 10-bit H.264 movies, common for anime, play as they are in browsers that can, instead of being converted. They start and skip much sooner, and hardly use the processor
- When the browser can't play a movie after all, it's converted from the same moment, instead of an error
- Safari: a skip could leave the movie paused for both of you
- Safari: when a skip never finishes, the movie carries on by itself
- Safari: no more "This browser can’t show the picture" about movies that play fine
- Safari: the movie isn't read far ahead any more
- Mac: converting is done by the video chip, when there is one
- After a skip in a converted movie, the picture comes back sooner
- Android TV: has a new player, which hasn't been confirmed on a real TV yet. See 3.1.1 to 3.1.3 below
- Works together with 3.0 on the other side

## 3.1.3, a test version for Android TV
- Fixed: on Android 12 and newer, the app closed as soon as a movie started loading. A part of the new player was missing. The build now stops when one is
- Fixed: on a TV, the movie wasn't deleted when you closed the app or left the movie for 10 minutes
- On a TV, Settings tells why the app closed by itself, the last time it did
- When Android closes the page because memory is short, it opens again instead of closing the whole app

## 3.1.2, a test version for Android TV

- On a TV, movies play in Android's own video player behind the page, without being repackaged first. If a TV can't play the sound, only the sound is converted. If it can't play the picture either, the player from before takes over
- On a TV, a movie downloads calmly once 90 seconds are ready, so the picture gets the processor
- On a TV, a movie uses 1 GB at most, less when there's little room, and is deleted when you close it. Your place is remembered. There are no downloads for later; ones from before stay until you remove them
- On a TV, Settings only has your name, room code, seat, addons, storage and version, and tells how the last movie was played
- On a TV, versions its video chip can't play come last, marked “Too heavy for this TV”
- On a TV, no blur, shadows or moving effects in the menus

## 3.1.1 (31 December 2026), Android, Windows and Mac

- Movie Date on Android TV and Google TV, with only the remote. It's the same app as for phones, and works together with 3.0 on other devices
- On a TV: larger text and posters, movies always full screen, and a tile on the TV's home screen
- On a TV: new versions are downloaded in the app, and Android asks whether to install them
- Fixed: movies couldn’t be read on 32-bit Android devices, which many TVs are
- When a movie can’t be read, the message says why, and in which version
- Fixed: on a slow device, Movie Date could say it was already open somewhere else while starting
- Fixed: posters and dialogs in browsers from before 2022, like an old Android System WebView or Safari
- Nothing else is new for phones, Windows and Mac

## 3.0 (31 December 2026), Windows, Mac and Android

- One room for your phone and your laptop: open Movie Date on the other one and it takes your place. The movie pauses for your partner, who sees why, and you carry on at the same moment
- The device you left steps aside and never pushes back in. "Use it here instead" brings it back
- Your own second device is no longer taken for your partner, and you each keep your own seat, also after typing the code
- Your lists, hearts, notes and where you stopped move over too
- A name that belongs to neither of you is asked about once
- Android: the phone gives up the room when you leave the app, so it can't keep your laptop out
- Everyone needs 3.0, on all devices. The two of you need different names

## 2.16 (31 December 2026), Windows, Mac and Android

- Android: the chat is back below the movie. Only full screen shows just the reactions and stickers
- Android: after full screen, the page no longer keeps room for the camera on the left

## 2.15 (31 December 2026), Windows, Mac and Android

- Android: full screen really fills the screen, also around the camera. The red bars above and below the movie are gone
- Android: only the reactions and stickers in full screen (in 2.15 also outside it, by mistake)
- Android: less work in the background while downloading, and much less while waiting for Wi-Fi
- Mac: full screen keeps the reactions and controls in Safari older than 16.4
- The message on a paused movie no longer sits under the reactions on small screens
- The player and the home screen only redraw what changed: about 60% less work while a movie is open
- The page also opens in older versions of Safari and Android's browser part, where 2.14 stayed blank
- Android: no big grey play picture before a movie starts
- Cleaner code on all three: the Android, Windows and Mac programs are laid out readably, and unused parts are gone

## 2.14 (31 December 2026), Windows, Mac and Android

- Movies and Series are posters now, with the year and the IMDb rating. Tap one for its page: description, seasons, episodes, and where you are
- Add a whole show or a movie from search, without downloading anything. It's on the list for both of you. A new episode shows "New"
- Search works on Windows and Mac too. Versions are sorted by how many people share them
- Search addons are shared: what one adds or removes, the other gets too. An address that seems to hold a personal key asks first
- Links you paste get a poster when the name and year are clear. "Wrong movie?" lets you choose
- Both of you need this version to see shows and addons the other added
- Fixed: a saved link with several videos couldn't be taken off the list
- Fixed: the page could stay empty on Macs with a Safari older than 16.4

## 2.13 (31 December 2026), Android

- Search by title. Pick a movie or an episode, then one of the versions on offer. You add the address of a Stremio addon once; it stays on this device
- Not on Windows and Mac yet. Your partner can watch along with 2.12 or older

## 2.12 (30 December 2026), Windows, Mac and Android

- Your own stickers: make them from a GIF, a short video or a picture, up to 3 seconds long. The button is next to the reactions
- The background can be taken away: plain colours, green screens, and backgrounds that stand still
- One collection for both of you. What one adds or removes, the other gets too, also when they weren't there at the time. You both need this version
- Updates are also found when a phone has added a number to the file's name

## 2.11 (30 December 2026), Windows, Mac and Android

- Mac: updates itself. When there's a new version, press Update on the home screen or in the menu bar
- Windows and Android: say when there's a new version, with a button to download it

## 2.10 (30 December 2026), Windows, Mac and Android

- Tidier home screen: Movies, Series and History, with the last thing you didn't finish on top. Each movie or show appears once, with one line saying how it stands
- Episodes of a show are together, even when they came from different links
- The x asks first, and says whether it's for both of you and whether the file goes too
- New reaction: a dancing cat. You both need this version to see it

## 2.9 (27 December 2026), Windows, Mac and Android

- Unfinished movies stay for 7 days, so you can carry on without downloading them again. The oldest go first if space runs low
- Data saver: loads about 5 minutes ahead, shares back very little, and makes downloads for later wait. On by itself when a phone is on mobile data
- Android: finished movies are kept as normal files in Movies > `cashed_movies`, or in a folder you choose in Settings
- Settings shows if the two of you are connected directly or through a relay
- Messages now show on top of Settings and full screen
- The code is split into smaller files, and there are tests for two people watching together, for storage and for the phone's page

## 2.8 (27 December 2026), Windows, Mac and Android

- See-through player: the movie stays visible behind the progress line, buttons, chat box and menus
- Phones: the time no longer overlaps the sound button

## 2.7 (27 December 2026), Windows, Mac and Android

- Screen fit button in the player: Fit, Fill, Stretch, 16:9 and 4:3, to get rid of black bars

## 2.6 (26 December 2026), Windows, Mac and Android

- Shared "Watch later" list: paste magnets you both see and pick from next time
- "History" of what you watched together, with a heart and a one-word note each
- Every movie reopens the way you left it: your volume, subtitles and audio track
- Tidier home screen with tabs: Continue, Watch later, History and Saved

## 2.5 (26 December 2026), Windows

- Movie Date has its own window, with its own icon on the taskbar. It remembers its size and place
- Magnet links open in the window that's already open
- "Open in browser instead" in the tray menu
- If Movie Date is opened in a second place, the first one steps back, even across different browsers

## 2.4 (26 December 2026), Windows and Mac

- Windows: one installer, MovieDate-Setup.exe, with shortcuts, simple updates and an uninstaller
- Mac: a real app in the menu bar, with everything the Windows version has. Node.js and ffmpeg are included
- Clicking a magnet link can open it in Movie Date

## 2.3 (26 December 2026), Windows

- Finished movies are kept as normal files in `cashed_movies`, next to Movie Date.exe
- "Saved movies" on the home screen, with Watch and Delete
- Setting to keep only downloads for later, and an "Open folder" button
- Saved movies open without downloading again

## 2.2 (26 December 2026), Windows

- Movie Date.exe runs from the tray, without the black window
- "Start with Windows" option, and it restarts itself after a crash
- Stops sharing 10 minutes after the page is closed
- Only one browser tab at a time

## 2.1 (26 December 2026), Windows, Android, Mac and Linux

- Every link also asks 12 public trackers, and keeps searching while few people are found
- Pieces about to play are asked from several people when someone stalls
- "Safe to start now" or how long to wait, based on the real speed
- One longer pause instead of many short ones when either side runs out

## 2.0 (25 December 2026), Windows, Android, Mac and Linux

- Permanent room: pair once
- Download for later, on both devices
- Subtitles from inside the movie file
- Continue watching, and a new design

## 1.3 (25 December 2026), Windows, Mac and Linux

- Send files and movies to each other in the chat
- Settings for cache, buffer, connections and conversion

## 1.0 to 1.2 (December 2026)

- Magnet links, sync, chat and reactions over the movie, episode picker, first Android app

## Two Seats 1.0 (24 December 2026)

- The first app: a movie catalogue with add-ons, and watching together
