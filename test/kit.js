// Shared by the tests that run on any computer: a home-made film shared only on this machine, and Movie Date engines to use it.
const { execFileSync, spawn } = require('child_process');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const http = require('http'),
  WebSocket = require('ws');
const WebTorrent = require('webtorrent'),
  { Server } = require('bittorrent-tracker');

process.setMaxListeners(0);
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const nap = ms => new Promise(r => setTimeout(r, ms));
const ok = (name, good, more = '') => {
  console.log(good ? 'PASS' : 'FAIL', name, more);
  if (!good) process.exitCode = 1;
};
async function until(test, seconds = 30) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await nap(250)) {
    const x = await Promise.resolve()
      .then(test)
      .catch(() => false);
    if (x) return x;
  }
  return false;
}
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'movie-date-'));

// rate: megabits per second. Noise keeps the film from shrinking below it.
function makeFilm(file, { seconds = 60, rate = 2 } = {}) {
  const picture = ['-f', 'lavfi', '-i', `testsrc2=s=640x360:r=24:d=${seconds},noise=alls=60:allf=t`];
  const sound = ['-f', 'lavfi', '-i', `sine=d=${seconds}`];
  const bits = ['-b:v', `${rate}M`, '-minrate', `${rate}M`, '-maxrate', `${rate}M`, '-bufsize', `${rate}M`];
  const video = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '48', ...bits];
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y', ...picture, ...sound, ...video, '-c:a', 'aac', file]);
  return file;
}

// Shares files or a folder through a tracker on this computer. Gives the magnet link.
async function share(what, port) {
  const tracker = new Server({ udp: false, ws: false, http: true });
  await new Promise(r => tracker.listen(port, '127.0.0.1', r));
  const announce = [`http://127.0.0.1:${port}/announce`],
    client = new WebTorrent({ dht: false, lsd: false });
  const torrent = await new Promise(r => client.seed(what, { announce }, r));
  const uri = `magnet:?xt=urn:btih:${torrent.infoHash}&dn=Test&tr=${encodeURIComponent(announce[0])}`;
  return {
    client,
    torrent,
    uri,
    hash: torrent.infoHash,
    close: () => {
      client.destroy();
      tracker.close();
    },
  };
}

// Introduces the two pages to each other, like the public PeerJS server does.
function introduce(port) {
  const web = http.createServer((req, res) => {
    // a page without a name of its own asks for one
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*' });
    res.end(Math.random().toString(36).slice(2));
  });
  const people = new Map(),
    tell = (to, x) => to.send(JSON.stringify(x));
  new WebSocket.Server({ server: web }).on('connection', (socket, req) => {
    const id = new URL(req.url, 'http://x').searchParams.get('id');
    if (people.has(id)) return tell(socket, { type: 'ID-TAKEN', payload: { msg: 'taken' } });
    people.set(id, socket);
    socket.on('close', () => people.delete(id));
    socket.on('message', raw => {
      const m = JSON.parse(raw),
        to = people.get(m.dst);
      if (to) tell(to, { ...m, src: id });
      else if (m.dst) tell(socket, { type: 'EXPIRE', src: m.dst });
    });
    tell(socket, { type: 'OPEN' });
  });
  web.listen(port, '127.0.0.1');
}

// The page keeps its insides to itself, so the test's own copy gets a way in: page.inside() is evaluate() with everything in reach.
// The browser needs LocalNetworkAccessChecks off, as it takes a changed page for one from elsewhere.
async function wayIn(page, url) {
  await page.route(url, async r => {
    const got = await r.fetch(),
      html = await got.text(),
      end = html.lastIndexOf('}\n</script>');
    const body = `${html.slice(0, end)};window.look2=(f,a)=>eval('('+f+')')(a);${html.slice(end)}`;
    await r.fulfill({ response: got, body });
  });
  page.inside = (f, a) => page.evaluate(([f, a]) => window.look2(f, a), [String(f), a]);
}

// One Movie Date engine with its own folder, so several can run side by side.
class Engine {
  constructor(port, env = {}, dir = temp()) {
    Object.assign(this, { port, env, dir, log: '' });
  }
  get url() {
    return `http://localhost:${this.port}/`;
  }
  async start() {
    const own = { PORT: this.port, NO_OPEN: '1', NO_UPDATES: '1', MOVIEDATE_TRACKERS: '', MOVIEDATE_FFMPEG: FFMPEG };
    const places = {
      MOVIEDATE_DIR: this.dir + '/movies',
      MOVIEDATE_CONF: this.dir + '/settings.json',
      MOVIEDATE_DOWNLOADS: this.dir,
    };
    const env = { ...process.env, ...own, ...places, ...this.env };
    this.process = spawn(process.execPath, [path.join(__dirname, '../dist/helper.cjs')], { env });
    process.on('exit', () => this.process.kill()); // also when a test fails halfway
    for (const out of ['stdout', 'stderr'])
      this.process[out].on('data', d => {
        this.log += d;
        if (process.env.LOG) process.stderr.write(d);
      });
    if (!(await until(() => this.get('hello'), 20))) throw Error('The engine didn’t start: ' + this.log);
    return this;
  }
  async stop(signal = 'SIGTERM') {
    const gone = new Promise(r => this.process.once('exit', r));
    this.process.kill(signal);
    await gone;
  }
  async get(where) {
    return (await fetch(this.url + where)).json();
  }
  async post(where, body = {}) {
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    const r = await fetch(this.url + where, { method: 'POST', body: data, headers: { 'x-movie-date': '1' } });
    return r.json();
  }
}

module.exports = { nap, ok, until, temp, makeFilm, share, introduce, wayIn, Engine };
