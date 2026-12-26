// Two Seats helper: runs on your own computer, downloads the torrent and hands it to the player page.
// It only listens on 127.0.0.1, so nobody else on the network can reach it.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');
const WebTorrent = require('webtorrent');

const PORT = +process.env.PORT || 8797;
const UPLOAD_LIMIT = 250e3; // bytes per second given back to other peers
const DIR = process.env.TWOSEATS_DIR || path.join(os.tmpdir(), 'two-seats');
const PAGE = path.join(__dirname, 'index.html');
const bundled = path.join(__dirname, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
const FF = [bundled, 'ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find(x => { try { return spawnSync(x, ['-version'], { windowsHide: true }).status === 0 } catch { return false } });

const VIDEO = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|wmv|mpg|mpeg)$/i, SUB = /\.(srt|vtt)$/i;
const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska' };

const wipe = () => { try { fs.rmSync(DIR, { recursive: true, force: true }) } catch {} };
wipe();
const client = new WebTorrent({ uploadLimit: UPLOAD_LIMIT });
client.on('error', e => console.log('Torrent problem:', e.message));

let cur = null; // the one torrent we hold
function add(magnet) {
  const hash = magnet.match(/xt=urn:btih:([a-z0-9]+)/i)[1].toLowerCase();
  if (cur && cur.hash === hash) return cur.meta;
  const old = cur, me = cur = { hash };
  me.meta = new Promise((ok, no) => {
    const start = () => {
      if (cur !== me) return no(Error('Replaced by another movie'));
      const t = me.t = client.add(magnet, { path: DIR });
      const timer = setTimeout(() => { if (cur === me) cur = null; t.destroy(); no(Error('Nobody is sharing this torrent right now, or your network blocks torrents.')) }, 90e3);
      t.on('ready', () => {
        clearTimeout(timer);
        t.deselect(0, t.pieces.length - 1, false); // only fetch the file we watch
        ok({ hash, files: t.files.map((f, i) => ({ i, name: f.name, size: f.length, video: VIDEO.test(f.name), sub: SUB.test(f.name) && f.length < 2e6 })).filter(f => f.video || f.sub) });
      });
      t.on('error', e => { clearTimeout(timer); if (cur === me) cur = null; no(e) });
    };
    if (old && old.t) old.t.destroy({ destroyStore: true }, start); else start();
  });
  return me.meta;
}

const fileAt = i => cur && cur.t && cur.t.ready && cur.t.files[+i];
function raw(req, res, i) {
  const f = fileAt(i); if (!f) return end(res, 404);
  if (VIDEO.test(f.name) && cur.sel !== i) { cur.sel = i; f.select() }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let a = 0, b = f.length - 1;
  if (m && (m[1] || m[2])) { if (m[1]) { a = +m[1]; if (m[2]) b = Math.min(b, +m[2]) } else a = Math.max(0, f.length - m[2]) }
  if (a > b) { res.writeHead(416, { 'Content-Range': `bytes */${f.length}` }); return res.end() }
  res.writeHead(m ? 206 : 200, { 'Content-Type': TYPES[f.name.split('.').pop().toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1, ...(m && { 'Content-Range': `bytes ${a}-${b}/${f.length}` }) });
  if (req.method === 'HEAD') return res.end();
  const s = f.createReadStream({ start: a, end: b });
  s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); s.pipe(res);
}

const src = i => `http://127.0.0.1:${PORT}/raw/${+i}`;
function probe(i) {
  return new Promise((ok, no) => {
    const p = spawn(FF, ['-hide_banner', '-i', src(i)], { windowsHide: true }); let x = '';
    const timer = setTimeout(() => p.kill(), 120e3);
    p.stderr.on('data', d => x += d); p.on('error', no);
    p.on('close', () => {
      clearTimeout(timer);
      const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(x), v = /Stream #0:\d+.*?: Video: (\w+)(.*)/.exec(x);
      if (!d || !v) return no(Error('Couldn’t read this video.'));
      const audio = [...x.matchAll(/Stream #0:\d+(?:\[\w+\])?(?:\((\w+)\))?: Audio: (\w+)/g)].map((m, n) => ({ n, lang: m[1] || '', codec: m[2] }));
      ok({ dur: d[1] * 3600 + d[2] * 60 + +d[3], box: (/Input #0, ([\w,]+), from/.exec(x) || [])[1] || '', video: v[1], ten: /p10|p12/.test(v[2]), audio });
    });
  });
}
// Repackages the movie for the browser from any point, keeping its original timestamps.
function mse(req, res, i, q) {
  if (!FF || !fileAt(i)) return end(res, 404);
  const ss = Math.max(0, +q.get('ss') || 0), a = Math.floor(+q.get('a') || 0), tag = q.get('tag') === 'hvc1' ? ['-tag:v', 'hvc1'] : [];
  const vid = q.get('x') === '1' ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-vf', "scale='min(1920,iw)':-2", '-g', '96'] : ['-c:v', 'copy', ...tag];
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
    if (a === 'hello') return end(res, 200, { helper: 'two-seats', ffmpeg: !!FF });
    if (a === 'stat') { const t = cur && cur.t; return end(res, 200, t ? { peers: t.numPeers, down: t.downloadSpeed, got: fileAt(cur.sel) ? fileAt(cur.sel).progress : 0 } : {}) }
    if (a === 'raw') return raw(req, res, b);
    if (a === 'mse') return mse(req, res, b, u.searchParams);
    if (a === 'probe') return FF && fileAt(b) ? end(res, 200, await probe(b)) : end(res, 200, null);
    if (a === 'add' && req.method === 'POST' && req.headers['x-two-seats']) {
      let s = ''; for await (const c of req) { s += c; if (s.length > 2e4) return end(res, 413) }
      if (!/^magnet:\?.*xt=urn:btih:([a-f0-9]{40}|[a-z2-7]{32})(&|$)/i.test(s)) return end(res, 400, { error: 'That isn’t a magnet link. It should start with magnet:?xt=' });
      return end(res, 200, await add(s));
    }
    end(res, 404);
  } catch (e) { end(res, 500, { error: e.message }) }
});
server.on('error', e => { console.log(e.code === 'EADDRINUSE' ? 'Two Seats is already running. Opening it.' : e.message); if (e.code === 'EADDRINUSE') open(); setTimeout(() => process.exit(), 1500) });
function open() {
  if (process.env.NO_OPEN) return;
  const url = `http://localhost:${PORT}/`;
  const [c, a] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(c, a, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Two Seats is running at http://localhost:${PORT}/\n  Keep this window open while you watch. Close it to stop.\n  The movie is kept in a temporary folder and cleared next time you start.\n`);
  if (!FF) console.log('  ffmpeg was not found, so some MKV files may have no sound or not play.\n');
  open();
});
const quit = () => { client.destroy(() => { wipe(); process.exit() }); setTimeout(() => { wipe(); process.exit() }, 2000) };
process.on('SIGINT', quit); process.on('SIGTERM', quit); process.on('SIGHUP', quit);
process.on('uncaughtException', e => console.log('Problem:', e.message));
