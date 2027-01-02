// How much work is it to play a 1080p movie? Only measures; nothing here passes or fails.
//   node test/bench.js clips <film> <folder>   makes a minute of the film in each encoding
//   node test/bench.js run <folder>            plays them and writes bench.json
// Choices: APP=folder with node, helper.cjs and ffmpeg (otherwise dist/), WINDOW="Movie Date.exe" for the app's own window,
// BROWSER=chrome|msedge|webkit|chromium|safari (the real one, on a Mac), ONLY=names, TIMES=3, MINUTES=4 or 20, WATCH=20 (seconds), PHONE=1, BUSY=1 to keep the computer busy as a check.
const { execFileSync, spawn, spawnSync } = require('child_process');
const fs = require('fs'),
  http = require('http'),
  os = require('os'),
  path = require('path');
const { nap, until, temp, share, wayIn } = require('./kit');

const [, , what, one, two] = process.argv,
  env = process.env,
  win = process.platform === 'win32';
const x264 = (...a) => ['-c:v', 'libx264', '-preset', 'medium', ...a],
  x265 = (...a) => ['-c:v', 'libx265', '-preset', 'fast', '-x265-params', 'log-level=error', ...a],
  rate = n => ['-b:v', `${n}M`, '-maxrate', `${n * 1.5}M`, '-bufsize', `${n * 2}M`],
  surround = (name, kbit) => ['-c:a', name, '-strict', '-2', '-ac', '6', '-b:a', `${kbit}k`],
  opus = ['-c:a', 'libopus', '-b:a', '160k'];
const CLIPS = {
  'h264-aac': [...x264('-pix_fmt', 'yuv420p'), ...rate(8), '-c:a', 'aac', '-b:a', '192k'],
  'h264-eac3': [...x264('-pix_fmt', 'yuv420p'), ...rate(8), ...surround('eac3', 640)],
  'h264-dts-30': [...x264('-pix_fmt', 'yuv420p'), ...rate(30), ...surround('dca', 1509)],
  'hevc-8bit': [...x265('-pix_fmt', 'yuv420p'), ...rate(4), ...surround('eac3', 640)],
  'hevc-10bit': [...x265('-pix_fmt', 'yuv420p10le'), ...rate(4), ...surround('eac3', 640)],
  'h264-10bit': [...x264('-pix_fmt', 'yuv420p10le'), ...rate(6), '-c:a', 'aac', '-b:a', '192k'],
  vp9: ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '6', '-row-mt', '1', ...rate(4), ...opus],
  av1: ['-c:v', 'libsvtav1', '-preset', '9', '-pix_fmt', 'yuv420p', '-b:v', '3M', ...opus],
};
const quiet = ['-hide_banner', '-loglevel', 'error', '-y'];

// The film is wider than a screen, so its sides are cut off to fill all 1080 lines.
function clips(film, folder) {
  fs.mkdirSync(folder, { recursive: true });
  for (const [name, how] of Object.entries(CLIPS)) {
    const to = path.join(folder, name + '.mkv'),
      look = ['-vf', 'crop=ih*16/9:ih,scale=1920:1080:flags=lanczos,setsar=1', '-g', '48'];
    if (!fs.existsSync(to)) {
      execFileSync('ffmpeg', [...quiet, '-ss', '300', '-t', '60', '-i', film, ...look, ...how, to + '.part.mkv']);
      fs.renameSync(to + '.part.mkv', to);
    }
    console.log(name, describe('ffmpeg', to), (fs.statSync(to).size / 1e6).toFixed(0) + ' MB');
  }
}
function describe(ff, file) {
  const x = spawnSync(ff, ['-hide_banner', '-i', file]).stderr.toString(),
    dur = /Duration: (\S+),/.exec(x)[1],
    video = /Video: (.*?), (?:[^,]*, )*?(\d+x\d+)/.exec(x),
    sound = /Audio: (\w+)/.exec(x)[1];
  if (video[2] !== '1920x1080' || !/^00:(0[14]|20):0/.test(dur)) throw Error(`${file} is not what it should be: ${x}`);
  return [dur, video[1], video[2], sound].join(' ');
}

// ---------- what each program uses: processor seconds and memory, looked up once a second
const KIND = [
  ['engine', p => p.id === engineId],
  ['converter', p => /ffmpeg/i.test(p.name)],
  ['page', p => /webview2|msedge|chrom|playwright|webkit/i.test(p.name)],
];
let engineId = 0,
  reader = null;
const seen = new Map();
function note(list) {
  for (const p of list) {
    const kind = (KIND.find(k => k[1](p)) || [])[0];
    if (kind) seen.set(p.id, { kind, secs: p.secs, mb: p.mb, at: Date.now() });
  }
}
const clock = s => s.split(/[-:]/).reduce((a, x) => a * 60 + +x, 0);
function look() {
  if (win) return; // arrives by itself
  if (process.platform === 'linux') {
    const list = [];
    for (const id of fs.readdirSync('/proc').filter(x => +x))
      try {
        const s = fs.readFileSync(`/proc/${id}/stat`, 'utf8'),
          f = s.slice(s.lastIndexOf(')') + 2).split(' ');
        const name = fs.readlinkSync(`/proc/${id}/exe`);
        list.push({ id: +id, name, secs: (+f[11] + +f[12]) / 100, mb: (f[21] * 4096) / 1e6 });
      } catch {}
    return note(list);
  }
  const out = execFileSync('ps', ['-axo', 'pid=,time=,rss=,comm='], { maxBuffer: 1e8 }).toString();
  note(
    out
      .trim()
      .split('\n')
      .map(l => /^\s*(\d+)\s+(\S+)\s+(\d+)\s+(.*)/.exec(l))
      .filter(Boolean)
      .map(m => ({ id: +m[1], secs: clock(m[2]), mb: (m[3] * 1024) / 1e6, name: m[4] })),
  );
}
function startLooking() {
  if (!win) return setInterval(look, 1000);
  const loop =
    'while($true){foreach($p in Get-Process node,ffmpeg,msedge*,chrome -ErrorAction SilentlyContinue){if($p.CPU -ne $null){"$($p.Id)|$($p.CPU.ToString([cultureinfo]::InvariantCulture))|$($p.WorkingSet64)|$($p.Name)"}};\'.\';Start-Sleep -Milliseconds 900}';
  reader = spawn('powershell', ['-NoProfile', '-Command', loop]);
  let rest = '',
    list = [];
  reader.stdout.on('data', d => {
    const lines = (rest + d).split(/\r?\n/);
    rest = lines.pop();
    for (const l of lines) {
      if (l === '.') (note(list), (list = []));
      const [id, secs, bytes, name] = l.split('|');
      if (name) list.push({ id: +id, secs: +secs, mb: bytes / 1e6, name });
    }
  });
  process.on('exit', () => reader.kill());
}
function used() {
  look();
  const out = { engine: 0, converter: 0, page: 0 };
  for (const p of seen.values()) out[p.kind] += p.secs;
  return out;
}
const memory = kind =>
  Math.round([...seen.values()].filter(p => p.kind === kind && Date.now() - p.at < 4000).reduce((a, p) => a + p.mb, 0));

// ---------- the app
const APP = env.APP || path.join(__dirname, '../dist'),
  inApp = n => [n + '.exe', n].map(x => path.join(APP, x)).find(x => fs.existsSync(x)),
  FF = env.FFMPEG || inApp('ffmpeg') || 'ffmpeg',
  NODE = env.NODE || inApp('node') || process.execPath,
  PORT = 8798,
  HERE = `http://localhost:${PORT}/`,
  ENGINE = `http://127.0.0.1:${PORT}/`; // Node 18 looks for localhost elsewhere
const post = (to, x) =>
  fetch(ENGINE + to, { method: 'POST', body: JSON.stringify(x), headers: { 'x-movie-date': '1' } }).then(r => r.json());
const remember = () => post('memory', { us: { name: 'Ann', room: 'ABCDEFGHJK', partner: 'Ben', seat: 0 } });
const alive = () =>
  fetch(ENGINE + 'hello').then(
    r => r.ok,
    () => false,
  );
// The real Safari, through the remote control that comes with it. Offers the few things used here.
async function safari() {
  const d = spawn('safaridriver', ['-p', '8791'], { stdio: 'ignore' });
  process.on('exit', () => d.kill());
  const ask = async (to, x, method = 'POST') => {
    // one connection for each question, as it drops those that stay open
    const { value } = await new Promise((done, no) => {
      const body = x ? JSON.stringify(x) : '',
        headers = { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) };
      http
        .request({ host: '127.0.0.1', port: 8791, path: to, method, headers, agent: false }, r => {
          let t = '';
          r.on('data', d => (t += d)).on('end', () => {
            try {
              done(JSON.parse(t));
            } catch {
              no(Error('Safari answered: ' + t.slice(0, 200)));
            }
          });
        })
        .on('error', no)
        .end(body);
    });
    if (value?.error) throw Error(value.error + ': ' + value.message);
    return value;
  };
  if (!(await until(() => ask('/status', null, 'GET'), 40))) throw Error('Safari’s remote control didn’t start');
  const s = await ask('/session', { capabilities: { alwaysMatch: { browserName: 'Safari' } } }),
    at = '/session/' + s.sessionId;
  console.log('Safari', s.capabilities.browserVersion);
  await ask(at + '/window/rect', { x: 0, y: 0, width: 1920, height: 1080 });
  const evaluate = (f, a) =>
    ask(at + '/execute/sync', {
      script: typeof f === 'string' ? `return (${f})` : `return (${f})(arguments[0])`,
      args: [a ?? null],
    });
  return {
    evaluate,
    inside: (f, a) => evaluate(`look2(${JSON.stringify(String(f))}, ${JSON.stringify(a ?? null)})`),
    goto: url => ask(at + '/url', { url }),
    on() {},
    close: () => ask(at, null, 'DELETE'),
  };
}
// The same way in as in kit.js, but put into a copy of the page
function opened(from) {
  const to = tidy();
  for (const f of fs.readdirSync(from))
    if (/\.(cjs|html|js|json)$/.test(f)) fs.copyFileSync(path.join(from, f), path.join(to, f));
  const page = path.join(to, 'index.html'),
    html = fs
      .readFileSync(page, 'utf8')
      .replace('<head>', "<head><script>window.PEER_CONFIG={host:'127.0.0.1',port:9,secure:false}</script>"),
    end = html.lastIndexOf('}\n</script>');
  fs.writeFileSync(page, `${html.slice(0, end)};window.look2=(f,a)=>eval('('+f+')')(a);${html.slice(end)}`);
  return to;
}
const film =
  '<video muted autoplay playsinline src="http://127.0.0.1:8790/f.mp4" style="width:100vw;height:100vh"></video>';
async function open() {
  const pw = require('playwright');
  let page, shut;
  if (env.WINDOW) {
    const args =
      '--remote-debugging-port=9333 --autoplay-policy=no-user-gesture-required --disable-features=LocalNetworkAccessChecks';
    const app = spawn(env.WINDOW, [], { stdio: 'ignore', env: { ...env, MOVIEDATE_WINDOW_ARGS: args } });
    const b = await until(() => pw.chromium.connectOverCDP('http://127.0.0.1:9333'), 60);
    if (!b) throw Error('The app’s window didn’t open');
    page = await until(
      () =>
        b
          .contexts()[0]
          .pages()
          .find(p => p.url().startsWith('http://localhost')),
      30,
    );
    engineId = +execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      '(Get-Process node | Where-Object { $_.Path -like "*Movie Date*" }).Id',
    ]);
    shut = () => app.kill();
  } else {
    const d = tidy(),
      own = { PORT, NO_OPEN: '1', NO_UPDATES: '1', MOVIEDATE_TRACKERS: '', MOVIEDATE_FFMPEG: FF },
      places = {
        MOVIEDATE_DIR: d + '/m',
        MOVIEDATE_CONF: d + '/s.json',
        MOVIEDATE_DOWNLOADS: d,
        MOVIEDATE_LIBRARY: d + '/l',
      };
    const phone = env.PHONE ? { MOVIEDATE_PHONE: '1' } : {};
    const e = spawn(
      NODE,
      [path.join(env.BROWSER === 'safari' ? opened(env.HELPER || APP) : env.HELPER || APP, 'helper.cjs')],
      {
        stdio: ['ignore', 'ignore', 'inherit'],
        env: { ...env, ...own, ...places, ...phone },
      },
    );
    process.on('exit', () => e.kill());
    engineId = e.pid;
    if (!(await until(alive, 30))) throw Error('The engine didn’t start');
    if (env.BROWSER === 'safari') {
      const page = await safari();
      await remember();
      await page.goto(HERE);
      return { page, shut: page.close };
    }
    const which = env.BROWSER || 'chromium',
      args = ['--autoplay-policy=no-user-gesture-required', '--disable-features=LocalNetworkAccessChecks'];
    const b =
      which === 'webkit'
        ? await pw.webkit.launch({ headless: !env.SHOW })
        : await pw.chromium.launch({
            headless: !env.SHOW,
            args,
            ...(which !== 'chromium' && { channel: which }),
          });
    page = await b.newPage({ viewport: { width: 1920, height: 1080 } });
    shut = () => b.close();
  }
  await remember();
  await page.addInitScript("window.PEER_CONFIG={host:'127.0.0.1',port:9,secure:false}");
  await wayIn(page, HERE);
  // The app's own window refuses other addresses, so these two pages without Movie Date pretend to be one of its own.
  const bare = x => r => r.fulfill({ contentType: 'text/html', body: `<body style="margin:0;background:#000">${x}` });
  await page.route(HERE + 'alone', bare(film));
  await page.route(HERE + 'empty', bare(''));
  await page.goto(HERE);
  return { page, shut };
}

// ---------- measuring
const SECONDS = +env.WATCH || 20;
// Watches the video for a while: pictures, stops, and what every program used meanwhile.
async function watch(ask) {
  await ask(() => {
    const v = document.querySelector('video');
    window.stops = 0;
    v.onwaiting = () => window.stops++;
    // a second way to count: every picture that reached the screen
    window.shown = 0;
    const one = () => (window.shown++, v.requestVideoFrameCallback(one));
    v.requestVideoFrameCallback?.(one);
  });
  const look = () =>
      ask(() => {
        const v = document.querySelector('video'),
          q = v.getVideoPlaybackQuality();
        return {
          at: v.currentTime,
          all: q.totalVideoFrames,
          dropped: q.droppedVideoFrames,
          stops: window.stops,
          shown: window.shown,
        };
      }),
    a = await look(),
    u = used(),
    t = Date.now(),
    growth = [],
    most = { engine: 0, converter: 0, page: 0 };
  while (Date.now() - t < SECONDS * 1000) {
    await nap(1000);
    for (const k in most) most[k] = Math.max(most[k], memory(k));
    if (growth.length < (Date.now() - t) / 5000) growth.push(memory('page'));
  }
  const b = await look(),
    w = used(),
    secs = (Date.now() - t) / 1000;
  const cpu = Object.fromEntries(Object.keys(u).map(k => [k, +(((w[k] - u[k]) / secs) * 100).toFixed(1)]));
  return {
    growth, // the page's memory every 5 seconds
    converter: memory('converter') > 0, // still there, so it waits for the movie to be watched
    pictures: b.all - a.all,
    // pictures that never came count too: the film has 24 a second
    // The browser sometimes calls pictures dropped that did reach the screen, so the better of both counts is used.
    missed: +(
      100 *
      (1 - Math.min(1, Math.max(b.all - a.all - (b.dropped - a.dropped), b.shown - a.shown) / (24 * secs)))
    ).toFixed(1),
    dropped: b.dropped - a.dropped,
    shown: b.shown - a.shown,
    stops: b.stops - a.stops,
    behind: +(secs - (b.at - a.at)).toFixed(2),
    cpu,
    mb: most,
  };
}
// Everything that could keep a film from playing
const standing = page =>
  page.inside(() => {
    const ranges = [...Array(v.buffered.length)].map((_, i) => [v.buffered.start(i), v.buffered.end(i)]),
      look = { view, wide: v.getBoundingClientRect().width, hidden: document.hidden, seen: document.visibilityState },
      words = { note: $('note').textContent, load: $('load').textContent, status: $('status').textContent },
      video = { at: v.currentTime, paused: v.paused, muted: v.muted, state: v.readyState, width: v.videoWidth },
      more = { error: v.error?.message, ranges, seeking: v.seeking, dur: v.duration, rate: v.playbackRate };
    const app = {
      tap: !$('tap').hidden,
      held,
      S,
      mine: S.by === me,
      ms: ms?.readyState,
      converting: torrent?.converting,
    };
    return JSON.stringify({ ...look, ...words, ...video, ...more, ...app, now: Date.now() });
  });
async function inMovieDate(page, { uri, torrent }) {
  await page.inside(m => {
    setView('home');
    stopTorrent();
    pack = null;
    chosen = -1;
    ready = false;
    document.querySelector('#magnet').value = m;
    document.querySelector('#mform button').click();
  }, uri);
  if (!(await until(() => page.inside(() => view === 'info' && !!document.querySelector('#ibtns .main')), 60)))
    throw Error('The movie’s page didn’t open');
  const since = Date.now(),
    wait = async (f, a) => {
      for (const s = Date.now(); Date.now() - s < 60000; await nap(25)) if (await page.inside(f, a)) return true;
      throw Error('It didn’t play: ' + (await standing(page)));
    };
  await page.inside(() => document.querySelector('#ibtns .main').click());
  await wait(() => ready && v.readyState >= 2);
  await page.inside(() => {
    v.muted = true;
    commit(true, 0);
  });
  await wait(() => v.currentTime > 0.05);
  const first = Date.now() - since;
  const shown = () => page.inside(() => view === 'watch' && v.getBoundingClientRect().width > 300);
  if (!(await shown())) throw Error('The movie isn’t on the screen');
  await nap(4000);
  const how = await page.inside(() => (torrent.direct ? 'as it is' : torrent.converting ? 'converted' : 'repackaged')),
    before = torrent.uploaded,
    x = await watch(f => page.evaluate(f));
  if (x.missed > 50) console.log('standing still:', (x.why = await standing(page)));
  x.got = Math.round((torrent.uploaded - before) / 1e6); // megabytes that came in meanwhile
  const s = Date.now();
  await page.inside(() => commit(true, 180));
  let skip = 60000;
  try {
    await wait(() => v.currentTime > 180.02 && v.currentTime < 200 && !v.seeking);
    skip = Date.now() - s;
  } catch (e) {
    console.log('the skip failed:', e.message); // counts as a minute
  }
  // SKIPS=20: many more, to see whether one never finishes
  const skips = [];
  for (let i = 0; i < +env.SKIPS; i++) {
    const to = 40 + ((i * 397) % 1100),
      s = Date.now();
    await page.inside(t => commit(true, t), to);
    const good = await wait(t => v.currentTime > t + 0.3 && v.currentTime < t + 90 && !v.seeking, to).catch(e =>
      console.log(e.message),
    );
    skips.push(good ? Date.now() - s : 60000);
    await nap(1500);
  }
  if (skips.length) console.log('|skips', env.LABEL, skips.join(' '));
  return { how, first, skip, skips, ...x };
}
// The same film in the same browser, without Movie Date
async function plain(page, file) {
  const size = fs.statSync(file).size;
  const web = http.createServer((q, r) => {
    if (q.url === '/') return (r.setHeader('content-type', 'text/html'), r.end(film));
    const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''),
      from = m ? +m[1] : 0,
      to = m && m[2] ? +m[2] : size - 1;
    r.writeHead(m ? 206 : 200, {
      'content-type': 'video/mp4',
      'accept-ranges': 'bytes',
      'content-length': to - from + 1,
      ...(m && { 'content-range': `bytes ${from}-${to}/${size}` }),
    });
    fs.createReadStream(file, { start: from, end: to })
      .on('error', () => {})
      .pipe(r);
  });
  await new Promise(r => web.listen(8790, '127.0.0.1', r));
  try {
    await page.goto(env.BROWSER === 'safari' ? 'http://127.0.0.1:8790/' : HERE + 'alone');
    if (!(await until(() => page.evaluate(() => document.querySelector('video').currentTime > 0.5), 12))) return null;
    if (!(await page.evaluate(() => document.querySelector('video').videoWidth))) return null;
    await nap(4000);
    return await watch(f => page.evaluate(f));
  } finally {
    await page.goto(env.BROWSER === 'safari' ? 'about:blank' : HERE + 'empty');
    web.closeAllConnections?.();
    web.close();
  }
}
// The converter by itself, with the same words as in src/helper/video.js
function converting(file, picture) {
  const video = picture
    ? [
        ...['-c:v', 'libx264', '-preset', env.PHONE ? 'ultrafast' : 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p'],
        ...['-vf', `scale=-2:'min(${env.PHONE ? 720 : 1080},trunc(ih/2)*2)'`, '-g', '96'],
      ]
    : ['-c:v', 'copy'];
  const x = spawnSync(FF, [
      ...['-hide_banner', '-benchmark', '-t', picture ? '30' : '230', '-i', file, '-map', '0:v:0', '-map', '0:a:0'],
      ...[...video, '-c:a', 'aac', '-ac', '2', '-b:a', '192k', '-f', 'mp4'],
      ...['-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-y', os.devNull],
    ]).stderr.toString(),
    m = /utime=([\d.]+)s stime=([\d.]+)s rtime=([\d.]+)s[\s\S]*?maxrss=(\d+)/.exec(x);
  if (!m) return { error: x.slice(-300) };
  const secs = picture ? 30 : 230;
  return {
    speed: +(secs / m[3]).toFixed(1),
    cpu: +(((+m[1] + +m[2]) / secs) * 100).toFixed(1),
    mb: Math.round(m[4] / 1e3),
  };
}
// These films are large, so they don't stay behind.
function tidy() {
  const d = temp();
  process.on('exit', () => {
    try {
      fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
    } catch {}
  });
  return d;
}
const middle = (list, pick) => {
  const x = list.map(pick).sort((a, b) => a - b);
  return x[Math.floor(x.length / 2)];
};
const spread = (list, pick) => {
  const x = list.map(pick);
  return Math.round((100 * (Math.max(...x) - Math.min(...x))) / (middle(list, pick) || 1));
};
const add = c => c.engine + c.converter + c.page;

async function run(folder) {
  const names = (env.ONLY ? env.ONLY.split(',') : Object.keys(CLIPS)).filter(n =>
      fs.existsSync(path.join(folder, n + '.mkv')),
    ),
    d = tidy(),
    out = {
      what: env.LABEL || '',
      computer: `${os.cpus()[0]?.model || os.arch()}, ${os.cpus().length} cores, ${os.platform()} ${os.arch()}`,
      clips: {},
    };
  const films = {};
  for (const n of names) {
    const long = path.join(d, `Bench ${n} 2012.mkv`),
      mp4 = path.join(d, n + '.mp4'),
      from = path.join(folder, n + '.mkv');
    execFileSync(FF, [
      ...quiet,
      '-stream_loop',
      String((+env.MINUTES || 4) - 1),
      '-i',
      from,
      '-map',
      '0',
      '-c',
      'copy',
      long,
    ]);
    const tag = /hevc/.test(n) ? ['-tag:v', 'hvc1'] : [];
    execFileSync(FF, [
      ...quiet,
      '-i',
      from,
      ...['-c:v', 'copy', '-c:a', 'aac', '-ac', '2'],
      ...tag,
      '-movflags',
      '+faststart',
      mp4,
    ]);
    films[n] = { long, mp4, is: describe(FF, long), share: await share(long, 9300 + names.indexOf(n)) };
  }
  // like a 100 Mbit/s connection: the first time a film plays it's also downloading
  for (const f of Object.values(films)) f.share.client.throttleUpload(12.5e6);
  startLooking();
  const burn = env.BUSY ? os.cpus().flatMap(() => [0, 1].map(() => spawn(process.execPath, ['-e', 'for(;;);']))) : [];
  process.on('exit', () => burn.forEach(b => b.kill()));
  const { page, shut } = await open();
  page.on('pageerror', e => console.log('page error:', e.message));
  out.browser = await page.evaluate('navigator.userAgent');
  await nap(3000);
  out.start = { engine: memory('engine'), page: memory('page') };
  console.log(out.what, out.computer, out.browser);
  for (const n of names) {
    const c = (out.clips[n] = { is: films[n].is });
    try {
      c.plain = await plain(page, films[n].mp4);
      const times = [];
      for (let i = 0; i < (+env.TIMES || 3); i++) {
        await page.goto(HERE);
        // clicking before the page has started would leave the movie playing behind the home screen
        if (!(await until(() => page.inside(() => !$('app').hidden && view === 'home'), 40)))
          throw Error('The page didn’t start');
        await nap(1500);
        times.push(await inMovieDate(page, films[n].share));
      }
      c.runs = times;
      c.app = {
        how: times[0].how,
        first: middle(times, x => x.first),
        skip: middle(times, x => x.skip),
        missed: middle(times, x => x.missed),
        stops: Math.max(...times.map(x => x.stops)),
        got: times.map(x => x.got).join(' '),
        cpu: {
          engine: middle(times, x => x.cpu.engine),
          converter: middle(times, x => x.cpu.converter),
          page: middle(times, x => x.cpu.page),
        },
        mb: middle(times, x => x.mb.engine + x.mb.converter),
        spread: spread(times, x => add(x.cpu)),
      };
    } catch (e) {
      c.error = e.message.slice(0, 1200);
    }
    if (!env.QUICK) {
      await page.goto(env.BROWSER === 'safari' ? 'about:blank' : HERE + 'empty');
      await nap(1500);
      c.sound = converting(films[n].long, false);
      c.picture = converting(films[n].long, true);
    }
    console.log(n, JSON.stringify({ ...c, runs: undefined }));
    fs.writeFileSync(env.OUT || 'bench.json', JSON.stringify(out, null, 1));
  }
  if (!win) look();
  out.end = { engine: memory('engine'), page: memory('page') };
  if (env.PICTURE) await page.screenshot({ path: env.PICTURE });
  fs.writeFileSync(env.OUT || 'bench.json', JSON.stringify(out, null, 1));
  table(out);
  await shut();
  process.exit();
}
function table(out) {
  const p = x => (x ? `${x.missed}%` : 'can’t play'),
    rows = Object.entries(out.clips).map(([n, c]) =>
      c.app
        ? [
            ...[n, c.app.how, `${(c.app.first / 1000).toFixed(1)} s`, `${(c.app.skip / 1000).toFixed(1)} s`],
            ...[p(c.app), p(c.plain), c.app.stops, c.app.cpu.engine, c.app.cpu.converter, c.app.cpu.page],
            ...[
              c.plain ? c.plain.cpu.page : '',
              c.app.mb,
              c.sound?.speed,
              c.picture?.speed,
              `${c.app.spread}%`,
              c.app.got,
            ],
          ]
        : [n, c.error],
    ),
    head =
      'Clip|How|First picture|Skip|Missed|Missed without the app|Stops|Engine %|Converter %|Page %|Page % without the app|MB|Repackaging ×|Converting ×|Spread|Downloaded meanwhile, MB';
  const text = [
    `### ${out.what}: ${out.computer}`,
    `Engine memory: ${out.start.engine} MB at the start, ${out.end.engine} MB at the end. 100% is one processor core.`,
    '',
    `|${head}|`,
    `|${head.replace(/[^|]+/g, '-')}|`,
    ...rows.map(r => `|${r.join('|')}|`),
  ].join('\n');
  console.log(text);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, text + '\n');
}

if (what === 'clips') clips(one, two);
else
  run(one).catch(e => {
    console.log('The benchmark stopped:', e.stack);
    process.exit(1);
  });
