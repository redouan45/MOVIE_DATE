// Checks a running Movie Date: shares a small home-made film on this computer only, then downloads, plays and deletes it.
// node test/engine.js <ffmpeg> <folder with saved movies> [keep]
const { execFileSync } = require('child_process'),
  fs = require('fs'),
  os = require('os'),
  path = require('path'),
  crypto = require('crypto');
const W = require('webtorrent'),
  { Server } = require('bittorrent-tracker');
const [, , ff, lib, keep] = process.argv,
  API = 'http://127.0.0.1:8798/',
  H = { 'x-movie-date': '1' },
  nap = ms => new Promise(r => setTimeout(r, ms));
const j = async (p, body) => {
  const r = await fetch(API + p, {
    headers: H,
    ...(body !== undefined && { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
  return r.json();
};
const ok = (name, x) => {
  console.log(x ? 'PASS' : 'FAIL', name);
  if (!x) process.exitCode = 1;
};
const sha = f => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-')),
    film = path.join(dir, 'Test Film 2026.mkv');
  execFileSync(ff, [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=1280x720:r=24:d=30',
    '-f',
    'lavfi',
    '-i',
    'sine=d=30',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-g',
    '48',
    '-c:a',
    'aac',
    film,
  ]);
  ok('ffmpeg makes a film', fs.statSync(film).size > 1e5);
  const s = new Server({ udp: false, ws: false, http: true });
  await new Promise(r => s.listen(9200, '127.0.0.1', r));
  const c = new W({ dht: false, lsd: false }),
    t = await new Promise(r => c.seed(film, { announce: ['http://127.0.0.1:9200/announce'] }, r)),
    uri = t.magnetURI,
    k = t.infoHash + '-0';
  if (process.env.MAGNET_OUT)
    fs.writeFileSync(
      process.env.MAGNET_OUT,
      `magnet:?xt=urn:btih:${t.infoHash}&dn=Test&tr=${encodeURIComponent('http://127.0.0.1:9200/announce')}`,
    );
  ok('engine is up, with ffmpeg', (await j('hello')).ffmpeg === true);
  ok('saves in ' + lib, path.resolve((await j('settings')).library) === path.resolve(lib));
  if (process.env.WAIT_FOR_LINK) {
    // someone else clicks the magnet link: does the page open it?
    for (let i = 0; i < 90; i++) {
      if (t.numPeers) break;
      await nap(1000);
    }
    ok('a clicked magnet link opened in the page', t.numPeers > 0);
  }
  await j('plan', { uri, i: 0, on: true });
  let x = [];
  for (let i = 0; i < 60 && !x.length; i++) {
    await nap(1000);
    x = (await j('ready')).saved;
  }
  if (!x.length)
    console.log(
      'details:',
      JSON.stringify(await j('ready')),
      JSON.stringify(await j('stat')),
      'people connected to the test film:',
      t.numPeers,
      'sent:',
      t.uploaded,
    );
  ok('downloaded and saved', x.length === 1);
  const f = path.join(lib, ...(x[0] || { path: 'none' }).path.split('/'));
  ok('the file is identical', fs.existsSync(f) && sha(f) === sha(film));
  c.destroy();
  const info = await j('probe/' + k);
  ok('reads the film', Math.round(info.dur) === 30 && info.video === 'h264');
  for (const conv of [0, 1]) {
    const b = Buffer.from(await (await fetch(`${API}mse/${k}?ss=5&a=0&x=${conv}`)).arrayBuffer());
    ok(conv ? 'plays while converting' : 'plays', b.length > 1e5 && b.toString('latin1', 4, 8) === 'ftyp');
  }
  if (!keep) {
    await j('plan', { uri, i: 0, on: false });
    await nap(1000);
    ok('deletes it again', !fs.existsSync(f));
  }
  process.exit();
})().catch(e => {
  console.log('FAIL', e);
  process.exit(1);
});
