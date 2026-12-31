// New versions, with a pretend GitHub: which releases count, and what the home screen says.
// npm run build, then: node test/update.js. The Mac app replacing itself is tested by test/mac-update.sh.
const http = require('http');
const { chromium } = require('playwright');
const fs = require('fs'),
  crypto = require('crypto');
const { ok, until, temp, Engine } = require('./kit');
const NOW = require('../package.json').version.replace(/\.0$/, '');
const HOST = 'http://127.0.0.1:9371';
const APK = crypto.randomBytes(3e5);
let answer = null;
const release = (tag, more = {}, name = 'MovieDate-Setup.exe') => ({
  ...{ tag_name: tag, draft: false, prerelease: false },
  assets: [{ name, size: 5, digest: 'sha256:' + '0'.repeat(64), browser_download_url: `${HOST}/${name}` }],
  ...more,
});
(async () => {
  http
    .createServer((q, r) => {
      if (!answer) return r.writeHead(500).end();
      if (q.url === '/moved') return r.writeHead(302, { Location: '/latest' }).end();
      if (/\.apk$/.test(q.url)) return r.end(APK);
      r.end(JSON.stringify(answer));
    })
    .listen(9371);
  const env = { MOVIEDATE_RELEASES: HOST + '/moved', MOVIEDATE_UPDATE_FILE: 'MovieDate-Setup.exe' };
  const engine = await new Engine(8871, env).start();
  const check = async x => ((answer = x), engine.post('update/check'));
  ok('says its version', (await engine.get('hello')).version === NOW, NOW);
  ok('a newer release counts', (await check(release('v99.1'))).latest === '99.1');
  for (const name of ['MovieDate-Setup.1.exe', 'MovieDate-Setup.(1).exe', 'MovieDate-Setup-2.exe'])
    ok(`${name} counts too`, (await check(release('v99.1', {}, name))).latest === '99.1');
  for (const [name, x] of [
    ['this version', release('v' + NOW)],
    ['2.9, which is older than 2.10', release('v2.9')],
    ['a draft', release('v99.1', { draft: true })],
    ['a test version', release('v99.1', { prerelease: true })],
    ['a release without our file', release('v99.1', {}, 'MovieDate-Mac.dmg')],
    ['a file with another name', release('v99.1', {}, 'Other-MovieDate-Setup.exe')],
    ['a strange version number', release('latest')],
  ])
    ok(`${name} doesn’t`, (await check(x)).latest === '');
  await check(release('v99.1'));
  ok('without GitHub, it says so', /can’t be reached/.test((await check(null)).error));
  ok(
    'other websites can’t start an update',
    (await fetch(engine.url + 'update/go', { method: 'POST' })).status === 404,
  );

  await check(release('v99.1'));
  await engine.post('memory', { us: { name: 'Ann', room: 'ABCDEFGHJK', partner: 'Ben', seat: 0 } });
  const browser = await chromium.launch(),
    errors = [];
  const visit = async (size, phone) => {
    const page = await (await browser.newContext({ viewport: size })).newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(phone => {
      window.PEER_CONFIG = { host: '127.0.0.1', port: 9, secure: false };
      if (phone)
        window.MovieDatePhone = { busy() {}, found() {}, metered: () => false, openLink: x => (window.opened = x) };
    }, phone);
    await page.goto(engine.url);
    return page;
  };
  const page = await visit({ width: 1100, height: 760 });
  const line = page.locator('#upd');
  await line.waitFor({ timeout: 5000 });
  ok(
    'the home screen says so',
    /99\.1 is ready/.test(await line.innerText()),
    (await line.innerText()).replace(/\n/g, ' | '),
  );
  if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
  await line.getByText('Download').click();
  ok('Download opens the file', await until(() => engine.log.includes(`Opening ${HOST}/MovieDate-Setup.exe`), 3));
  await line.getByText('Later').click();
  await page.reload();
  await page.waitForTimeout(2500);
  ok('Later hides it', !(await line.isVisible()));
  await page.click('#setb');
  await page.getByText('Check now').click();
  ok('Settings can check again', await until(() => line.isVisible(), 4));
  answer = release('v99.2');
  await page.getByText('Check now').click();
  ok('a newer one shows', await until(async () => /99\.2/.test(await line.innerText()), 4));

  const phone = await visit({ width: 384, height: 780 }, true);
  await phone.locator('#upd').getByText('Download').click();
  ok('a phone opens it itself', (await phone.evaluate(() => window.opened)) === HOST + '/MovieDate-Setup.exe');

  // The Mac's steps, as the page sees them
  const mac = await visit({ width: 1100, height: 760 });
  let state = { version: NOW, latest: '99.2', itself: true, state: '', got: 0 },
    swapped = false;
  await mac.route('**/update', r => (swapped ? r.abort() : r.fulfill({ json: state })));
  await mac.route(
    '**/update/go',
    r => ((state = { ...state, state: 'downloading', got: 0.42 }), r.fulfill({ json: state })),
  );
  const says = words => until(async () => words.test(await mac.innerText('#upd')), 6);
  await mac.reload();
  await mac.locator('#upd').getByText('Update', { exact: true }).click();
  ok('the Mac shows how far it is', await says(/Downloading 99\.2, 42%/));
  state = { ...state, state: 'failed', error: 'The file was damaged on the way.' };
  ok('and what went wrong', (await says(/damaged/)) && (await says(/Try again/)));
  await mac.locator('#upd').getByText('Try again').click();
  state = { ...state, state: 'swapping' };
  ok('says it’s restarting', await says(/restarting/));
  const again = mac.waitForEvent('load', { timeout: 8000 });
  swapped = true;
  ok(
    'and starts over with the new version',
    await again.then(
      () => true,
      () => false,
    ),
  );
  // A TV downloads it by itself, and hands it over only when it's exactly what GitHub has.
  const own = { HOME: temp(), MOVIEDATE_PHONE: '1', MOVIEDATE_TV: '1', MOVIEDATE_UPDATE_FILE: 'MovieDate-Android.apk' };
  const box = await new Engine(8872, { ...env, ...own }).start();
  const offered = digest => {
    const x = release('v99.3', {}, 'MovieDate-Android.apk');
    Object.assign(x.assets[0], { size: APK.length, digest: 'sha256:' + digest });
    return x;
  };
  const fetched = async digest => {
    answer = offered(digest);
    await box.post('update/check');
    await box.post('update/go');
    return until(async () => {
      const x = await box.get('update');
      return !/ing$/.test(x.state) && x.state && x;
    }, 10);
  };
  const bad = await fetched('0'.repeat(64));
  ok('a TV refuses a damaged file', bad.state === 'failed' && /damaged/.test(bad.error), bad.error);
  const good = await fetched(crypto.createHash('sha256').update(APK).digest('hex'));
  ok('and downloads a good one', good.state === 'fetched' && fs.readFileSync(good.file).equals(APK), good.file);
  await box.stop();
  ok('no errors on the page', !errors.length, errors.join('; '));
  await browser.close();
  process.exit();
})().catch(e => {
  console.log('FAIL the test itself', e.message);
  process.exit(1);
});
