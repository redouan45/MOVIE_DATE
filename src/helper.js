// Movie Date helper: runs on your own computer, downloads the torrent and hands it to the player page.
// It only listens on 127.0.0.1, so nobody else on the network can reach it.
const crypto = require('crypto'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');
const WebTorrent = require('webtorrent'), Piece = require('torrent-piece');

const PORT = +process.env.PORT || 8798;
const HOME = process.env.MOVIEDATE_DIR || path.join(os.homedir(), '.movie-date', 'movies');
// Where finished movies are kept as normal files (Windows: cashed_movies, next to Movie Date.exe). Without it, movies stay in pieces.
const LIB = !process.env.MOVIEDATE_LIBRARY ? '' : [process.env.MOVIEDATE_LIBRARY, path.join(path.dirname(HOME), 'cashed_movies')].find(d => { try { fs.mkdirSync(path.join(d, '.unfinished'), { recursive: true }); fs.writeFileSync(path.join(d, '.unfinished', '.check'), ''); fs.unlinkSync(path.join(d, '.unfinished', '.check')); return true } catch { return false } }) || '';
const DIR = LIB ? path.join(LIB, '.unfinished') : HOME;
const PAGE = path.join(__dirname, 'index.html');
const bundled = path.join(__dirname, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
const FF = [process.env.MOVIEDATE_FFMPEG || bundled, 'ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find(x => { try { return spawnSync(x, ['-version'], { windowsHide: true }).status === 0 } catch { return false } });

const VIDEO = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|wmv|mpg|mpeg)$/i, SUB = /\.(srt|vtt)$/i;
const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska' };

// Extra places to ask who is sharing a movie, added to every link. From github.com/ngosang/trackerslist (best list, October 2026).
const TRACKERS = process.env.MOVIEDATE_TRACKERS !== undefined ? process.env.MOVIEDATE_TRACKERS.split(',').filter(Boolean) : ['udp://tracker.opentrackr.org:1337', 'udp://open.stealth.si:80', 'udp://tracker.torrent.eu.org:451', 'udp://open.demonii.com:1337', 'udp://explodie.org:6969', 'udp://tracker.dler.org:6969', 'udp://tracker2.dler.org:80', 'udp://tracker-udp.gbitt.info:80', 'udp://tracker.bittor.pw:1337', 'http://tracker.qu.ax:6969', 'http://tracker.renfei.net:8080', 'http://tracker.dler.com:6969'].map(x => x + '/announce');

// The engine must never ask again for a block that has already arrived from someone else (see rush).
Piece.prototype.reserve = function () {
  if (!this.init()) return -1;
  while (this._cancellations.length) { const i = this._cancellations.pop(); if (!this._buffer[i]) return i }
  while (this._reservations < this._chunks) { const i = this._reservations++; if (!this._buffer[i]) return i }
  return -1;
};

// ---------- settings, kept on this device
const PHONE = process.platform === 'android', MB = 1e6;
const DEFAULTS = { cache: 0, keep: 0, buffer: 45, cushion: 6, conns: 55, down: 0, up: 250, save: 1, size: PHONE ? 720 : 1080, speed: PHONE ? 'ultrafast' : 'veryfast', always: 0 };
const ALLOWED = { save: [0, 1], cache: [0, 500, 1000, 2000, 4000, 8000], keep: [0, 1], buffer: [15, 30, 45, 60, 90, 120], cushion: [3, 6, 10, 20, 30], conns: [20, 35, 55, 100, 150, 200], down: [0, 500, 1000, 2000, 5000, 10000], up: [0, 20, 50, 250, 1000, 5000], size: [480, 720, 1080, 2160], speed: ['ultrafast', 'superfast', 'veryfast', 'fast'], always: [0, 1] };
const CONF = process.env.MOVIEDATE_CONF || path.join(os.homedir(), '.movie-date.json');
const clean = x => { const o = { ...DEFAULTS }; for (const k in ALLOWED) if (x && ALLOWED[k].includes(x[k])) o[k] = x[k]; return o };
let set = clean((() => { try { return JSON.parse(fs.readFileSync(CONF, 'utf8')) } catch { return null } })());

// What this device remembers: the two of you, what you watched and where you stopped, and what's downloaded for later.
const MEM = CONF.replace(/\.json$/, '') + '-memory.json';
let mem = { us: null, recent: [], marks: {}, plan: [], watch: [], history: [], prefs: {}, dl: {}, last: '', lib: {} };
try { mem = { ...mem, ...JSON.parse(fs.readFileSync(MEM, 'utf8')) } } catch {}
const remember = () => { try { fs.mkdirSync(path.dirname(MEM), { recursive: true }); fs.writeFileSync(MEM + '.new', JSON.stringify(mem)); fs.renameSync(MEM + '.new', MEM) } catch (e) { console.log('Couldn’t save:', e.message) } };

// Clears stored movies, except the ones downloaded for later (and the last one, if that's the setting).
const wipe = (...keep) => { const ok = new Set([...keep, ...Object.keys(mem.dl), ...(LIB ? Object.keys(mem.lib).map(k => k.slice(0, 40)) : []), ...(set.keep ? [mem.last] : [])]); try { for (const n of fs.readdirSync(DIR)) if (!ok.has(n)) fs.rmSync(path.join(DIR, n), { recursive: true, force: true }) } catch {} };
if (LIB && HOME !== DIR) for (const h of [...Object.keys(mem.dl), ...(set.keep && mem.last ? [mem.last] : [])]) { // bring over what was downloaded before this folder existed
  const a = path.join(HOME, h), b = path.join(DIR, h); if (!fs.existsSync(a) || fs.existsSync(b)) continue;
  try { fs.renameSync(a, b) } catch { try { fs.cpSync(a, b + '-new', { recursive: true }); fs.renameSync(b + '-new', b); fs.rmSync(a, { recursive: true, force: true }) } catch (e) { console.log('Couldn’t move a download:', e.message) } }
}
checkSaved(); wipe();
const client = new WebTorrent({ maxConns: set.conns });
client.on('error', e => console.log('Torrent problem:', e.message));
const applyNet = () => { client.maxConns = set.conns; client.throttleDownload(set.down ? set.down * 1e3 : -1); client.throttleUpload(set.up ? set.up * 1e3 : -1) };
applyNet();

// ---------- finished movies, kept as normal files
// mem.lib: "torrent id-number" -> where the file is. Until it's done its name ends in .part and the pieces not copied yet are still separate.
function saved(h, i) { return LIB ? mem.lib[`${h}-${i}`] : undefined }
function savedAt(e, done = e.done) { return path.join(LIB, ...e.path.split('/')) + (done ? '' : '.part') }
function savedOf(h) { return LIB ? Object.keys(mem.lib).filter(k => k.startsWith(h + '-')).map(k => +k.slice(41)) : [] }
function checkSaved() { // a file you deleted or moved yourself is forgotten, not downloaded again
  if (!LIB) return; let n = 0;
  for (const [k, e] of Object.entries(mem.lib)) if (e.done && !fs.existsSync(savedAt(e))) { const h = k.slice(0, 40), d = mem.dl[h]; delete mem.lib[k]; if (d && !(d.files = d.files.filter(i => i !== +k.slice(41))).length) delete mem.dl[h]; n++ }
  if (n) remember();
}
function tidyUp(file) { for (let d = path.dirname(file); d.length > LIB.length && d.startsWith(LIB); d = path.dirname(d)) try { fs.rmdirSync(d) } catch { return } }
function unsave(h, i) {
  const e = saved(h, i); if (!e) return;
  for (const done of [true, false]) try { fs.unlinkSync(savedAt(e, done)) } catch (x) { if (x.code !== 'ENOENT') throw Error('That movie is open in another program. Close it there first.') }
  delete mem.lib[`${h}-${i}`]; tidyUp(savedAt(e, true)); remember();
}
const jobs = []; let saving = false, later = 0;
// Notes everything needed, so the copy can finish even if the torrent is closed meanwhile.
function queueSave(me, i) {
  const t = me.t, f = t.files[i], k = `${me.hash}-${i}`; if (!LIB || !f || !VIDEO.test(f.name) || f.progress < 1 || (mem.lib[k] && mem.lib[k].done) || jobs.some(j => j.k === k)) return;
  if (!mem.lib[k]) {
    const parts = String(f.path).split(/[\\/]/).filter(Boolean).map(safeName), used = new Set(Object.values(mem.lib).map(e => e.path.toLowerCase())), last = parts.pop(), ext = path.extname(last), stem = last.slice(0, last.length - ext.length);
    let p, n = 1; do p = [...parts, stem + (n > 1 ? ` (${n})` : '') + ext].join('/'); while (n++ && (used.has(p.toLowerCase()) || fs.existsSync(path.join(LIB, ...p.split('/')))));
    mem.lib[k] = { path: p, size: f.length, done: false, uri: me.uri, i, title: t.name, name: f.name, many: t.files.filter(f => VIDEO.test(f.name)).length > 1, at: Date.now() }; remember();
  }
  jobs.push({ k, me, start: f.offset, size: f.length, piece: t.pieceLength, total: t.length, store: t.store.store });
}
async function saveFile({ k, start, size, piece, total, store }) {
  const e = mem.lib[k], part = savedAt(e, false), out = savedAt(e, true); if (!e || e.done) return; folder(path.dirname(out));
  if (!(fs.existsSync(out) && fs.statSync(out).size === size)) {
    let pos = 0; try { pos = Math.min(size, fs.statSync(part).size) } catch { fs.writeFileSync(part, '') }
    const fh = await fs.promises.open(part, 'r+'); let spare = [], since = 0;
    const flush = async () => { await fh.datasync(); for (const p of spare) store.del(p); spare = []; since = 0 }; // only delete a piece once its copy is safely on the disk
    try {
      while (pos < size) {
        if (mem.lib[k] !== e) return;
        const p = Math.floor((start + pos) / piece), a = start + pos - p * piece, len = Math.min(piece, total - p * piece), n = Math.min(len - a, size - pos);
        const buf = await new Promise((ok, no) => store.get(p, { offset: a, length: n }, (e, b) => e ? no(e) : ok(b)));
        await fh.write(buf, 0, n, pos); pos += n; since += n; if (p * piece >= start && p * piece + len <= start + size) spare.push(p); if (since > 64e6) await flush();
      }
      await flush();
    } finally { await fh.close() }
    if (mem.lib[k] !== e) return fs.rmSync(part, { force: true });
    for (let n = 0; ; n++) try { fs.renameSync(part, out); break } catch (x) { if (n > 20) throw x; await new Promise(ok => setTimeout(ok, 500)) } // antivirus may be looking at it
  }
  e.done = true; e.mtime = fs.statSync(out).mtimeMs; remember(); console.log('Saved', e.path);
}
async function keepSaved() {
  if (!LIB || saving || Date.now() < later) return; saving = true;
  try {
    for (const me of [...tors.values()]) if (me.t && me.t.ready && !me.t.destroyed) {
      for (const i of savedOf(me.hash)) { const e = saved(me.hash, i); if (e && e.done && fs.existsSync(LIB) && !fs.existsSync(savedAt(e))) { delete mem.lib[`${me.hash}-${i}`]; me.skip = i; remember(); await plan(me.uri, i, false) } }
      for (const i of new Set([...me.plan, ...savedOf(me.hash), ...(me === cur && set.save && me.skip !== me.sel ? [me.sel] : [])])) if (i !== undefined) queueSave(me, i);
    }
    while (jobs.length) {
      const j = jobs[0]; await saveFile(j); jobs.shift();
      if (j.me !== cur && !j.me.plan.size && tors.get(j.me.hash) === j.me && !jobs.some(x => x.me === j.me)) shut(j.me);
    }
  } catch (e) { console.log('Couldn’t save the movie file:', e.message); jobs.length = 0; later = Date.now() + 60e3; if (e.code === 'ENOSPC') trouble = 'This device is out of space, so a movie couldn’t be saved.' } finally { saving = false }
}
setInterval(keepSaved, 3000);
// Opening a torrent normally re-reads everything. Files we finished and nobody changed since are trusted instead.
async function verify(t, hash) {
  const good = savedOf(hash).filter(i => { const e = saved(hash, i); try { const x = fs.statSync(savedAt(e)); return e.done && x.size === e.size && Math.abs(x.mtimeMs - e.mtime) < 2 } catch { return false } }).map(i => t.files[i]);
  let next = 0; const size = t.pieceLength, n = t.pieces.length;
  await Promise.all([1, 2, 3].map(async () => {
    while (next < n && !t.destroyed) {
      const p = next++, a = p * size, len = p === n - 1 ? t.lastPieceLength : size;
      if (good.some(f => a >= f.offset && a + len <= f.offset + f.length)) { t._markVerified(p); continue }
      const b = await new Promise(ok => t.store.get(p, { offset: 0, length: len }, (e, b) => ok(e ? null : b)));
      if (b && !t.destroyed && crypto.createHash('sha1').update(b).digest('hex') === t._hashes[p]) t._markVerified(p);
    }
  }));
}

// ---------- storage: one file per piece, so parts of the movie can be dropped again
class Store {
  constructor(size, o) { this.chunkLength = size; this.total = o.length; this.files = o.files; this.hash = o.torrent.infoHash; this.dir = path.join(DIR, o.torrent.infoHash); fs.mkdirSync(this.dir, { recursive: true }) }
  at(i) { return path.join(this.dir, String(i)) }
  put(i, buf, cb = () => {}) { fs.writeFile(this.at(i), buf, cb) }
  get(i, o, cb) {
    if (typeof o === 'function') { cb = o; o = null }
    const other = e => LIB && e.code === 'ENOENT' ? this.fromFiles(i, (o && o.offset) || 0, o && o.length).then(b => cb(null, b), cb) : cb(e);
    if (!o || o.offset === undefined) return fs.readFile(this.at(i), (e, b) => e ? other(e) : cb(null, b));
    fs.open(this.at(i), 'r', (e, fd) => { if (e) return other(e); const b = Buffer.allocUnsafe(o.length); fs.read(fd, b, 0, o.length, o.offset, (e, n) => fs.close(fd, () => e || n !== o.length ? cb(e || Error('Short piece')) : cb(null, b))) });
  }
  async fromFiles(i, a, n) { // the same bytes, out of finished movies
    const from = i * this.chunkLength + a, to = n == null ? Math.min(this.total, (i + 1) * this.chunkLength) : from + n, buf = Buffer.allocUnsafe(to - from); let got = 0;
    for (let k = 0; k < this.files.length; k++) {
      const f = this.files[k], s = Math.max(from, f.offset), z = Math.min(to, f.offset + f.length); if (s >= z) continue;
      const e = saved(this.hash, k); if (!e) break; let done = false;
      for (const x of e.done ? [true] : [false, true]) { let fh; try { fh = await fs.promises.open(savedAt(e, x), 'r'); done = (await fh.read(buf, s - from, z - s, s - f.offset)).bytesRead === z - s } catch {} finally { if (fh) await fh.close() } if (done) break }
      if (!done) break; got += z - s;
    }
    if (got !== to - from) throw Error('Piece not here'); return buf;
  }
  del(i) { fs.unlink(this.at(i), () => {}) }
  close(cb = () => {}) { process.nextTick(cb, null) }
  destroy(cb = () => {}) { fs.rm(this.dir, { recursive: true, force: true }, cb) }
}

const tors = new Map(), gone = new Map(); // every open torrent, by its id; and those still closing
let cur = null, tick = 0, trouble = ''; // cur: the one being watched
const limit = me => me && set.cache && !me.plan.has(me.sel) && !saved(me.hash, me.sel) ? set.cache * MB : 0; // no limit on something downloaded for later
const pieces = (me, share) => Math.max(3, Math.floor(set.cache * MB * share / me.t.pieceLength));
// Writes a link's id the same way every time, so both devices agree on it.
function norm(magnet) {
  const h = /xt=urn:btih:([a-z0-9]+)/i.exec(magnet)[1]; let hex = h.toLowerCase();
  if (h.length === 32) { let bits = ''; for (const c of h.toUpperCase()) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'); hex = bits.match(/.{4}/g).map(x => parseInt(x, 2).toString(16)).join('') }
  return { hash: hex, uri: magnet.replace(/xt=urn:btih:[a-z0-9]+/i, 'xt=urn:btih:' + hex) };
}
function add(magnet) {
  const { hash, uri } = norm(magnet), had = tors.get(hash); if (had) { had.born = Date.now(); return had.meta }
  const me = { hash, uri, have: new Map(), pins: new Set(), readers: new Set(), linger: null, plan: new Set((mem.dl[hash] || { files: [] }).files), on: new Set(), born: Date.now(), lost: 0, tries: [], looked: Date.now(), gap: 15e3, ahead: 0, told: 0, rate: 0, twice: new Set() };
  if (LIB) checkSaved(); tors.set(hash, me); trouble = '';
  me.meta = (async () => { await gone.get(hash); return new Promise((ok, no) => {
      const saved = path.join(DIR, hash, 'info.torrent'); let from = uri;
      try { from = fs.readFileSync(saved) } catch {}
      const t = me.t = client.add(from, { path: DIR, store: Store, storeCacheSlots: 0, ...(Buffer.isBuffer(from) && from.includes('7:privatei1e') ? {} : { announce: TRACKERS }) });
      if (LIB) t._verifyPieces = cb => verify(t, hash).then(() => t.destroyed ? cb(Error('torrent is destroyed')) : cb(null), cb);
      const mark = t._markVerified, fail = e => { clearTimeout(timer); if (tors.get(hash) === me) tors.delete(hash); if (cur === me) cur = null; no(e) };
      t._markVerified = i => { mark.call(t, i); me.have.set(i, ++tick); for (const r of me.readers) r.wake(); trim(me) };
      // Others stop sending to anyone who seems to have everything. Once parts can be deleted, only announce up to half.
      t.on('wire', w => { const have = w.have.bind(w); w.told = me.have.size; w.have = i => { if (limit(me) && w.told > t.pieces.length / 2) return; w.told++; have(i) } });
      // A block that rush asked for twice is cancelled on the other side once it's here. (Cancelling any others only wastes what's already on its way.)
      t.on('wire', w => w.on('piece', (i, at) => { w.sent = Date.now(); if (me.twice.delete(i + ':' + at)) for (const o of t.wires) if (o !== w) { const q = o.requests.find(q => q.piece === i && q.offset === at); if (q) o.cancel(i, at, q.length) } }));
      const check = t._checkDone;
      t._checkDone = () => { check.call(t); return !t.destroyed && (t.done = t._hasAllPieces()) }; // finished means all of it, not just the part in view
      const timer = setTimeout(() => { t.destroy(); fail(Error('Nobody is sharing this right now, or your network blocks torrents.')) }, 180e3);
      t.on('ready', () => {
        clearTimeout(timer);
        t.deselect(0, t.pieces.length - 1, false); // only fetch the files we want
        fs.writeFile(saved, t.torrentFile, () => {});
        ok({ hash, uri, title: t.name, files: t.files.map((f, i) => ({ i, name: f.name, path: String(f.path).replace(/\\/g, '/'), size: f.length, video: VIDEO.test(f.name), sub: SUB.test(f.name) && f.length < 2e6 })).filter(f => f.video || f.sub) });
        balance();
      });
      t.on('error', e => {
        console.log('Torrent problem:', e.message);
        if (cur === me || me.plan.size) trouble = e.code === 'ENOSPC' ? 'This device is out of space. Remove a download, or choose a smaller cache in Settings.' : 'The download stopped. Open the movie again.';
        fail(e);
      });
  }) })();
  me.meta.catch(() => {});
  return me.meta;
}
function shut(me) { // closes a torrent and deletes what it stored
  tors.delete(me.hash); if (cur === me) cur = null;
  if (me.t && !me.t.destroyed) {
    if (LIB && me.t.ready && set.save && me.skip !== me.sel && me.sel !== undefined) queueSave(me, me.sel); // it had just finished
    const mine = savedOf(me.hash); if (mine.length && me.t.ready) for (const p of me.have.keys()) if (!mine.some(i => within(me, i, p))) me.t.store.store.del(p);
    const p = new Promise(ok => me.t.destroy({ destroyStore: !mine.length }, ok)).then(() => { if (gone.get(me.hash) === p) gone.delete(me.hash) }); gone.set(me.hash, p) }
}
function use(me) { // the one being watched; anything else that isn't downloaded for later is closed
  if (cur !== me) { cur = me; if (mem.last !== me.hash) { mem.last = me.hash; remember() } }
  for (const o of [...tors.values()]) if (o !== me && !o.plan.size) shut(o);
}

// ---------- downloads for later
async function plan(magnet, i, on, keepIt) { // keepIt: take it off the list, but leave a finished movie in the folder
  const { hash, uri } = norm(magnet);
  if (on) {
    await add(uri); const me = tors.get(hash), f = me && me.t && me.t.files[i]; if (!f || !VIDEO.test(f.name)) throw Error('That video isn’t in this torrent.');
    if (free(DIR) < f.length * (1 - f.progress) + 300 * MB) throw Error('There isn’t enough free space on this device.');
    me.plan.add(i); mem.dl[hash] = { uri, files: [...me.plan] };
  } else {
    if (LIB && !keepIt) { unsave(hash, i); const o = tors.get(hash); if (o) { o.skip = i; if (o === cur && o.sel === i) cur = null } }
    const me = tors.get(hash), left = (mem.dl[hash] ? mem.dl[hash].files : []).filter(x => x !== i);
    if (left.length) mem.dl[hash].files = left; else delete mem.dl[hash];
    if (me) {
      me.plan.delete(i);
      if (me.on.delete(i) && me.t.files) me.t.deselect(me.t.files[i]._startPiece, me.t.files[i]._endPiece, .5);
      if (!me.plan.size && me !== cur) shut(me);
      else if (me.t && me.t.ready && me.sel !== i) { const f = me.t.files[i]; for (let p = f._startPiece; p <= f._endPiece; p++) if (me.have.has(p) && !planned(me, p) && !within(me, me.sel, p)) drop(me, p) }
    } else if (!left.length) wipe(cur ? cur.hash : '');
  }
  remember(); balance();
}
const within = (me, i, p) => { const f = me.t.files[i]; return !!f && p >= f._startPiece && p <= f._endPiece };
const planned = (me, p) => { for (const i of [...me.plan, ...savedOf(me.hash)]) if (within(me, i, p)) return true; return false };
// What you're watching comes first: other downloads wait until it's all here.
function balance() {
  const c = cur && cur.t && cur.t.ready ? cur : null, f = c && c.t.files[c.sel], watching = !!f && [...c.readers].some(r => r.video) && f.progress < 1;
  for (const me of tors.values()) if (me.t && me.t.ready && !me.t.destroyed) for (const i of me.plan) {
    const f = me.t.files[i], want = f.progress < 1 && (!watching || (me === c && i === c.sel));
    if (want && !me.on.has(i)) { me.on.add(i); me.t.select(f._startPiece, f._endPiece, .5) }
    else if (!want && me.on.delete(i)) me.t.deselect(f._startPiece, f._endPiece, .5);
  }
}
setInterval(balance, 3000);
const resume = () => { for (const h in mem.dl) if (!tors.has(h)) add(mem.dl[h].uri).catch(() => {}); if (LIB) for (const [k, e] of Object.entries(mem.lib)) if (!e.done && !tors.has(k.slice(0, 40)) && !jobs.some(j => j.k === k)) add(e.uri).catch(() => {}) };
setInterval(resume, 60e3); setTimeout(resume, 500);
const ready = () => Object.entries(mem.dl).flatMap(([h, d]) => d.files.map(i => { const me = tors.get(h), t = me && me.t, f = t && t.ready && t.files[i]; return { k: `${h}-${i}`, got: f ? f.progress : 0, looking: !f, waiting: !!f && f.progress < 1 && !me.on.has(i), peers: t ? t.numPeers : 0, down: f && f.progress < 1 && me.on.has(i) ? t.downloadSpeed : 0 } }));

// Forget a piece, so the engine will fetch it again if it's needed.
function drop(me, i) {
  const t = me.t, n = t.pieces.length;
  t.bitfield.set(i, false); t.pieces[i] = new Piece(i === n - 1 ? t.lastPieceLength : t.pieceLength); t._reservations[i] = [];
  for (const f of t.files) if (i >= f._startPiece && i <= f._endPiece) f.done = false;
  me.lost += t.pieceLength; me.have.delete(i); t.store.store.del(i);
}
// With a cache limit, keep what's just been watched, what's coming up, and the file's index. The rest goes, oldest first.
function trim(me, all) {
  const t = me.t; if (!t || !t.ready || (!all && !limit(me))) return;
  const spots = [...me.readers].filter(r => r.video).map(r => r.p); if (!spots.length && me.linger) spots.push(me.linger.p);
  if (!spots.length && !all) return;
  const goal = all ? 0 : limit(me), loose = me.plan.size || savedOf(me.hash).length ? [...me.have].filter(([i]) => !planned(me, i)) : [...me.have]; let used = loose.length * t.pieceLength; if (used <= goal) return;
  const back = set.cache ? pieces(me, .15) : 4, on = set.cache ? pieces(me, .7) : 8;
  const old = loose.filter(([i]) => !me.pins.has(i) && !spots.some(p => i >= p - back && i <= p + on)).sort((a, b) => a[1] - b[1]);
  for (const [i] of old) { if (used <= goal * .97) break; drop(me, i); used -= t.pieceLength }
  if (old.length) { t.done = false; for (const w of [...t.wires]) if (w.told > t.pieces.length * .9) w.destroy() } // they think we're complete: reconnect
}

// ---------- finding people, speed, and what's needed next
const FEW = 8, wanting = t => !t.ready || t._selections.length > 0;
// While few people are found, ask everyone again: after 15 seconds, then less and less often, down to every 2 minutes.
setInterval(() => {
  const now = Date.now();
  for (const me of tors.values()) {
    const t = me.t; if (!t || t.destroyed || t.paused || !t.discovery || !wanting(t)) continue;
    if (t.numPeers >= FEW) { me.gap = 15e3; me.looked = now; continue }
    if (now - me.looked < me.gap) continue;
    me.looked = now; me.gap = Math.min(me.gap * 2, 120e3); me.asked = (me.asked || 0) + 1;
    try { if (t.discovery.tracker) t.discovery.tracker.update(); if (t.discovery.dht) t.discovery._dhtAnnounce() } catch (e) { console.log('Searching:', e.message) }
  }
}, 3000);
// In the Windows tray this keeps running after the page is closed. When no page has been in touch for 10 minutes, it stops
// sharing and searching. Only unfinished downloads for later carry on. Counted in minutes awake, so sleep doesn't matter.
const TRAY = !!process.env.MOVIEDATE_TRAY, REST = +process.env.REST_AFTER || 10; let quietFor = 0;
function rest(me) { const t = me.t; if (!t || t.destroyed || t.paused || !t.ready) return; if ([...me.plan].some(i => t.files[i].progress < 1)) return; t.pause(); for (const w of [...t.wires]) w.destroy() }
function awake() { quietFor = 0; for (const me of tors.values()) if (me.t && me.t.paused) { me.t.resume(); me.gap = 15e3; me.looked = 0 } }
if (TRAY && process.platform !== 'win32') { const boss = process.ppid; setInterval(() => { if (process.ppid !== boss) quit() }, 2000) } // the menu bar app is gone, so stop too
const seen = new Map(); let front = '';
let clicked = ''; // a magnet link opened from outside, waiting for the page to pick it up
if (TRAY) setInterval(() => { if (++quietFor >= REST) for (const me of tors.values()) rest(me) }, +process.env.REST_TICK || 60e3);
// Useful bytes per second over the last 12 seconds, counted only while there's something to download.
setInterval(() => {
  const me = cur, t = me && me.t; if (!t || !t.ready || t.destroyed) return;
  const n = t.downloaded + me.lost, d = n - (me.sum ?? n); me.sum = n;
  if (wanting(t) && (me.tries.length || d > 0 || t.numPeers)) { me.tries.push(Math.max(0, d)); if (me.tries.length > 12) me.tries.shift() }
}, 1000);
const pace = me => me.tries.length < 5 ? null : me.tries.reduce((a, b) => a + b, 0) / me.tries.length;
// How long to wait at this speed so the rest never has to stop. "wait" is for the whole movie, "soon" for the next 10 minutes.
function outlook(me, at, ahead, dur) {
  const t = me.t, f = t.files[me.sel], size = t.pieceLength, rate = f.length / dur, real = pace(me), D = Math.max(1, (real || 0) * .85), far = limit(me) ? pieces(me, .7) : Infinity;
  me.ahead = ahead; me.told = Date.now(); me.rate = rate;
  const from = f.offset + Math.min(f.length - 1, (at + ahead) * rate), first = Math.floor(from / size); let missing = 0, wait = 0, soon = 0;
  for (let p = first; p <= f._endPiece; p++) if (t.pieces[p] && !t.bitfield.get(p)) {
    if (p - first > far) break; // a limited cache can't hold more than this
    missing += t.pieces[p].missing; const due = ahead + Math.max(0, p * size - from) / rate, w = missing / D - due; if (w > wait) wait = w; if (due < 600 && w > soon) soon = w;
  }
  return { known: real !== null || !missing, wait: Math.min(1e6, wait), soon: Math.min(1e6, soon), speed: real || 0, rate, small: !!limit(me) && missing > 0 && real !== null && real * .85 < rate };
}
// When playback is about to run out, blocks stuck with slow people are also asked from faster ones. The first copy wins.
const BLOCK = Piece.BLOCK_LENGTH;
setInterval(() => {
  const me = cur, t = me && me.t; if (!t || !t.ready || t.destroyed || t.wires.length < 2 || process.env.NO_RUSH) return;
  // Asking twice costs some download, so be generous only when there's speed to spare. Otherwise only step in for someone who has stopped sending.
  const room = (pace(me) || 0) > me.rate * 1.5; if (Date.now() - me.told < 5000 && me.ahead > (room ? 15 : 10)) return;
  const now = Date.now(), quiet = w => w.requests.length > 0 && now - Math.max(w.sent || 0, w.requests[0].since || now) > (room ? 1200 : 4000), slow = w => quiet(w) ? 1 : 1 / Math.max(1, w.downloadSpeed()), todo = new Set(); let left = 48;
  for (const r of me.readers) if (r.video && !r.done) for (let p = r.p, n = Math.max(1, Math.min(4, Math.ceil(me.rate * 8 / t.pieceLength))); p <= r.last && p < r.p + n; p++) if (t.pieces[p] && !t.bitfield.get(p)) todo.add(p);
  if (!todo.size) return;
  const held = new Map(); // block -> who has been asked, and when it should arrive
  for (const w of t.wires) w.requests.forEach((q, k) => { q.since = q.since || now; if (!todo.has(q.piece)) return; const id = q.piece + ':' + q.offset / BLOCK, h = held.get(id) || { who: [], eta: Infinity, age: Infinity }; h.who.push(w); h.eta = Math.min(h.eta, (k + 1) * BLOCK * slow(w)); h.age = Math.min(h.age, (now - q.since) / 1000); held.set(id, h) });
  for (const p of todo) {
    const piece = t.pieces[p]; if (!piece || !piece._buffer) continue;
    for (let b = 0; b < piece._chunks && left; b++) {
      const h = held.get(p + ':' + b); if (!h || piece._buffer[b] || h.who.length > (room ? 2 : 1) || !(h.age > .7 && h.eta > (room ? 1.5 : 4) || room && h.age > 4)) continue;
      let best = null, eta = room && h.age > 4 ? 4 : h.eta / 2;
      for (const w of t.wires) { if (w.peerChoking || w.destroyed || w.type === 'webSeed' || h.who.includes(w) || !w.peerPieces.get(p)) continue; const e = (w.requests.length + 1) * BLOCK * slow(w); if (e < eta) { eta = e; best = w } }
      if (!best) continue;
      piece._cancellations.push(b); if (t._request(best, p, false)) { left--; me.twice.add(p + ':' + b * BLOCK); me.rushed = (me.rushed || 0) + 1 } else { const i = piece._cancellations.lastIndexOf(b); if (i >= 0) piece._cancellations.splice(i, 1) }
    }
  }
}, 250);

// Files are named "torrent id - number".
const find = k => { const m = /^([a-f0-9]{40})-(\d+)$/.exec(k || ''), me = m && tors.get(m[1]), f = me && me.t && me.t.ready && me.t.files[+m[2]]; return f ? { me, f, i: +m[2] } : null };
// How far ahead to download for a reader: to the end of the file, or as far as the cache allows.
function aim(r) {
  const t = r.t; if (t.destroyed || r.done) return;
  const far = limit(r.me) && r.video ? pieces(r.me, .7) : 0, to = far ? Math.min(r.last, r.p + far - 1) : r.last;
  if (r.sel && r.sel[1] === to && r.sel[0] <= r.p) return;
  if (r.sel && to > r.sel[1] && to !== r.last && to - r.sel[1] < far / 8 && r.sel[0] <= r.p) return;
  if (r.sel) t.deselect(...r.sel, r.prio);
  r.sel = [r.p, to]; t.select(r.p, to, r.prio);
}
const release = r => { if (r && r.sel) { if (!r.t.destroyed) r.t.deselect(...r.sel, r.prio); r.sel = null } };
function background(me) { // the whole movie downloads in the background unless the cache is limited
  const f = me.t.files[me.sel]; if (!f) return;
  if (me.bg) { f.deselect(); me.bg = false }
  if (!limit(me)) { f.select(); me.bg = true }
}
// ---------- files sent between the two of you, and local copies of your own files for watching together
const SHARED = HOME + '-shared', PART = '.moviedate-part', files = new Map(); // id -> {name, path, size, at, done, own, hidden}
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
if (process.platform !== 'darwin') for (const d of [process.env.MOVIEDATE_FILES, process.env.MOVIEDATE_DOWNLOADS || path.join(os.homedir(), 'Downloads')]) try { // leftovers from last time (a Mac would ask for permission just to look)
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
function reveal(f) { // no file: the folder with saved movies
  const [c, a] = !f ? [process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open', [LIB]] : process.platform === 'win32' ? ['explorer.exe', ['/select,', f.path]] : process.platform === 'darwin' ? ['open', ['-R', f.path]] : ['xdg-open', [path.dirname(f.path)]];
  spawn(c, a, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
const card = f => f && { name: f.name, path: f.path, size: f.size, at: f.at, done: f.done, hidden: f.hidden, folder: path.dirname(f.path) };
const localFile = i => { const f = typeof i === 'string' && i[0] === 'f' ? files.get(i.slice(1)) : null; return f && f.done ? f : null };
const PICS = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

let rid = 0;
async function feed(me, f, a, b, res, video) {
  const t = me.t, size = t.pieceLength;
  let wake = () => {}, off = (a + f.offset) % size, left = b - a + 1;
  const r = { me, t, video, p: Math.floor((a + f.offset) / size), last: Math.floor((b + f.offset) / size), prio: 1 + (++rid % 1000) / 1e4, sel: null, done: false, wake: () => wake() };
  me.readers.add(r); res.on('close', () => { r.done = true; wake() }); res.on('drain', () => wake());
  if (video) { release(me.linger); me.linger = null }
  const wait = () => new Promise(ok => { wake = ok });
  try {
    while (left > 0 && !r.done && !t.destroyed) {
      aim(r);
      if (!t.bitfield.get(r.p)) { t.critical(r.p, Math.min(r.last, r.p + 2)); await Promise.race([wait(), new Promise(ok => setTimeout(ok, 2000))]); continue }
      const piece = await new Promise(ok => t.store.get(r.p, (e, x) => ok(e ? null : x)));
      if (r.done || t.destroyed) break;
      if (!piece) { if (t.bitfield.get(r.p)) drop(me, r.p); continue } // its file is gone: fetch it again
      me.have.set(r.p, ++tick); if (me.pinning && me.pins.size * size < 60 * MB) me.pins.add(r.p);
      const part = piece.subarray(off, Math.min(piece.length, off + left)); off = 0; left -= part.length; r.p++;
      if (!res.write(part)) while (!r.done && res.writableNeedDrain) await wait();
    }
    if (left <= 0) res.end(); else if (t.destroyed) res.destroy();
  } finally {
    r.done = true; me.readers.delete(r);
    // Browsers close and reopen the connection while buffering, so keep downloading ahead in between.
    if (video && limit(me) && cur === me && ![...me.readers].some(x => x.video)) { release(me.linger); me.linger = r } else release(r);
  }
}
function raw(req, res, i) {
  const own = localFile(i), at = own ? null : find(i), f = own || (at && at.f); if (!f) return end(res, 404);
  if (own) f.length = f.size;
  const video = VIDEO.test(f.name), me = at && at.me;
  if (me && video && me.sel !== at.i) {
    const was = me.t.files[me.sel]; if (was && me.bg) was.deselect();
    me.bg = false; release(me.linger); me.linger = null; me.pins.clear(); me.sel = at.i; background(me);
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let a = 0, b = f.length - 1;
  if (m && (m[1] || m[2])) { if (m[1]) { a = +m[1]; if (m[2]) b = Math.min(b, +m[2]) } else a = Math.max(0, f.length - m[2]) }
  if (a > b) { res.writeHead(416, { 'Content-Range': `bytes */${f.length}` }); return res.end() }
  res.writeHead(m ? 206 : 200, { 'Content-Type': TYPES[f.name.split('.').pop().toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1, ...(m && { 'Content-Range': `bytes ${a}-${b}/${f.length}` }) });
  if (req.method === 'HEAD') return res.end();
  if (own) { const s = fs.createReadStream(f.path, { start: a, end: b }); s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); return s.pipe(res) }
  feed(me, f, a, b, res, video).catch(e => { console.log('Reading:', e.message); res.destroy() });
}
function change(x) {
  const was = set; set = clean({ ...set, ...x });
  try { fs.writeFileSync(CONF, JSON.stringify(set)) } catch (e) { console.log('Couldn’t save settings:', e.message) }
  applyNet();
  if (cur && cur.t && cur.t.ready && was.cache !== set.cache) {
    background(cur); if (!limit(cur)) { release(cur.linger); cur.linger = null }
    for (const r of cur.readers) if (r.video) { release(r); aim(r) }
    trim(cur);
  }
}
const used = () => { let n = 0; for (const me of tors.values()) if (me.t && me.t.pieceLength) n += me.have.size * me.t.pieceLength; return n };
const spare = me => (me.plan.size || savedOf(me.hash).length ? [...me.have.keys()].filter(i => !planned(me, i)).length : me.have.size) * me.t.pieceLength;
const report = () => { let free = null; try { const d = fs.statfsSync(fs.existsSync(DIR) ? DIR : path.dirname(DIR)); free = d.bavail * d.bsize } catch {} return { ...set, defaults: DEFAULTS, used: used(), free, ffmpeg: !!FF, phone: PHONE, library: LIB, kept: LIB ? Object.values(mem.lib).reduce((a, e) => a + (e.done ? e.size : 0), 0) : 0 } };
const shelf = () => LIB ? Object.entries(mem.lib).filter(([, e]) => e.done).map(([k, e]) => ({ k, uri: e.uri, i: e.i, title: e.title, name: e.name, path: e.path, many: e.many, size: e.size, at: e.at })) : [];

const src = i => `http://127.0.0.1:${PORT}/raw/${i}`; // i has been checked by localFile or find
function probe(i) {
  return new Promise((ok, no) => {
    const me = localFile(i) ? {} : find(i).me; if (me.t) use(me); me.pinning = true; // the parts read here (the file's index) are needed again on every skip
    const p = spawn(FF, ['-hide_banner', '-i', src(i)], { windowsHide: true }); let x = '';
    const timer = setTimeout(() => p.kill(), 120e3);
    p.stderr.on('data', d => x += d); p.on('error', no);
    p.on('close', () => {
      clearTimeout(timer); me.pinning = false;
      const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(x), v = /Stream #0:\d+.*?: Video: (\w+)(.*)/.exec(x);
      if (!d || !v) return no(Error('Couldn’t read this video.'));
      const audio = [...x.matchAll(/Stream #0:\d+(?:\[\w+\])?(?:\((\w+)\))?: Audio: (\w+)/g)].map((m, n) => ({ n, lang: m[1] || '', codec: m[2] }));
      // Text subtitles can be shown; picture subtitles (from discs) can't.
      const subs = []; let at = null; for (const l of x.split('\n')) {
        const m = /Stream #0:\d+(?:\[\w+\])?(?:\((\w+)\))?: (\w+): (\w+)(.*)/.exec(l), t = /^\s+title\s*: (.+)/.exec(l);
        if (m) { at = m[2] === 'Subtitle' ? { n: subs.length, lang: m[1] || '', codec: m[3], text: /^(subrip|srt|ass|ssa|mov_text|webvtt|text)$/.test(m[3]), forced: /forced/.test(m[4]), title: '' } : null; if (at) subs.push(at) } else if (t && at) at.title = t[1].trim().slice(0, 60);
      }
      ok({ subs, dur: d[1] * 3600 + d[2] * 60 + +d[3], box: (/Input #0, ([\w,]+), from/.exec(x) || [])[1] || '', video: v[1], ten: /p10|p12/.test(v[2]), audio });
    });
  });
}
// Subtitles from inside the movie travel out of the converter through here, as it goes.
const sinks = new Map();
function sink(k) { let s = sinks.get(k); if (!s) { sinks.set(k, s = { early: [], out: null, over: false }); setTimeout(() => sinks.delete(k), 6 * 3600e3).unref() } return s }
// Repackages the movie for the browser from any point, keeping its original timestamps.
function mse(req, res, i, q) {
  if (!FF || !(localFile(i) || find(i))) return end(res, 404);
  const ss = Math.max(0, +q.get('ss') || 0), a = Math.floor(+q.get('a') || 0), tag = q.get('tag') === 'hvc1' ? ['-tag:v', 'hvc1'] : [];
  const key = q.get('k') || '', sub = /^\d{1,2}$/.test(q.get('s') || '') && /^[A-Z0-9]{20}$/.test(key) ? ['-map', `0:s:${q.get('s')}?`, '-c:s', 'srt', '-flush_packets', '1', '-f', 'srt', `http://127.0.0.1:${PORT}/sink/${key}`] : [];
  if (sub.length) sink(key);
  const vid = q.get('x') === '1' ? ['-c:v', 'libx264', '-preset', set.speed, '-crf', '22', '-pix_fmt', 'yuv420p', '-vf', `scale=-2:'min(${set.size},trunc(ih/2)*2)'`, '-g', '96'] : ['-c:v', 'copy', ...tag];
  const p = spawn(FF, ['-hide_banner', '-loglevel', 'error', '-ss', String(ss), '-copyts', '-i', src(i), '-map', '0:v:0', '-map', `0:a:${a}?`, ...vid, '-c:a', 'aac', '-ac', '2', '-b:a', '192k', '-sn', '-dn', '-map_chapters', '-1',
    '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof+frag_discont+negative_cts_offsets', '-frag_duration', '1000000', '-avoid_negative_ts', 'disabled', 'pipe:1', ...sub], { windowsHide: true });
  let err = ''; p.stderr.on('data', d => { err = (err + d).slice(-500) });
  p.on('error', () => res.destroy()); p.on('close', c => { if (c) console.log('Converter:', err.trim()) });
  res.writeHead(200, { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' });
  p.stdout.pipe(res); res.on('close', () => p.kill('SIGKILL'));
}

const LINK = /^magnet:\?.*xt=urn:btih:([a-f0-9]{40}|[a-z2-7]{32})(&|$)/i;
const end = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o || {})) };
const server = http.createServer(async (req, res) => {
  // Refuse other websites: wrong Host means DNS rebinding, missing header means a cross-site request.
  if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host)) return end(res, 403);
  if (req.headers['sec-fetch-site'] === 'cross-site' && req.url !== '/') return end(res, 403);
  const u = new URL(req.url, 'http://x'), [, a, b] = u.pathname.split('/');
  try {
    if (a === '') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return fs.createReadStream(PAGE).pipe(res) }
    if (TRAY && a === 'quit' && req.method === 'POST' && req.headers['x-movie-date']) { end(res, 200); return quit() }
    if (TRAY && a === 'link' && req.headers['x-movie-date']) {
      if (req.method === 'GET') { const uri = clicked; clicked = ''; return end(res, 200, { uri }) }
      let s = ''; for await (const c of req) { s += c; if (s.length > 2e4) return end(res, 413) }
      s = s.trim(); if (!LINK.test(s)) return end(res, 400); clicked = s; return end(res, 200, { helper: 'movie-date' });
    }
    if (TRAY && !['hello', 'raw', 'sink'].includes(a)) awake();
    // Only one page at a time, also across different browsers and our own window: the newest one that asked is in front.
    if (a === 'here') { if (b) seen.set(b, Date.now()); return end(res, 200, { front }) }
    if (a === 'gone') { seen.delete(b); return end(res, 200) }
    if (a === 'claim' && req.method === 'POST' && req.headers['x-movie-date']) { const wait = [...seen].some(([k, t]) => k !== b && Date.now() - t < 5000); seen.clear(); front = b || ''; return end(res, 200, { wait }) }
    if (a === 'hello') return end(res, 200, { helper: 'movie-date', ffmpeg: !!FF });
    if (a === 'stat') { const me = cur, t = me && me.t, f = t && t.ready && t.files[me.sel]; return end(res, 200, t ? { peers: t.numPeers, down: t.downloadSpeed, got: f ? f.progress : 0, used: t.pieceLength ? spare(me) : 0, limit: limit(me), rushed: me.rushed || 0, asked: me.asked || 0, ...(f && +u.searchParams.get('dur') > 0 ? outlook(me, Math.max(0, +u.searchParams.get('at') || 0), Math.max(0, +u.searchParams.get('ahead') || 0), +u.searchParams.get('dur')) : {}) } : { trouble }) }
    if (a === 'looking') { const me = tors.get(b), t = me && me.t; return end(res, 200, { peers: t ? t.numPeers : 0, down: t ? t.downloadSpeed : 0 }) }
    if (a === 'ready') return end(res, 200, { list: ready(), trouble, saved: shelf() });
    if (a === 'library' && LIB && req.method === 'POST' && req.headers['x-movie-date']) { reveal(null); return end(res, 200) }
    if (a === 'memory' && req.method === 'GET') return end(res, 200, mem);
    if (a === 'sink' && sinks.has(b) && req.method !== 'GET') { const s = sinks.get(b); for await (const c of req) s.out ? s.out.write(c) : s.early.push(c); s.over = true; if (s.out) s.out.end(); return end(res, 200) }
    if (a === 'cues' && /^[A-Z0-9]{20}$/.test(b)) { const s = sink(b); res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.flushHeaders(); for (const c of s.early.splice(0)) res.write(c); if (s.over) return res.end(); s.out = res; res.on('close', () => { if (s.out === res) s.out = null }); return }
    if (a === 'raw') return raw(req, res, b);
    if (a === 'mse') return mse(req, res, b, u.searchParams);
    if (a === 'probe') return FF && (localFile(b) || find(b)) ? end(res, 200, await probe(b)) : end(res, 200, null);
    if (a === 'settings' && req.method === 'GET') return end(res, 200, report());
    if ((a === 'settings' || a === 'clear') && req.method === 'POST' && req.headers['x-movie-date']) {
      let s = ''; for await (const c of req) { s += c; if (s.length > 2e3) return end(res, 413) }
      if (a === 'clear') { if (cur && cur.t && cur.t.ready) trim(cur, true); wipe(...tors.keys()) } else change(JSON.parse(s));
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
    if ((a === 'memory' || a === 'plan') && req.method === 'POST' && req.headers['x-movie-date']) {
      const parts = []; let n = 0; for await (const c of req) { n += c.length; if (n > 1e6) return end(res, 413); parts.push(c) }
      const x = JSON.parse(Buffer.concat(parts));
      if (a === 'memory') { for (const k of ['us', 'recent', 'marks', 'plan', 'watch', 'history', 'prefs']) if (x[k] !== undefined) mem[k] = x[k]; remember(); return end(res, 200) }
      if (!LINK.test(x.uri) || !Number.isInteger(x.i) || x.i < 0) return end(res, 400, { error: 'That isn’t a magnet link.' });
      await plan(x.uri, x.i, !!x.on, !!x.keep); return end(res, 200, { list: ready(), saved: shelf() });
    }
    if (a === 'add' && req.method === 'POST' && req.headers['x-movie-date']) {
      let s = ''; for await (const c of req) { s += c; if (s.length > 2e4) return end(res, 413) }
      if (!LINK.test(s)) return end(res, 400, { error: 'That isn’t a magnet link. It should start with magnet:?xt=' });
      const h = norm(s).hash; for (const o of [...tors.values()]) if (o !== cur && !o.plan.size && o.hash !== h && Date.now() - o.born > 5000) shut(o); // links that were only looked at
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
  console.log(`\n  Movie Date by Redouan is running at http://localhost:${PORT}/\n  Keep this window open while you watch. Close it to stop.\n  Downloads for later carry on while this window is open.\n`);
  if (!FF) console.log('  ffmpeg was not found, so some MKV files may have no sound or not play.\n');
  open();
});
const bye = () => { wipe(); scrub(); for (const id of files.keys()) { const f = files.get(id); if (!f.done) try { fs.unlinkSync(f.path + PART) } catch {} } process.exit() };
const quit = () => { client.destroy(bye); setTimeout(bye, 2000) };
process.on('SIGINT', quit); process.on('SIGTERM', quit); process.on('SIGHUP', quit);
process.on('uncaughtException', e => console.log('Problem:', e.message));
