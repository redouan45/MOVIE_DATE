// Movie Date's own window on Windows, together with a second person in Edge, over the real internet introduction server.
// node test/window.js <install folder>
const { chromium } = require('playwright'),
  { execFileSync, spawn } = require('child_process'),
  fs = require('fs'),
  os = require('os'),
  path = require('path');
const W = require('webtorrent'),
  { Server } = require('bittorrent-tracker'),
  D = process.argv[2],
  EXE = path.join(D, 'Movie Date.exe'),
  nap = ms => new Promise(r => setTimeout(r, ms));
const ok = (n, x, more = '') => {
  console.log(x ? 'PASS' : 'FAIL', n, more);
  if (!x) process.exitCode = 1;
};
const ps = s =>
  execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `Add-Type 'using System;using System.Text;using System.Runtime.InteropServices;public class U{[StructLayout(LayoutKind.Sequential)]public struct R{public int l,t,r,b;}[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr FindWindow(string c,string t);[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out R r);[DllImport("user32.dll")]public static extern bool IsWindowVisible(IntPtr h);[DllImport("user32.dll")]public static extern bool PostMessage(IntPtr h,uint m,IntPtr a,IntPtr b);[DllImport("user32.dll")]public static extern bool SetWindowPos(IntPtr h,IntPtr i,int x,int y,int w,int g,uint f);[DllImport("user32.dll")]public static extern int GetSystemMetrics(int i);}'; $h=[U]::FindWindow('MovieDateWindow',[NullString]::Value); ${s}`,
  ])
    .toString()
    .trim();
const rect = () => {
  const x = ps(
    `$r=New-Object U+R; [void][U]::GetWindowRect($h,[ref]$r); "$($h -ne 0 -and [U]::IsWindowVisible($h)) $($r.l) $($r.t) $($r.r) $($r.b) $([U]::GetSystemMetrics(0)) $([U]::GetSystemMetrics(1))"`,
  ).split(' ');
  return { shown: x[0] === 'True', box: x.slice(1, 5).map(Number), screen: x.slice(5).map(Number) };
};
const until = async (f, s = 30) => {
  for (let i = 0; i < s * 2; i++) {
    try {
      const x = await f();
      if (x) return x;
    } catch {}
    await nap(500);
  }
  return false;
};
const start = () =>
  spawn(EXE, [], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, MOVIEDATE_WINDOW_ARGS: '--remote-debugging-port=9333' },
  }).unref();
let why = '';
const inside = async () => {
  const b = await until(
    () =>
      chromium.connectOverCDP('http://127.0.0.1:9333').catch(e => {
        why = e.message;
        return false;
      }),
    40,
  );
  if (!b) {
    console.log('cannot attach:', why.slice(0, 500));
    return false;
  }
  const p = await until(
    () =>
      b
        .contexts()
        .flatMap(c => c.pages())
        .find(p => p.url().startsWith('http://localhost:8798')),
    20,
  );
  if (!p)
    console.log(
      'pages:',
      b
        .contexts()
        .flatMap(c => c.pages())
        .map(p => p.url()),
    );
  return p;
};
const hi = g => g.evaluate("document.querySelector('#status').textContent"),
  there = g => g.evaluate("document.querySelector('#status').classList.contains('on')"),
  here = g => until(() => there(g), 60);
(async () => {
  start();
  let A = await inside();
  if (!A) {
    await nap(1000);
    console.log(fs.readFileSync(path.join(os.homedir(), '.movie-date', 'log.txt'), 'latin1').slice(-800));
    console.log(
      ps(
        "Get-Process msedge*,'Movie Date' -ErrorAction SilentlyContinue | Select-Object -First 6 Name,MainWindowTitle | Out-String",
      ),
    );
    console.log(
      ps(
        '(Get-CimInstance Win32_Process -Filter "Name=\'msedgewebview2.exe\'" | Select-Object -First 1).CommandLine; Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object LocalPort -in 9333,8798 | Out-String',
      ),
    );
  }
  ok('opens its own window', !!A && rect().shown, JSON.stringify(rect()));
  A.on('pageerror', e => console.log('page error', e.message));
  console.log(await A.evaluate('navigator.userAgent'));
  const two = path.join(os.tmpdir(), 'two'),
    H = spawn(path.join(D, 'app/node.exe'), [path.join(D, 'app/helper.cjs')], {
      env: {
        ...process.env,
        PORT: '8811',
        NO_OPEN: '1',
        MOVIEDATE_DIR: two + '/m',
        MOVIEDATE_CONF: two + '.json',
        MOVIEDATE_FFMPEG: path.join(D, 'app/ffmpeg.exe'),
      },
      stdio: 'ignore',
    });
  await nap(3000);
  const E = await chromium.launch({ channel: 'msedge', args: ['--autoplay-policy=no-user-gesture-required'] }),
    B = await E.newPage();
  await B.goto('http://localhost:8811/');
  await A.fill('#name', 'Redouan');
  await A.click('#open');
  await nap(500);
  const code = await A.innerText('#bigcode');
  await A.click('#goin');
  await B.fill('#name', 'Lina');
  await B.fill('#code', code);
  await B.click('#join');
  ok('two people meet', (await here(A)) && (await here(B)), await hi(A));
  const film = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'w-')), 'Window Film 2026.mkv');
  execFileSync(path.join(D, 'app/ffmpeg.exe'), [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=1280x720:r=24:d=120',
    '-f',
    'lavfi',
    '-i',
    'sine=d=120',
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
  const s = new Server({ udp: false, ws: false, http: true });
  await new Promise(r => s.listen(9201, '127.0.0.1', r));
  const c = new W({ dht: false, lsd: false }),
    t = await new Promise(r => c.seed(film, { announce: ['http://127.0.0.1:9201/announce'] }, r));
  // a magnet link clicked elsewhere arrives in the window that's already open
  spawn(EXE, [`magnet:?xt=urn:btih:${t.infoHash}&dn=Film&tr=${encodeURIComponent('http://127.0.0.1:9201/announce')}`], {
    stdio: 'ignore',
  });
  ok('a magnet link opens in the same window', await until(() => A.locator('#ibtns .main').isVisible(), 40));
  await A.click('#ibtns .main');
  await nap(800);
  await B.click('#inv button');
  for (const g of [A, B]) await g.waitForFunction('v.readyState >= 2', null, { timeout: 60000 });
  await B.click('#big');
  await nap(8000); // the other person starts it
  const now = await Promise.all(
      [A, B].map(g => g.evaluate('[v.currentTime, Date.now() / 1000, v.paused, v.videoWidth]')),
    ),
    drift = Math.round((now[0][0] - now[0][1] - (now[1][0] - now[1][1])) * 1000);
  ok(
    'plays in sync, started by the other person',
    !now[0][2] && !now[1][2] && now[0][0] > 3 && now[0][3] > 0 && Math.abs(drift) < 150,
    `drift ${drift} ms at ${now[0][0].toFixed(1)} s`,
  );
  const F = '(document.fullscreenElement ? 1 : 0)';
  await A.mouse.move(300, 300);
  await A.click('#full');
  await nap(1500);
  let r = rect();
  ok(
    'full screen covers the screen',
    (await A.evaluate(F)) && r.box[0] <= 0 && r.box[1] <= 0 && r.box[2] >= r.screen[0] && r.box[3] >= r.screen[1],
    JSON.stringify(r),
  );
  await A.evaluate('document.exitFullscreen()');
  await nap(1500);
  r = rect();
  ok('and goes back', r.box[2] - r.box[0] < r.screen[0] || r.box[3] - r.box[1] < r.screen[1], JSON.stringify(r));
  ps('[void][U]::SetWindowPos($h,[IntPtr]::Zero,40,30,820,600,4)');
  await nap(500);
  ps('[void][U]::PostMessage($h,0x10,[IntPtr]::Zero,[IntPtr]::Zero)');
  const shut = Date.now();
  ok(
    'closing the window tells the other person',
    await until(async () => !(await there(B)), 8),
    `${((Date.now() - shut) / 1000).toFixed(1)} s, movie paused there: ${await B.evaluate('v.paused')}`,
  );
  ok('window is gone', !rect().shown);
  ok(
    'its web engine ends too',
    await until(
      () =>
        fetch('http://127.0.0.1:9333/json/version').then(
          () => false,
          () => true,
        ),
      20,
    ),
  );
  ok('still running in the tray', (await fetch('http://127.0.0.1:8798/hello')).ok);
  start();
  A = await inside();
  ok('opens again, straight into the room', !!A && (await here(A)) && (await here(B)));
  r = rect();
  ok('same size and place', Math.abs(r.box[0] - 40) < 12 && Math.abs(r.box[2] - 860) < 12, JSON.stringify(r));
  ok(
    'remembers the movie',
    /Window Film/.test(await A.evaluate("document.querySelector('#homev').textContent")) ||
      /Window Film/.test(await A.evaluate('document.body.innerText')),
  );
  start();
  await nap(2000);
  ok('opening twice keeps one window', ps("(Get-Process 'Movie Date').Count") === '1');
  const C = await (await E.newContext()).newPage();
  await C.goto('http://localhost:8798/');
  ok('a browser tab can take over', await here(C), await hi(C));
  ok('and the window steps back', await until(async () => /somewhere else/.test(await A.innerText('#pairmsg')), 20));
  await A.click('#pairmsg button');
  ok('and takes it back', await here(A));
  ok('the tab steps back', await until(async () => /somewhere else/.test(await C.innerText('#pairmsg')), 20));
  await fetch('http://127.0.0.1:8798/plan', {
    method: 'POST',
    headers: { 'x-movie-date': '1' },
    body: JSON.stringify({ uri: t.magnetURI, i: 0, on: false }),
  });
  await E.close();
  H.kill();
  process.exit();
})().catch(e => {
  console.log('FAIL', e.message.slice(0, 900));
  process.exit(1);
});
