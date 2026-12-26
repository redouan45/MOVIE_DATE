// Movie Date helper: runs on your own computer, downloads the torrent and hands it to the player page.
// It only listens on 127.0.0.1, so nobody else on the network can reach it.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');
const WebTorrent = require('webtorrent'), Piece = require('torrent-piece');

const PORT = +process.env.PORT || 8798;
const DIR = process.env.MOVIEDATE_DIR || path.join(os.tmpdir(), 'movie-date');
const PAGE = path.join(__dirname, 'index.html');
const bundled = path.join(__dirname, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
const FF = [process.env.MOVIEDATE_FFMPEG || bundled, 'ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find(x => { try { return spawnSync(x, ['-version'], { windowsHide: true }).status === 0 } catch { return false } });

const VIDEO = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|wmv|mpg|mpeg)$/i, SUB = /\.(srt|vtt)$/i;
const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska' };

// ---------- settings, kept on this device
const PHONE = process.platform === 'android', MB = 1e6;
const DEFAULTS = { cache: 0, keep: 0, buffer: 45, cushion: 6, conns: 55, down: 0, up: 250, size: PHONE ? 720 : 1080, speed: PHONE ? 'ultrafast' : 'veryfast', always: 0 };
const ALLOWED = { cache: [0, 500, 1000, 2000, 4000, 8000], keep: [0, 1], buffer: [15, 30, 45, 60, 90, 120], cushion: [3, 6, 10, 20, 30], conns: [20, 35, 55, 100, 150, 200], down: [0, 500, 1000, 2000, 5000, 10000], up: [0, 20, 50, 250, 1000, 5000], size: [480, 720, 1080, 2160], speed: ['ultrafast', 'superfast', 'veryfast', 'fast'], always: [0, 1] };
const CONF = process.env.MOVIEDATE_CONF || path.join(os.homedir(), '.movie-date.json');
const clean = x => { const o = { ...DEFAULTS }; for (const k in ALLOWED) if (x && ALLOWED[k].includes(x[k])) o[k] = x[k]; return o };
let set = clean((() => { try { return JSON.parse(fs.readFileSync(CONF, 'utf8')) } catch { return null } })());

const wipe = except => { try { for (const n of fs.readdirSync(DIR)) if (n !== except) fs.rmSync(path.join(DIR, n), { recursive: true, force: true }) } catch {} };
if (!set.keep) wipe();
const client = new WebTorrent({ maxConns: set.conns });
client.on('error', e => console.log('Torrent problem:', e.message));
const applyNet = () => { client.maxConns = set.conns; client.throttleDownload(set.down ? set.down * 1e3 : -1); client.throttleUpload(set.up ? set.up * 1e3 : -1) };
applyNet();

// ---------- storage: one file per piece, so parts of the movie can be dropped again
class Store {
  constructor(size, o) { this.chunkLength = size; this.dir = path.join(DIR, o.torrent.infoHash); fs.mkdirSync(this.dir, { recursive: true }) }
  at(i) { return path.join(this.dir, String(i)) }
  put(i, buf, cb = () => {}) { fs.writeFile(this.at(i), buf, cb) }
  get(i, o, cb) {
    if (typeof o === 'function') { cb = o; o = null }
    if (!o || o.offset === undefined) return fs.readFile(this.at(i), cb);
    fs.open(this.at(i), 'r', (e, fd) => { if (e) return cb(e); const b = Buffer.allocUnsafe(o.length); fs.read(fd, b, 0, o.length, o.offset, (e, n) => fs.close(fd, () => e || n !== o.length ? cb(e || Error('Short piece')) : cb(null, b))) });
  }
  del(i) { fs.unlink(this.at(i), () => {}) }
  close(cb = () => {}) { process.nextTick(cb, null) }
  destroy(cb = () => {}) { fs.rm(this.dir, { recursive: true, force: true }, cb) }
}

let cur = null, tick = 0, trouble = ''; // cur: the one torrent we hold
const limit = () => set.cache * MB;
const pieces = share => Math.max(3, Math.floor(limit() * share / cur.t.pieceLength));
function add(magnet) {
  const hash = magnet.match(/xt=urn:btih:([a-z0-9]+)/i)[1].toLowerCase();
  if (cur && cur.hash === hash) return cur.meta;
  const old = cur, me = cur = { hash, have: new Map(), pins: new Set(), readers: new Set(), linger: null };
  trouble = '';
  me.meta = new Promise((ok, no) => {
    const start = () => {
      if (cur !== me) return no(Error('Replaced by another movie'));
      wipe(hash);
      const saved = path.join(DIR, hash, 'info.torrent'); let from = magnet;
      try { from = fs.readFileSync(saved) } catch {}
      const t = me.t = client.add(from, { path: DIR, store: Store, storeCacheSlots: 0 });
      const mark = t._markVerified;
      t._markVerified = i => { mark.call(t, i); me.have.set(i, ++tick); for (const r of me.readers) r.wake(); if (cur === me) trim() };
      // Others stop sending to anyone who seems to have everything. Once parts can be deleted, only announce up to half.
      t.on('wire', w => { const have = w.have.bind(w); w.told = me.have.size; w.have = i => { if (limit() && w.told > t.pieces.length / 2) return; w.told++; have(i) } });
      const check = t._checkDone;
      t._checkDone = () => { check.call(t); return !t.destroyed && (t.done = t._hasAllPieces()) }; // finished means all of it, not just the part in view
      const timer = setTimeout(() => { if (cur === me) cur = null; t.destroy(); no(Error('Nobody is sharing this torrent right now, or your network blocks torrents.')) }, 90e3);
      t.on('ready', () => {
        clearTimeout(timer);
        t.deselect(0, t.pieces.length - 1, false); // only fetch the file we watch
        fs.writeFile(saved, t.torrentFile, () => {});
        ok({ hash, files: t.files.map((f, i) => ({ i, name: f.name, path: String(f.path).replace(/\\/g, '/'), size: f.length, video: VIDEO.test(f.name), sub: SUB.test(f.name) && f.length < 2e6 })).filter(f => f.video || f.sub) });
      });
      t.on('error', e => {
        clearTimeout(timer); console.log('Torrent problem:', e.message);
        trouble = e.code === 'ENOSPC' ? 'This device is out of space. Choose a smaller cache in Settings, then load the link again.' : 'The download stopped. Load the link again.';
        if (cur === me) cur = null; no(e);
      });
    };
    if (old && old.t && !old.t.destroyed) old.t.destroy({ destroyStore: true }, start); else start();
  });
  return me.meta;
}

// Forget a piece, so the engine will fetch it again if it's needed.
function drop(i) {
  const t = cur.t, n = t.pieces.length;
  t.bitfield.set(i, false); t.pieces[i] = new Piece(i === n - 1 ? t.lastPieceLength : t.pieceLength); t._reservations[i] = [];
  for (const f of t.files) if (i >= f._startPiece && i <= f._endPiece) f.done = false;
  cur.have.delete(i); t.store.store.del(i);
}
// With a cache limit, keep what's just been watched, what's coming up, and the file's index. The rest goes, oldest first.
function trim(all) {
  const t = cur && cur.t; if (!t || !t.ready || (!all && !limit())) return;
  const spots = [...cur.readers].filter(r => r.video).map(r => r.p); if (!spots.length && cur.linger) spots.push(cur.linger.p);
  if (!spots.length && !all) return;
  const goal = all ? 0 : limit(); let used = cur.have.size * t.pieceLength; if (used <= goal) return;
  const back = limit() ? pieces(.15) : 4, on = limit() ? pieces(.7) : 8;
  const old = [...cur.have].filter(([i]) => !cur.pins.has(i) && !spots.some(p => i >= p - back && i <= p + on)).sort((a, b) => a[1] - b[1]);
  for (const [i] of old) { if (used <= goal * .97) break; drop(i); used -= t.pieceLength }
  if (old.length) { t.done = false; for (const w of [...t.wires]) if (w.told > t.pieces.length * .9) w.destroy() } // they think we're complete: reconnect
}

const fileAt = i => cur && cur.t && cur.t.ready && cur.t.files[+i];
// How far ahead to download for a reader: to the end of the file, or as far as the cache allows.
function aim(r) {
  const t = r.t; if (t.destroyed || r.done) return;
  const to = limit() && r.video ? Math.min(r.last, r.p + pieces(.7) - 1) : r.last;
  if (r.sel && r.sel[1] === to && r.sel[0] <= r.p) return;
  if (r.sel && to > r.sel[1] && to !== r.last && to - r.sel[1] < pieces(.7) / 8 && r.sel[0] <= r.p) return;
  if (r.sel) t.deselect(...r.sel, r.prio);
  r.sel = [r.p, to]; t.select(r.p, to, r.prio);
}
const release = r => { if (r && r.sel) { if (!r.t.destroyed) r.t.deselect(...r.sel, r.prio); r.sel = null } };
function background() { // the whole movie downloads in the background unless the cache is limited
  const f = cur && fileAt(cur.sel); if (!f) return;
  if (cur.bg) { f.deselect(); cur.bg = false }
  if (!limit()) { f.select(); cur.bg = true }
}
// ---------- files sent between the two of you, and local copies of your own files for watching together
const SHARED = DIR + '-shared', PART = '.moviedate-part', files = new Map(); // id -> {name, path, size, at, done, own, hidden}
const scrub = () => { try { fs.rmSync(SHARED, { recursive: true, force: true }) } catch {} };
scrub();
// Not mkdir's own recursive mode: that can loop forever where the system refuses with an odd error.
function folder(d) { if (fs.existsSync(d)) return; const up = path.dirname(d); if (up !== d && !fs.existsSync(up)) folder(up); fs.mkdirSync(d) }
function inbox() { // the Downloads folder if we may write there, otherwise our own folder (the phone app then copies it to Downloads)
  for (const [dir, hidden] of [[process.env.MOVIEDATE_DOWNLOADS || path.join(os.homedir(), 'Downloads'), false], [process.env.MOVIEDATE_FILES || SHARED, true]]) {
    const d = path.join(dir, 'Movie Date'), t = path.join(d, '.check' + PART);
    try { folder(d); fs.writeFileSync(t, ''); fs.unlinkSync(t); return { dir: d, hidden } } catch {}
  }
  throw Error('This device won’t let Movie Date save files.');
}
for (const d of [process.env.MOVIEDATE_FILES, process.env.MOVIEDATE_DOWNLOADS || path.join(os.homedir(), 'Downloads')]) try { // leftovers from last time
  const at = path.join(d, 'Movie Date'); for (const n of fs.readdirSync(at)) if (n.endsWith(PART)) fs.unlinkSync(path.join(at, n)); else if (n.endsWith('.saved')) { fs.rmSync(path.join(at, n.slice(0, -6)), { force: true }); fs.unlinkSync(path.join(at, n)) }
} catch {}
function safeName(x) { // a name from someone else must never point outside the folder
  let n = path.basename(String(x).replace(/\\/g, '/')).replace(/[\x00-\x1f\x7f<>:"/\\|?*\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '_').replace(/^[. ]+|[. ]+$/g, '');
  if (!n || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = '_' + n;
  const e = path.extname(n).slice(0, 20); return n.slice(0, n.length - path.extname(n).length).slice(0, 120) + e;
}
function free(dir) { try { const d = fs.statfsSync(dir); return d.bavail * d.bsize } catch { return Infinity } }
function openFile(id, { name, size, own }) {
  if (!Number.isSafeInteger(size) || size < 0) throw Error('Bad file.');
  const had = files.get(id); if (had) return had;
  const box = own ? (fs.mkdirSync(SHARED, { recursive: true }), { dir: SHARED }) : inbox();
  if (free(box.dir) < size + 100e6) throw Error('There isn’t enough free space on this device.');
  let n = safeName(name), k = 1; const e = path.extname(n), stem = n.slice(0, n.length - e.length), taken = x => fs.existsSync(path.join(box.dir, x)) || fs.existsSync(path.join(box.dir, x + PART));
  while (taken(n)) n = `${stem} (${++k})${e}`;
  const f = { name: n, path: path.join(box.dir, n), size, at: 0, done: false, own: !!own, hidden: !!box.hidden && !own };
  fs.writeFileSync(f.path + PART, ''); files.set(id, f); if (!size) finish(f);
  return f;
}
function finish(f) { fs.renameSync(f.path + PART, f.path); f.done = true }
async function store(req, id, at) { // adds one chunk; a chunk that doesn't start where we are is ignored, so resuming is safe
  const f = files.get(id); if (!f) throw Error('Unknown file.');
  const parts = []; let n = 0; for await (const c of req) { n += c.length; if (n > 9e6) throw Error('Chunk too large.'); parts.push(c) }
  if (!f.done && !f.busy && at === f.at && at + n <= f.size) {
    f.busy = true;
    try { await fs.promises.appendFile(f.path + PART, Buffer.concat(parts)); f.at += n; if (f.at === f.size) finish(f) }
    catch (e) { try { fs.truncateSync(f.path + PART, f.at) } catch {} throw e.code === 'ENOSPC' ? Error('This device is out of space.') : e } finally { f.busy = false }
  }
  return f;
}
function forget(id) { const f = files.get(id); if (!f) return; if (!f.done) { files.delete(id); fs.rm(f.path + PART, { force: true }, () => {}) } }
function reveal(f) {
  const [c, a] = process.platform === 'win32' ? ['explorer.exe', ['/select,', f.path]] : process.platform === 'darwin' ? ['open', ['-R', f.path]] : ['xdg-open', [path.dirname(f.path)]];
  spawn(c, a, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
const card = f => f && { name: f.name, path: f.path, size: f.size, at: f.at, done: f.done, hidden: f.hidden, folder: path.dirname(f.path) };
const localFile = i => { const f = typeof i === 'string' && i[0] === 'f' ? files.get(i.slice(1)) : null; return f && f.done ? f : null };
const PICS = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

let rid = 0;
async function feed(f, a, b, res, video) {
  const me = cur, t = me.t, size = t.pieceLength;
  let wake = () => {}, off = (a + f.offset) % size, left = b - a + 1;
  const r = { t, video, p: Math.floor((a + f.offset) / size), last: Math.floor((b + f.offset) / size), prio: 1 + (++rid % 1000) / 1e4, sel: null, done: false, wake: () => wake() };
  me.readers.add(r); res.on('close', () => { r.done = true; wake() }); res.on('drain', () => wake());
  if (video) { release(me.linger); me.linger = null }
  const wait = () => new Promise(ok => { wake = ok });
  try {
    while (left > 0 && !r.done && !t.destroyed) {
      aim(r);
      if (!t.bitfield.get(r.p)) { t.critical(r.p, Math.min(r.last, r.p + 2)); await Promise.race([wait(), new Promise(ok => setTimeout(ok, 2000))]); continue }
      const piece = await new Promise(ok => t.store.get(r.p, (e, x) => ok(e ? null : x)));
      if (r.done || t.destroyed) break;
      if (!piece) { if (t.bitfield.get(r.p)) drop(r.p); continue } // its file is gone: fetch it again
      me.have.set(r.p, ++tick); if (me.pinning && me.pins.size * size < 60 * MB) me.pins.add(r.p);
      const part = piece.subarray(off, Math.min(piece.length, off + left)); off = 0; left -= part.length; r.p++;
      if (!res.write(part)) while (!r.done && res.writableNeedDrain) await wait();
    }
    if (left <= 0) res.end(); else if (t.destroyed) res.destroy();
  } finally {
    r.done = true; me.readers.delete(r);
    // Browsers close and reopen the connection while buffering, so keep downloading ahead in between.
    if (video && limit() && cur === me && ![...me.readers].some(x => x.video)) { release(me.linger); me.linger = r } else release(r);
  }
}
function raw(req, res, i) {
  const own = localFile(i), f = own || fileAt(i); if (!f) return end(res, 404);
  if (own) f.length = f.size;
  const video = VIDEO.test(f.name);
  if (!own && video && cur.sel !== i) {
    const was = fileAt(cur.sel); if (was && cur.bg) was.deselect();
    cur.bg = false; release(cur.linger); cur.linger = null; cur.pins.clear(); cur.sel = i; background();
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let a = 0, b = f.length - 1;
  if (m && (m[1] || m[2])) { if (m[1]) { a = +m[1]; if (m[2]) b = Math.min(b, +m[2]) } else a = Math.max(0, f.length - m[2]) }
  if (a > b) { res.writeHead(416, { 'Content-Range': `bytes */${f.length}` }); return res.end() }
  res.writeHead(m ? 206 : 200, { 'Content-Type': TYPES[f.name.split('.').pop().toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1, ...(m && { 'Content-Range': `bytes ${a}-${b}/${f.length}` }) });
  if (req.method === 'HEAD') return res.end();
  if (own) { const s = fs.createReadStream(f.path, { start: a, end: b }); s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); return s.pipe(res) }
  feed(f, a, b, res, video).catch(e => { console.log('Reading:', e.message); res.destroy() });
}
function change(x) {
  const was = set; set = clean({ ...set, ...x });
  try { fs.writeFileSync(CONF, JSON.stringify(set)) } catch (e) { console.log('Couldn’t save settings:', e.message) }
  applyNet();
  if (cur && cur.t && cur.t.ready && was.cache !== set.cache) {
    background(); if (!limit()) { release(cur.linger); cur.linger = null }
    for (const r of cur.readers) if (r.video) { release(r); aim(r) }
    trim();
  }
}
const used = () => cur && cur.t && cur.t.pieceLength ? cur.have.size * cur.t.pieceLength : 0;
const report = () => { let free = null; try { const d = fs.statfsSync(fs.existsSync(DIR) ? DIR : path.dirname(DIR)); free = d.bavail * d.bsize } catch {} return { ...set, defaults: DEFAULTS, used: used(), free, ffmpeg: !!FF, phone: PHONE } };

const src = i => `http://127.0.0.1:${PORT}/raw/${localFile(i) ? i : +i}`;
function probe(i) {
  return new Promise((ok, no) => {
    const me = localFile(i) ? {} : cur; me.pinning = true; // the parts read here (the file's index) are needed again on every skip
    const p = spawn(FF, ['-hide_banner', '-i', src(i)], { windowsHide: true }); let x = '';
    const timer = setTimeout(() => p.kill(), 120e3);
    p.stderr.on('data', d => x += d); p.on('error', no);
    p.on('close', () => {
      clearTimeout(timer); me.pinning = false;
      const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(x), v = /Stream #0:\d+.*?: Video: (\w+)(.*)/.exec(x);
      if (!d || !v) return no(Error('Couldn’t read this video.'));
      const audio = [...x.matchAll(/Stream #0:\d+(?:\[\w+\])?(?:\((\w+)\))?: Audio: (\w+)/g)].map((m, n) => ({ n, lang: m[1] || '', codec: m[2] }));
      ok({ dur: d[1] * 3600 + d[2] * 60 + +d[3], box: (/Input #0, ([\w,]+), from/.exec(x) || [])[1] || '', video: v[1], ten: /p10|p12/.test(v[2]), audio });
    });
  });
}
// Repackages the movie for the browser from any point, keeping its original timestamps.
function mse(req, res, i, q) {
  if (!FF || !(localFile(i) || fileAt(i))) return end(res, 404);
  const ss = Math.max(0, +q.get('ss') || 0), a = Math.floor(+q.get('a') || 0), tag = q.get('tag') === 'hvc1' ? ['-tag:v', 'hvc1'] : [];
  const vid = q.get('x') === '1' ? ['-c:v', 'libx264', '-preset', set.speed, '-crf', '22', '-pix_fmt', 'yuv420p', '-vf', `scale=-2:'min(${set.size},trunc(ih/2)*2)'`, '-g', '96'] : ['-c:v', 'copy', ...tag];
  const p = spawn(FF, ['-hide_banner', '-loglevel', 'error', '-ss', String(ss), '-copyts', '-i', src(i), '-map', '0:v:0', '-map', `0:a:${a}?`, ...vid, '-c:a', 'aac', '-ac', '2', '-b:a', '192k', '-sn', '-dn', '-map_chapters', '-1',
    '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof+frag_discont+negative_cts_offsets', '-frag_duration', '1000000', '-avoid_negative_ts', 'disabled', 'pipe:1'], { windowsHide: true });
  let err = ''; p.stderr.on('data', d => { err = (err + d).slice(-500) });
  p.on('error', () => res.destroy()); p.on('close', c => { if (c) console.log('Converter:', err.trim()) });
  res.writeHead(200, { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' });
  p.stdout.pipe(res); res.on('close', () => p.kill('SIGKILL'));
}

const end = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o || {})) };
const server = http.createServer(async (req, res) => {
  // Refuse other websites: wrong Host means DNS rebinding, missing header means a cross-site request.
  if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host)) return end(res, 403);
  if (req.headers['sec-fetch-site'] === 'cross-site' && req.url !== '/') return end(res, 403);
  const u = new URL(req.url, 'http://x'), [, a, b] = u.pathname.split('/');
  try {
    if (a === '') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return fs.createReadStream(PAGE).pipe(res) }
    if (a === 'hello') return end(res, 200, { helper: 'movie-date', ffmpeg: !!FF });
    if (a === 'stat') { const t = cur && cur.t; return end(res, 200, t ? { peers: t.numPeers, down: t.downloadSpeed, got: fileAt(cur.sel) ? fileAt(cur.sel).progress : 0, used: used(), limit: limit() } : { trouble }) }
    if (a === 'raw') return raw(req, res, b);
    if (a === 'mse') return mse(req, res, b, u.searchParams);
    if (a === 'probe') return FF && (localFile(b) || fileAt(b)) ? end(res, 200, await probe(b)) : end(res, 200, null);
    if (a === 'settings' && req.method === 'GET') return end(res, 200, report());
    if ((a === 'settings' || a === 'clear') && req.method === 'POST' && req.headers['x-movie-date']) {
      let s = ''; for await (const c of req) { s += c; if (s.length > 2e3) return end(res, 413) }
      if (a === 'clear') { if (cur && cur.t && cur.t.ready) trim(true); wipe(cur ? cur.hash : '') } else change(JSON.parse(s));
      return end(res, 200, report());
    }
    if (a === 'got' && files.get(b) && files.get(b).done) { // pictures shown in the chat, and nothing else
      const f = files.get(b), type = PICS[f.name.split('.').pop().toLowerCase()]; if (!type) return end(res, 404);
      res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' }); return fs.createReadStream(f.path).on('error', () => res.destroy()).pipe(res);
    }
    if (['take', 'put', 'drop', 'reveal'].includes(a) && req.method === 'POST' && req.headers['x-movie-date'] && /^[a-z0-9]{12}$/.test(b)) {
      if (a === 'put') return end(res, 200, card(await store(req, b, +u.searchParams.get('at'))));
      if (a === 'drop') { forget(b); return end(res, 200) }
      if (a === 'reveal') { const f = files.get(b); if (f && f.done && !f.own) reveal(f); return end(res, 200) }
      let s = ''; for await (const c of req) { s += c; if (s.length > 4e3) return end(res, 413) }
      return end(res, 200, card(openFile(b, JSON.parse(s))));
    }
    if (a === 'add' && req.method === 'POST' && req.headers['x-movie-date']) {
      let s = ''; for await (const c of req) { s += c; if (s.length > 2e4) return end(res, 413) }
      if (!/^magnet:\?.*xt=urn:btih:([a-f0-9]{40}|[a-z2-7]{32})(&|$)/i.test(s)) return end(res, 400, { error: 'That isn’t a magnet link. It should start with magnet:?xt=' });
      return end(res, 200, await add(s));
    }
    end(res, 404);
  } catch (e) { end(res, 500, { error: e.message }) }
});
server.on('error', e => { console.log(e.code === 'EADDRINUSE' ? 'Movie Date by Redouan is already running. Opening it.' : e.message); if (e.code === 'EADDRINUSE') open(); setTimeout(() => process.exit(), 1500) });
function open() {
  if (process.env.NO_OPEN) return;
  const url = `http://localhost:${PORT}/`;
  const [c, a] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(c, a, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Movie Date by Redouan is running at http://localhost:${PORT}/\n  Keep this window open while you watch. Close it to stop.\n  The movie is kept in a temporary folder. See Settings in the player for cache and speed.\n`);
  if (!FF) console.log('  ffmpeg was not found, so some MKV files may have no sound or not play.\n');
  open();
});
const bye = () => { if (!set.keep) wipe(); scrub(); for (const id of files.keys()) { const f = files.get(id); if (!f.done) try { fs.unlinkSync(f.path + PART) } catch {} } process.exit() };
const quit = () => { client.destroy(bye); setTimeout(bye, 2000) };
process.on('SIGINT', quit); process.on('SIGTERM', quit); process.on('SIGHUP', quit);
process.on('uncaughtException', e => console.log('Problem:', e.message));
