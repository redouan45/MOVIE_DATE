// Your own stickers: making them from all kinds of files, and sharing them between two people.
// npm run build, then: node test/stickers.js [folder for pictures of the screens]
// MAKING=safari or MAKING=msedge: only the making, in that browser.
const { execFileSync } = require('child_process');
const fs = require('fs'),
  path = require('path');
const { chromium, webkit } = require('playwright');
const { nap, ok, until, temp, makeFilm, share, introduce, Engine } = require('./kit');

const MEET = { host: '127.0.0.1', port: 9400, path: '/', secure: false, config: { iceServers: [] } };
const DIR = temp(),
  at = name => path.join(DIR, name);
const film = (name, input, ...more) =>
  execFileSync(process.env.FFMPEG || 'ffmpeg', ['-loglevel', 'error', '-y', ...input, ...more, at(name)]);
// A yellow square that moves from left to right in front of a colour
const mover = (colour, s = 2) => [
  ...['-f', 'lavfi', '-i', `color=${colour}:s=480x270:r=15:d=${s}`, '-f', 'lavfi', '-i', `color=yellow:s=110x130:r=15`],
  ...['-filter_complex', `[0][1]overlay=x=40+130*t:y=70:shortest=1`],
];
const H264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'];
function makeFiles() {
  film('green.mp4', mover('0x20c040'), ...H264);
  film('blue.gif', mover('0x2040c0'));
  const see = '[0]split[a][b];[a]palettegen[p];[b][p]paletteuse';
  const ball = `color=black@0:s=200x200:r=10:d=1,format=rgba,geq=r=255:g=80:b=80:a='255*lt(hypot(X-100-40*sin(T*6),Y-100),50)'`;
  film('clear.gif', ['-f', 'lavfi', '-i', ball, '-filter_complex', see]);
  film('moving.webp', ['-f', 'lavfi', '-i', ball], '-loop', '0');
  film('still.png', ['-f', 'lavfi', '-i', 'testsrc2=s=300x200'], '-frames:v', '1');
  film(
    'long.mp4',
    ['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=20', '-f', 'lavfi', '-i', 'sine=d=20'],
    ...H264,
    ...['-c:a', 'aac'],
  );
  film('sideways.mov', ['-display_rotation', '90', '-i', at('long.mp4')], '-t', '2', '-c', 'copy');
  const noise = 'nullsrc=s=320x320:r=12:d=3,geq=random(1)*255:random(2)*255:random(3)*255';
  film('noise.mp4', ['-f', 'lavfi', '-i', noise], ...H264, '-crf', '8');
  fs.writeFileSync(at('broken.mp4'), require('crypto').randomBytes(90000));
  fs.writeFileSync(at('huge.mp4'), '');
  fs.truncateSync(at('huge.mp4'), 61e6);
}
const errors = [];
const visit = async (browser, engine, size = { width: 1100, height: 760 }, more = {}) => {
  const page = await (await browser.newContext({ viewport: size, ...more })).newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(x => (window.PEER_CONFIG = x), MEET);
  await page.goto(engine.url);
  return page;
};
const live = async engine => (await engine.get('memory')).stickers.filter(x => !x.gone);
const has = async (engine, id) => (await engine.get('stickers')).have.includes(id);
const toast = page => page.innerText('#toast');
const open = async page => (await page.isVisible('#stks')) || page.click('#stkb');
async function pick(page, name) {
  await open(page);
  await page.setInputFiles('#stfile', at(name));
  const done = () => document.querySelector('#mksay.bad') || !document.getElementById('mksave').disabled;
  await page.waitForFunction(done, null, { timeout: 20000 });
}
async function add(page, engine, name) {
  const before = (await live(engine)).map(x => x.id);
  await pick(page, name);
  await page.click('#mksave');
  return until(async () => (await live(engine)).find(x => !before.includes(x.id)), 20);
}
// How much of the preview is see-through, from 0 to 1
const clear = page =>
  page.evaluate(() => {
    const c = document.querySelector('#mk canvas'),
      px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    return px.filter((_, i) => i % 4 === 3 && px[i] < 30).length / (px.length / 4);
  });

async function making(browser) {
  const engine = await new Engine(8881).start();
  await engine.post('memory', { us: { name: 'Ann', room: 'KKCDEFGHJK', partner: 'Ben', seat: 0 } });
  const page = await visit(browser, engine);
  await page.click('#stkb');
  ok('says so when there are none', /No stickers yet/.test(await page.innerText('#stks')));

  await pick(page, 'green.mp4');
  const cut = await clear(page);
  ok('takes a green screen away by itself', (await page.isChecked('#mkon')) && cut > 0.3, `${Math.round(cut * 100)}%`);
  if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], 'make.png') });
  await page.uncheck('#mkon');
  ok('or keeps it', await until(async () => (await clear(page)) === 0, 5));
  await page.click('#mkno');
  ok('Cancel adds nothing', !(await live(engine)).length);

  let x = await add(page, engine, 'green.mp4');
  ok('a video becomes a sticker', x && x.n > 20 && x.n < 26 && !x.full, JSON.stringify(x));
  const png = fs.readFileSync(path.join(engine.dir, 'stickers', x.id + '.png'));
  ok('kept as a small PNG', png.subarray(1, 4).toString() === 'PNG' && png.length < 520e3, `${png.length} bytes`);
  x = await add(page, engine, 'blue.gif');
  ok('a GIF', x && x.n > 20 && !x.full);
  await pick(page, 'clear.gif');
  ok('a see-through GIF stays see-through', (await clear(page)) > 0.2 && !(await page.isVisible('#mkbg')));
  await page.click('#mkno');
  await pick(page, 'moving.webp');
  ok('a moving WebP sticker', (await clear(page)) > 0.2 && (await page.isVisible('#mkpart')));
  await page.click('#mkno');
  x = await add(page, engine, 'still.png');
  ok('a picture', x && x.n === 1);
  x = await add(page, engine, 'sideways.mov');
  ok('a sideways phone video stands up', x && x.h > x.w, x && `${x.w}x${x.h}`);
  await pick(page, 'long.mp4');
  await page.evaluate(() => {
    const at = document.getElementById('mkat');
    at.value = 15;
    at.dispatchEvent(new Event('input'));
  });
  await page.waitForFunction(() => !document.getElementById('mksave').disabled);
  const has3 = await page.evaluate(() => [mkat.max, mklen.max].join());
  ok('a long video: choose 3 seconds of it', has3 === '17.0,3.0', has3);
  await page.click('#mkno');
  x = await add(page, engine, 'noise.mp4');
  const heavy = fs.statSync(path.join(engine.dir, 'stickers', x.id + '.png')).size;
  ok('a very busy one still fits', heavy < 520e3, `${x.n} pictures of ${x.w}x${x.h}, ${heavy} bytes`);
  await pick(page, 'broken.mp4');
  ok('a damaged file: says so', /can’t be read/.test(await page.innerText('#mksay')));
  await page.click('#mkno');
  await pick(page, 'huge.mp4');
  ok('a file that’s too big: says so', /over 60 MB/.test(await page.innerText('#mksay')));
  await page.click('#mkno');
  const sent = (path, body) => engine.post(path, body);
  ok(
    'refuses a sticker that isn’t what it says',
    /damaged/.test((await sent('stickers/' + 'a'.repeat(32), 'x')).error),
  );
  const outside = await fetch(engine.url + 'stickers/..%2f..%2fsettings.json');
  ok('and gives out nothing else', outside.status === 404);

  const small = await visit(browser, engine, { width: 360, height: 740 }, { hasTouch: true, isMobile: true });
  await small.click('#chatbtn');
  await small.click('#stkb');
  await nap(400);
  if (process.argv[2]) await small.screenshot({ path: path.join(process.argv[2], 'phone.png') });
  const fits = () => document.documentElement.scrollWidth <= innerWidth && stks.scrollWidth <= stks.clientWidth;
  ok('fits a phone', await small.evaluate(fits));
  await small.setInputFiles('#stfile', at('green.mp4'));
  await small.waitForFunction(() => !document.getElementById('mksave').disabled);
  if (process.argv[2]) await small.screenshot({ path: path.join(process.argv[2], 'phone-make.png') });
  const reach = () => mk.scrollWidth <= mk.clientWidth && mk.getBoundingClientRect().bottom <= innerHeight;
  ok('and so does making one', await small.evaluate(reach));
  await small.evaluate(() => window.goBack());
  ok('the back button closes it', !(await small.isVisible('#mk')));
  await engine.stop();
}

async function sharing(browser) {
  const [one, two] = await Promise.all([new Engine(8882).start(), new Engine(8883).start()]);
  const us = (name, partner) => ({ us: { name, room: 'MMCDEFGHJK', partner, seat: 0 } });
  await one.post('memory', us('Ann', 'Ben'));
  await two.post('memory', us('Ben', 'Ann'));
  const a = await visit(browser, one);
  const early = await add(a, one, 'green.mp4');
  ok('says the other one gets it later', /when you’re both here/.test(await toast(a)));
  let b = await visit(browser, two);
  ok('added alone, arrives when the other comes', await until(() => has(two, early.id), 30));

  const [x, y] = await Promise.all([add(a, one, 'blue.gif'), add(b, two, 'still.png')]);
  ok('says it’s for both', /both of you/.test(await toast(a)));
  const both = async () => (await has(two, x.id)) && (await has(one, y.id));
  ok('both adding at once: both get both', await until(both, 15));
  const three = async () => (await live(one)).length === 3 && (await live(two)).length === 3;
  ok('three on each side', await until(three, 5));

  // With a film on
  const seed = await share(makeFilm(at('Test Film 2026.mkv'), { seconds: 90, rate: 4 }), 9401);
  await a.fill('#magnet', seed.uri);
  await a.click('#mform button');
  await a.click('#ibtns .main', { timeout: 30000 });
  await b.click('#inv button', { timeout: 30000 });
  await Promise.all([a, b].map(p => p.waitForFunction(() => v.readyState >= 3, null, { timeout: 40000 })));
  await b.click('#big');
  await nap(4000);
  const flying = p =>
    p.evaluate(() =>
      [...document.querySelectorAll('.fly:has(.stk)')].map(f => f.className + ':' + f.textContent).join(),
    );
  await open(b);
  const mine = b.locator(`#stks [data-id="${y.id}"]`);
  await mine.click();
  await mine.click({ delay: 600 });
  ok(
    'sends a small and a big one',
    await until(async () => (await flying(a)) === 'fly:Ben,fly big:Ben', 2),
    await flying(a),
  );
  await until(async () => !(await flying(a)), 6);

  // Sent the moment it's made, before the other side has its pictures
  const stopped = () => a.evaluate(() => v.paused || v.readyState < 3);
  let pauses = 0;
  const watch = setInterval(async () => (pauses += (await stopped().catch(() => false)) ? 1 : 0), 200);
  const z = await add(b, two, 'noise.mp4');
  await b.locator(`#stks [data-id="${z.id}"]`).click();
  await nap(300);
  ok('it’s not there yet', !(await has(one, z.id)));
  ok('sent too early: shows when it arrives', await until(async () => (await flying(a)) === 'fly:Ben', 25));
  clearInterval(watch);
  const place = p => p.evaluate(() => v.currentTime - Date.now() / 1000);
  const [m, n] = await Promise.all([place(a), place(b)]);
  const gap = Math.round((m - n) * 1000);
  ok('the film stays in sync and never stops', Math.abs(gap) < 200 && !pauses, `${gap} ms apart, ${pauses} stops`);
  await b.setViewportSize({ width: 800, height: 360 });
  await b.evaluate(() => document.getElementById('app').classList.add('solo'));
  await b.evaluate(() => document.getElementById('full').click());
  await until(() => b.evaluate(() => !!document.fullscreenElement), 5);
  await b.mouse.move(300, 200);
  await nap(500);
  if (process.argv[2]) await b.screenshot({ path: path.join(process.argv[2], 'full.png') });
  ok('in full screen too', await b.locator(`#bar #stks [data-id="${z.id}"]`).isVisible());
  await a.click('#home');

  // The line drops halfway: she closes the page while a heavy one is on its way
  await b.context().close();
  const w = await add(a, one, 'long.mp4');
  b = await visit(browser, two);
  await until(async () => (await live(two)).some(s => s.id === w.id), 30);
  await b.reload();
  ok('interrupted, it arrives after all', await until(() => has(two, w.id), 40));

  await open(b);
  await b.click('#stks >> text=Edit');
  await b.locator(`#stks [data-id="${early.id}"]`).click();
  ok('removing asks first', /both of you/.test(await b.innerText('#stks')) && (await has(two, early.id)));
  await b.locator('#stks').getByRole('button', { name: 'Remove', exact: true }).click();
  const nowhere = async () => !(await has(one, early.id)) && !(await has(two, early.id));
  ok('then it’s gone on both sides', await until(nowhere, 10));
  await a.reload();
  await nap(3000);
  ok('and stays gone', (await nowhere()) && (await live(one)).every(s => s.id !== early.id));
  const back = await add(a, one, 'green.mp4');
  ok('it can be added again', back.id === early.id && (await until(() => has(two, early.id), 15)));
  await Promise.all([one.stop(), two.stop()]);
  const again = await new Engine(8882, {}, one.dir).start();
  ok(
    'still there after a restart',
    (await live(again)).length === 5 && (await again.get('stickers')).have.length === 5,
  );
  await again.stop();
}
(async () => {
  makeFiles();
  introduce(MEET.port);
  const only = process.env.MAKING,
    args = ['--autoplay-policy=no-user-gesture-required', '--disable-features=WebRtcHideLocalIpsWithMdns'];
  const browser = await (only === 'safari' ? webkit.launch() : chromium.launch({ args, channel: only }));
  const part = job => job(browser).catch(e => ok(job.name + ' stopped', false, e.stack));
  await Promise.all([part(making), only || part(sharing)]);
  ok('no errors on the pages', !errors.length, errors.join(' | '));
  await browser.close();
  process.exit();
})();
