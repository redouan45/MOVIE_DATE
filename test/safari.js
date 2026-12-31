// Opens the saved test film in WebKit, the engine Safari uses, and checks that it really plays.
const { webkit } = require('playwright'),
  { spawn } = require('child_process'),
  os = require('os'),
  A = '/Applications/Movie Date.app/Contents/';
const nap = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  if (process.argv[2] === 'link') {
    const g = await (await webkit.launch()).newPage();
    g.on('pageerror', e => console.log('page error', e.message));
    await g.goto('http://localhost:8798/#link');
    await nap(200000);
    return process.exit();
  }
  const p = spawn(A + 'MacOS/node', [A + 'Resources/app/helper.cjs'], {
    env: {
      ...process.env,
      NO_OPEN: '1',
      PORT: '8798',
      MOVIEDATE_FFMPEG: A + 'MacOS/ffmpeg',
      MOVIEDATE_LIBRARY: os.homedir() + '/Movies/cashed_movies',
    },
    stdio: 'ignore',
  });
  for (let i = 0; i < 80; i++) {
    if (
      await fetch('http://127.0.0.1:8798/hello').then(
        r => r.ok,
        () => false,
      )
    )
      break;
    await nap(500);
  }
  const b = await webkit.launch(),
    g = await b.newPage();
  g.on('pageerror', e => console.log('page error', e.message));
  await g.goto('http://localhost:8798/');
  let good = 1;
  try {
    await g.locator('#movies .card button').first().click({ timeout: 20000 });
    await g.locator('#ibtns').getByText('Watch', { exact: true }).click({ timeout: 20000 });
    await g.waitForFunction('v.readyState >= 2', null, { timeout: 30000 });
    await g.click('#big');
    await nap(5000);
    const x = await g.evaluate('[v.currentTime, v.videoWidth, v.paused]');
    console.log('webkit', b.version(), 'time, width, paused:', x);
    good = x[0] > 2 && x[1] > 0 && !x[2] ? 0 : 1;
  } catch (e) {
    console.log(
      e.message.slice(0, 300),
      await g.evaluate(
        "[document.querySelector('#note')?.textContent, document.querySelector('#load')?.textContent, !!window.MediaSource]",
      ),
    );
  }
  await b.close();
  p.kill();
  process.exit(good);
})();
