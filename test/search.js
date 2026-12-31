// Searching by title, on a phone and a computer, with a pretend title list and pretend addons, up to playing what was found.
// npm run build, then: node test/search.js [folder for pictures of the screens]
const http = require('http'),
  fs = require('fs'),
  path = require('path');
const { chromium } = require('playwright');
const { ok, until, temp, makeFilm, share, Engine } = require('./kit');

const HOST = 'http://127.0.0.1:9471';
const asked = [];
let answers = {},
  down = false;
http
  .createServer((q, r) => {
    const where = decodeURIComponent(q.url);
    asked.push({ where, headers: q.headers });
    const x = down ? undefined : answers[where];
    r.writeHead(x ? 200 : 404, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' });
    r.end(JSON.stringify(x || {}));
  })
  .listen(9471);

(async () => {
  const show = temp() + '/Some Show S01';
  fs.mkdirSync(show);
  makeFilm(show + '/Some.Show.S01E01.720p.mkv', { seconds: 20 });
  makeFilm(show + '/Some.Show.S01E02.720p.mkv', { seconds: 20 });
  const seed = await share(show, 9472);
  const second = seed.torrent.files.findIndex(f => /E02/.test(f.name));
  const other = n => String(n).repeat(40).slice(0, 40);
  const tracker = 'tracker:http://127.0.0.1:9472/announce';
  answers = {
    '/catalog/movie/top/search=some & thing.json': {
      metas: [{ id: 'tt1', name: 'Some <b>Movie</b>', releaseInfo: '1968' }, { id: '../x', name: 'Bad' }, null],
    },
    '/catalog/series/top/search=some & thing.json': { metas: [{ id: 'tt2', name: 'Some Show', releaseInfo: '2020-' }] },
    '/catalog/movie/top/search=nothing.json': { metas: [] },
    '/catalog/series/top/search=nothing.json': { metas: [] },
    '/meta/series/tt2.json': {
      meta: {
        name: 'Some Show',
        imdbRating: '8.1',
        genres: ['Drama'],
        description: 'A show.',
        videos: [
          { season: 0, episode: 1, name: 'Extra' },
          { season: 2, episode: 1, name: 'Later', released: '2099-01-01' },
          { season: 1, episode: 2, name: 'The second one', released: '2020-01-02' },
          { season: 1, number: 1, name: 'The first one' },
        ],
      },
    },
    '/key123/manifest.json': { id: 'x', name: 'Good Addon', resources: [{ name: 'stream', types: ['movie'] }] },
    '/other/manifest.json': { id: 'y', name: 'Only Titles', resources: ['catalog'] },
    '/key123/stream/series/tt2:1:2.json': {
      streams: [
        { name: 'X\n4k', title: 'Some Show 2160p\n👤 9 💾 15.77 GB', infoHash: other(1), fileIdx: 0 },
        { name: 'X\n1080p', title: 'Some Show 1080p\n👤 0 💾 2 GB', infoHash: other(2), fileIdx: 0 },
        { name: 'X\n720p', title: 'Nobody has this\n👤 0 💾 700 MB', infoHash: other(3) },
        {
          name: 'X\n720p',
          title: 'Some Show S01 720p\nSome.Show.S01E02.720p.mkv\n👤 1 💾 5.1 MB ⚙️ Y',
          infoHash: seed.hash.toUpperCase(),
          fileIdx: second,
          sources: [tracker, 'dht:' + seed.hash, 'tracker:file:///etc/passwd'],
        },
        { name: 'X', title: 'Unknown sharing\n💾 1 GB', infoHash: other(4) },
        { name: 'direct', url: 'https://example.com/x.mp4' },
        { name: 'bad', infoHash: 'zz' },
        null,
      ],
    },
    '/key123/stream/movie/tt1.json': { streams: [{ name: 'direct', url: 'https://example.com/x.mp4' }] },
  };

  const engine = await new Engine(8911).start();
  await engine.post('memory', { us: { name: 'Ann', room: 'QQCDEFGHJK', partner: 'Ben', seat: 0 } });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }),
    errors = [];
  const visit = async phone => {
    const more = phone ? { viewport: { width: 384, height: 780 }, hasTouch: true, isMobile: true } : {};
    const page = await (await browser.newContext(more)).newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(
      ([host, phone]) => {
        window.PEER_CONFIG = { host: '127.0.0.1', port: 9, secure: false };
        window.TITLE_SEARCH = host;
        window.POSTERS = host + '/poster';
        if (phone) window.MovieDatePhone = { ask: () => true, busy() {}, found() {}, metered: () => false };
      },
      [HOST, phone],
    );
    await page.goto(engine.url);
    return page;
  };
  const picture = (page, name) => process.argv[2] && page.screenshot({ path: path.join(process.argv[2], name) });

  const computer = await visit(false);
  await computer.fill('#magnet', 'some & thing');
  await computer.press('#magnet', 'Enter');
  ok('computers search too', await until(async () => /Some Show/.test(await computer.innerText('#ieps')), 8));
  await computer.context().close();

  const page = await visit(true);
  const says = (id, words) => until(async () => words.test(await page.innerText(id)), 8);
  const back = () => page.evaluate(() => window.goBack());
  const find = async x => {
    await page.fill('#magnet', x);
    await page.press('#magnet', 'Enter');
  };
  await find('nothing');
  ok('says when nothing is found', await says('#iload', /Nothing found/));
  await page.click('#home');
  await find('some & thing');
  ok(
    'finds movies and series',
    (await says('#ieps', /Some Show/)) && /Some <b>Movie<\/b>/.test(await page.innerText('#ieps')),
  );
  ok('leaves out what isn’t a title', (await page.locator('#ieps .ep').count()) === 2);
  await page.getByText('Some Show').click();
  ok('lists the episodes in order', await says('#ieps', /The first one[\s\S]*The second one/));
  ok('with its details', await says('#ifacts', /★ 8\.1 · Drama/));
  ok(
    'not the ones still to come',
    !/Season 2/.test(await page.innerText('#ichips')) && /Season 1\s+Specials/.test(await page.innerText('#ichips')),
  );
  await page.getByText('The second one').click();
  ok('asks once where to look', await says('#iload', /Paste the address/));
  const add = async x => {
    await page.fill('.addon input', x);
    await page.click('.addon button');
  };
  await add('127.0.0.1:1/manifest.json');
  ok('a wrong address: says so', await says('.addon p', /No addon answered/));
  await add(HOST + '/other/manifest.json');
  ok('an addon without movies: says so', await says('.addon p', /doesn’t find movies/));
  await add(HOST + '/key123/configure');
  ok('then shows what it found', await says('#ieps', /Some Show S01 720p/));
  await picture(page, 'versions.png');
  const order = async () => (await page.locator('#ieps .ep').allInnerTexts()).map(x => x.split('\n')[0]).join(', ');
  ok(
    'the most shared first, then unknown, then nobody',
    (await order()) === 'Some Show 2160p, Some Show S01 720p, Unknown sharing, Some Show 1080p, Nobody has this',
    await order(),
  );
  const kinds = await page.innerText('#ichips');
  ok(
    'every kind is a tap away',
    /All/.test(kinds) && /1080p/.test(kinds) && /4K/.test(kinds) && !/Smaller/.test(kinds),
  );
  await page.locator('#ichips').getByText('720p').click();
  ok('and keeps that order', (await order()) === 'Some Show S01 720p, Nobody has this', await order());
  await page.getByText('Some Show S01 720p').click();
  const main = page.locator('#ibtns .main');
  await main.waitFor({ timeout: 30000 });
  ok(
    'opens it, with that episode on top',
    /E2|2/.test(await main.innerText()) && /^Watch/.test(await main.innerText()),
    await main.innerText(),
  );
  await back();
  ok('back goes to the versions', await says('#ieps', /Nobody has this/));
  await back();
  await back();
  ok('then the episodes, then the titles', await says('#ieps', /<b>Movie/));
  await page.getByText('Movie</b>').click();
  ok('only direct links: explains', await says('#iload', /only gave direct links/));
  await back();
  await page.getByText('Some Show').click();
  await page.getByText('The second one').click();
  ok('marks the kind you took last time', await says('#ieps', /5 MB\s+1 sharing\s+Like last time/));
  await page.getByText('Some Show S01 720p').click();
  await main.click({ timeout: 30000 });
  const playing = () => page.evaluate(() => v.videoWidth > 0 && v.readyState >= 2);
  ok('and it plays', await until(playing, 40));
  const memory = await until(async () => {
    const m = await engine.get('memory');
    return m.addons.length && m;
  }, 5);
  const tied = await until(async () => {
    const m = await engine.get('memory');
    return m.titles.some(t => t.id === 'tt2') && m.ids.some(x => x.h === seed.hash && x.eps['1:2'] === second);
  }, 5);
  ok('the show is now in Series, and knows where that episode is', tied);
  ok('remembers the addon', memory.addons.length === 1 && memory.addons[0].url === HOST + '/key123');
  const uri = await page.evaluate(() => document.documentElement.innerHTML.includes('/etc/passwd'));
  ok('ignores odd trackers', !uri);
  const quiet = asked.every(a => !a.headers.referer && !a.headers.cookie && !a.headers['x-movie-date']);
  ok('tells the services nothing about you', quiet);

  await back();
  down = true;
  await find('some & thing');
  ok('no internet: says so, with a way to try again', await says('#iload', /Check your internet/));
  down = false;
  await page.getByText('Try again').click();
  ok('and trying again works', await says('#ieps', /Some Show/));
  await page.click('#home');
  await page.click('#setb');
  await page.locator('#setl').getByText('Good Addon').scrollIntoViewIfNeeded();
  await picture(page, 'settings.png');
  await page.locator('#setl .us', { hasText: 'Good Addon' }).getByText('Remove').click();
  ok('Settings can remove it', await until(async () => (await engine.get('memory')).addons.every(a => a.gone), 4));
  await page.locator('#set .addon input').fill(HOST + '/key123/manifest.json');
  await page.locator('#set .addon input').press('Enter');
  const again = async () => (await page.isVisible('#set')) && /Good Addon/.test(await page.innerText('#setl'));
  ok('and add it again', await until(again, 5));
  const wide = () => document.documentElement.scrollWidth <= innerWidth && setl.scrollWidth <= setl.clientWidth;
  ok('fits the phone', await page.evaluate(wide));
  await page.click('#setx');
  await find(seed.uri);
  ok('a pasted link still opens', await says('#ititle', /Some Show/));
  ok('no errors on the page', !errors.length, errors.join(' | '));
  process.exit();
})().catch(e => {
  console.log('FAIL the test itself', e.stack);
  process.exit(1);
});
