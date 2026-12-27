// Movie Date helper: runs on your own computer, downloads the torrent and hands it to the player page.
// It only listens on 127.0.0.1, so nobody else on the network can reach it.
const crypto = require('crypto'),
  http = require('http'),
  fs = require('fs'),
  os = require('os'),
  path = require('path');
const { spawn, spawnSync } = require('child_process');
const WebTorrent = require('webtorrent'),
  Piece = require('torrent-piece');

const PORT = +process.env.PORT || 8798;
const HOME = process.env.MOVIEDATE_DIR || path.join(os.homedir(), '.movie-date', 'movies');
// Where finished movies are kept as normal files (Windows: cashed_movies, next to Movie Date.exe). Without it, movies stay in pieces.
const LIB = !process.env.MOVIEDATE_LIBRARY
  ? ''
  : [process.env.MOVIEDATE_LIBRARY, path.join(path.dirname(HOME), 'cashed_movies')].find(d => {
      try {
        fs.mkdirSync(path.join(d, '.unfinished'), { recursive: true });
        fs.writeFileSync(path.join(d, '.unfinished', '.check'), '');
        fs.unlinkSync(path.join(d, '.unfinished', '.check'));
        return true;
      } catch {
        return false;
      }
    }) || '';
const DIR = LIB ? path.join(LIB, '.unfinished') : HOME;
const PAGE = path.join(__dirname, 'index.html');
const bundled = path.join(__dirname, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
const FF = [
  process.env.MOVIEDATE_FFMPEG || bundled,
  'ffmpeg',
  '/opt/homebrew/bin/ffmpeg',
  '/usr/local/bin/ffmpeg',
].find(x => {
  try {
    return spawnSync(x, ['-version'], { windowsHide: true }).status === 0;
  } catch {
    return false;
  }
});

const VIDEO = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|wmv|mpg|mpeg)$/i,
  SUB = /\.(srt|vtt)$/i;
const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska' };

// Extra places to ask who is sharing a movie, added to every link. From github.com/ngosang/trackerslist (best list, October 2026).
const TRACKERS =
  process.env.MOVIEDATE_TRACKERS !== undefined
    ? process.env.MOVIEDATE_TRACKERS.split(',').filter(Boolean)
    : [
        'udp://tracker.opentrackr.org:1337',
        'udp://open.stealth.si:80',
        'udp://tracker.torrent.eu.org:451',
        'udp://open.demonii.com:1337',
        'udp://explodie.org:6969',
        'udp://tracker.dler.org:6969',
        'udp://tracker2.dler.org:80',
        'udp://tracker-udp.gbitt.info:80',
        'udp://tracker.bittor.pw:1337',
        'http://tracker.qu.ax:6969',
        'http://tracker.renfei.net:8080',
        'http://tracker.dler.com:6969',
      ].map(x => x + '/announce');

// The engine must never ask again for a block that has already arrived from someone else (see rush).
Piece.prototype.reserve = function () {
  if (!this.init()) return -1;
  while (this._cancellations.length) {
    const i = this._cancellations.pop();
    if (!this._buffer[i]) return i;
  }
  while (this._reservations < this._chunks) {
    const i = this._reservations++;
    if (!this._buffer[i]) return i;
  }
  return -1;
};
