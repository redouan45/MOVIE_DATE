// The phone's page, on a small screen with a pretend phone behind it: mobile data, saved movies and choosing a folder.
// npm run build, then: node test/phone.js
const fs = require('fs'),
  path = require('path');
const { chromium } = require('playwright');
const { nap, ok, until, temp, makeFilm, share, Engine } = require('./kit');

const NAME = 'Test.Film.2026.1080p.mkv';
function pretendPhone() {
  window.PEER_CONFIG = { host: '127.0.0.1', port: 9, secure: false };
  window.test = { mobile: true, found: [], picks: '' };
  window.MovieDatePhone = {
    ask: () => true,
    busy() {},
    metered: () => window.test.mobile,
    found: file => window.test.found.push(file),
    pickFolder: () => setTimeout(() => window.phoneFolder(window.test.picks), 50),
  };
}
const shown = (page, id) => page.locator(id).isVisible();
// Do two things on the screen cover each other?
const cross = (page, a, b) =>
  page.evaluate(
    ([a, b]) => {
      const [x, y] = [a, b].map(q => document.querySelector(q).getBoundingClientRect());
      return x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom;
    },
    [a, b],
  );
async function player(page) {
  await page.locator('#movies .card').first().click();
  await page.click('#ibtns .main');
  await page.waitForFunction(() => v.readyState >= 2, null, { timeout: 30000 });
  const only = async where => {
    ok(`${where}: reactions are there`, (await shown(page, '#emo')) && (await page.locator('#emo button').count()) > 8);
    ok(`${where}: no text box, file or Send button`, !(await shown(page, '#chat')) && !(await shown(page, '#msg')));
  };
  const upright = async when => {
    ok(`${when}: reactions and chat are there`, (await shown(page, '#emo')) && (await shown(page, '#msg')));
    await page.fill('#msg', when);
    await page.click('#chat .main');
    ok(`${when}: Send works, and says nobody’s there yet`, /isn’t connected yet/.test(await page.innerText('#toast')));
    const at = id => page.evaluate(id => document.getElementById(id).getBoundingClientRect().left, id);
    const lefts = [await at('home'), await at('seek')];
    ok(`${when}: no empty room on the left`, Math.max(...lefts) < 24, lefts.join());
  };
  await upright('watching upright');
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/upright.png' });
  for (const [w, h] of [
    [844, 390],
    [640, 360],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await page.click('#full');
    await until(() => page.evaluate(() => !!document.fullscreenElement), 5);
    await page.evaluate(() => window.phoneEdges(33, 0));
    await nap(300);
    await only(`full screen ${w}×${h}`);
    const box = await page.evaluate(() => {
      const r = document.getElementById('stage').getBoundingClientRect(),
        x = v.getBoundingClientRect();
      return [r, x].map(r => [r.x, r.y, r.width, r.height].map(Math.round).join()).join(' ');
    });
    ok('the player covers the whole screen', box === `0,0,${w},${h} 0,0,${w},${h}`, box);
    ok('the big button and its text stay clear of the reactions', !(await cross(page, '#big', '#talk')));
    const left = await page.evaluate(() =>
      Math.min(
        ...[...document.querySelectorAll('#bar button, #bar input')]
          .map(b => b.getBoundingClientRect())
          .filter(r => r.width)
          .map(r => r.left),
      ),
    );
    ok('no button is under the camera', left >= 33, left);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/full${w}.png` });
    await page.evaluate(() => document.exitFullscreen());
    await nap(300);
  }
  await page.setViewportSize({ width: 384, height: 780 });
  await nap(300);
  // Android can go on saying the camera takes room when it no longer does
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 33, top: 33 } });
  await nap(300);
  await upright('after full screen');
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/upright2.png' });
  await page.click('#home');
  await page.click('#chatbtn');
  ok('and on the chat page', await until(() => shown(page, '#msg'), 3));
  await page.click('#shut');
}
(async () => {
  const seed = await share(makeFilm(path.join(temp(), NAME), { seconds: 40, rate: 3 }), 9331);
  const storage = temp(),
    usual = storage + '/Movies/cashed_movies';
  const env = { MOVIEDATE_PHONE: '1', MOVIEDATE_STORAGE: storage, MOVIEDATE_LIBRARY: usual, MOVIEDATE_METERED: '1' };
  const engine = await new Engine(8841, env).start();
  await engine.post('memory', { us: { name: 'Ann', room: 'ABCDEFGHJK', partner: 'Ben', seat: 0 } });
  const browser = await chromium.launch(),
    errors = [];
  const page = await browser.newPage({ viewport: { width: 384, height: 780 }, hasTouch: true, isMobile: true });
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(pretendPhone);
  await page.goto(engine.url);

  await page.fill('#magnet', seed.uri);
  await page.click('#mform button');
  await page.waitForSelector('#ibtns .main');
  ok('says you’re on mobile data', /on mobile data/.test(await page.innerText('#iload')));
  await page.getByText('Download for later').click();
  await page.locator('#movies .card').first().click();
  ok(
    'downloads for later wait for Wi-Fi',
    await until(async () => /waits for Wi-Fi/.test(await page.innerText('#iload')), 8),
  );
  await page.click('#home');
  await page.evaluate(() => {
    window.test.mobile = false;
  });
  ok('and start by themselves', await until(async () => (await engine.get('ready')).saved.length === 1, 30));
  const found = await until(() => page.evaluate(() => window.test.found[0]), 6);
  ok('the phone hears about the new movie', found === path.join(usual, NAME), found);

  const choose = async dir => {
    await page.evaluate(x => {
      window.test.picks = x;
    }, dir);
    await page.getByText('Change folder').click();
  };
  const seenMessage = async words =>
    until(
      () =>
        page.evaluate(words => {
          const box = document.getElementById('toast'),
            r = box.getBoundingClientRect();
          box.style.pointerEvents = 'auto'; // so it can be found on the screen
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          box.style.pointerEvents = '';
          return top === box && box.textContent.includes(words);
        }, words),
      5,
    );
  await page.click('#setb');
  await choose(storage + '/Films');
  ok('choosing a folder moves the movie', await until(() => fs.existsSync(path.join(storage, 'Films', NAME)), 5));
  ok('and says so, on top of the settings', await seenMessage('now kept in'));
  fs.writeFileSync(storage + '/file', '');
  await choose(storage + '/file/x');
  ok('says why a folder can’t be used', await seenMessage('Choose another one'));
  await page.getByText('Use it').click();
  ok('goes back to the usual folder', await until(() => fs.existsSync(path.join(usual, NAME)), 5));

  ok('the data saver is on for mobile data', (await page.locator('#set-saver').inputValue()) === '1');
  await page.locator('#set-saver').selectOption('2');
  ok('and can always be on', await until(async () => (await engine.get('settings')).saver === 2, 3));
  const wide = await page.evaluate(
    () => document.getElementById('setl').scrollWidth - document.getElementById('setl').clientWidth,
  );
  ok('settings fit the screen', wide <= 0);
  await page.click('#setx');
  await player(page);
  // The page before this one is still the last one the engine knows, and this one takes its time to start.
  const late = await browser.newPage();
  await late.addInitScript(pretendPhone);
  await page.close();
  await late.route('**/settings', async r => {
    await nap(4500);
    await r.continue();
  });
  await late.goto(engine.url);
  ok('a slow start doesn’t think it’s open twice', await until(() => shown(late, '#app'), 12));
  ok('no errors on the page', !errors.length, errors.join(' | '));
  await browser.close();
  await engine.stop();
  process.exit();
})().catch(e => {
  console.log('FAIL', e.stack);
  process.exit(1);
});
