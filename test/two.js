// Two people watching together, on one computer: two engines and two pages, with a home-made film.
// npm run build, then: node test/two.js
const path = require('path');
const { chromium } = require('playwright');
const { nap, ok, until, temp, makeFilm, share, introduce, Engine } = require('./kit');

const FLAGS = ['--autoplay-policy=no-user-gesture-required', '--disable-features=WebRtcHideLocalIpsWithMdns'];
const MEET = { host: '127.0.0.1', port: 9300, path: '/', secure: false, config: { iceServers: [] } };
const text = (page, id) => page.evaluate(id => document.getElementById(id).textContent, id);
const connected = page => page.evaluate(() => document.getElementById('status').classList.contains('on'));
const film = page =>
  page.evaluate(() => ({ at: v.currentTime, now: Date.now() / 1000, paused: v.paused, wide: v.videoWidth }));

async function apart(a, b) {
  // how far the two pictures are from each other, in milliseconds
  const [x, y] = await Promise.all([film(a), film(b)]);
  return Math.round((x.at - x.now - (y.at - y.now)) * 1000);
}

(async () => {
  introduce(MEET.port);
  const seed = await share(makeFilm(path.join(temp(), 'Test Film 2026.mkv'), { seconds: 150, rate: 6 }), 9301);
  const [one, two] = await Promise.all([new Engine(8821).start(), new Engine(8822).start()]);
  const browser = await chromium.launch({ args: FLAGS }),
    errors = [];
  const visit = async engine => {
    const page = await (await browser.newContext({ viewport: { width: 1100, height: 700 } })).newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(x => {
      window.PEER_CONFIG = x;
    }, MEET);
    await page.goto(engine.url);
    return page;
  };

  const a = await visit(one);
  let b = await visit(two);
  await a.fill('#name', 'Ann');
  await a.click('#open');
  const code = await until(() => text(a, 'bigcode'));
  await a.click('#goin');
  await b.fill('#name', 'Ben');
  await b.fill('#code', code);
  await b.click('#join');
  ok('two people meet', await until(async () => (await connected(a)) && (await connected(b))), await text(a, 'status'));

  await a.fill('#magnet', seed.uri);
  await a.click('#mform button');
  await a.click('#ibtns .main', { timeout: 30000 });
  await b.click('#inv button', { timeout: 30000 });
  const loaded = page => page.waitForFunction(() => v.readyState >= 3, null, { timeout: 60000 });
  await Promise.all([loaded(a), loaded(b)]);
  await b.click('#big');
  await nap(6000);
  let x = await film(a),
    gap = await apart(a, b);
  ok(
    'plays in sync, started by the other person',
    !x.paused && x.at > 3 && x.wide > 0 && Math.abs(gap) < 150,
    `${gap} ms apart`,
  );

  await a.evaluate(() => document.getElementById('fwd').click());
  await nap(5000);
  gap = await apart(a, b);
  ok('skipping moves both', (await film(b)).at > x.at + 10 && Math.abs(gap) < 200, `${gap} ms apart`);

  await b.evaluate(() => document.getElementById('play').click());
  ok('pausing pauses both', await until(async () => (await film(a)).paused && (await film(b)).paused, 5));
  gap = Math.abs((await film(a)).at - (await film(b)).at);
  ok('at the same picture', gap < 0.1, `${Math.round(gap * 1000)} ms apart`);

  const middle = () => {
    const [x, y] = ['stage', 'big'].map(id => document.getElementById(id).getBoundingClientRect());
    return [x.x + x.width / 2 - y.x - y.width / 2, x.y + x.height / 2 - y.y - y.height / 2].map(Math.round).join();
  };
  ok('the big play button is in the middle', (await a.evaluate(middle)) === '0,0', await a.evaluate(middle));
  await a.click('#full');
  await nap(600);
  const whole = () => document.fullscreenElement === stage && stage.clientWidth === innerWidth;
  ok('full screen covers it all', (await a.evaluate(whole)) && (await a.evaluate(middle)) === '0,0');
  ok('with reactions and chat on a computer', (await a.isVisible('#emo')) && (await a.isVisible('#msg')));
  await a.evaluate(() => document.exitFullscreen());
  await nap(600);

  await a.fill('#msg', 'Hello there');
  await a.press('#msg', 'Enter');
  ok('chat arrives', await until(async () => /Hello there/.test(await text(b, 'log')), 5));

  // Two cats from here (a tap, then a hold), one from there with its key.
  const cats = page =>
    page.evaluate(() =>
      [...document.querySelectorAll('.fly:has(.cat)')].map(f => f.className + ':' + f.textContent).join(),
    );
  const cat = a.locator('#emo [data-x="cat"]');
  await cat.click();
  await cat.click({ delay: 600 });
  ok('the cat arrives, small and big', await until(async () => (await cats(b)) === 'fly:Ann,fly big:Ann', 2));
  await until(async () => !(await cats(a)) && !(await cats(b)), 6);
  await b.evaluate(() => document.activeElement.blur());
  await b.keyboard.press('9');
  ok('and by its key', await until(async () => (await cats(a)) === 'fly:Ben', 2));

  // One side's film stops arriving: both wait, then both carry on.
  await a.evaluate(() => document.getElementById('play').click());
  await until(async () => !(await film(b)).paused, 5);
  await b.evaluate(() => {
    const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'readyState').get;
    let short = true;
    Object.defineProperty(v, 'readyState', {
      get() {
        return short ? 2 : real.call(this);
      },
    });
    setTimeout(() => {
      short = false;
    }, 6000);
  });
  ok('when one side runs out, both wait', await until(async () => (await film(a)).paused && (await film(b)).paused, 6));
  ok('then both carry on', await until(async () => !(await film(a)).paused && !(await film(b)).paused, 30));
  await nap(3000);
  gap = await apart(a, b);
  ok('still in sync', Math.abs(gap) < 200, `${gap} ms apart`);

  await b.context().close();
  ok(
    'when someone leaves, the other pauses',
    await until(async () => !(await connected(a)) && (await film(a)).paused, 25),
  );
  b = await visit(two);
  ok('coming back reconnects by itself', await until(async () => (await connected(a)) && (await connected(b)), 60));
  ok('and remembers the film', await until(async () => /Test Film/.test(await text(b, 'nowbox')), 10));

  ok('no errors on the pages', !errors.length, errors.join(' | '));
  await browser.close();
  await Promise.all([one.stop(), two.stop()]);
  process.exit();
})().catch(e => {
  console.log('FAIL', e.stack);
  process.exit(1);
});
