// Shows, posters and addons that two people share, with a pretend title list and addon: two engines and two pages.
// npm run build, then: node test/shows.js [folder for pictures]
const http = require('http');
const { chromium } = require('playwright');
const { ok, until, introduce, Engine } = require('./kit');

const WEB = 'http://127.0.0.1:9481',
  KEY = '/realdebrid=ABCDEF0123456789ABCDEF';
const MEET = { host: '127.0.0.1', port: 9482, path: '/', secure: false, config: { iceServers: [] } };
const H = n => n.toString(16).padStart(40, 'b');
const link = (n, name) => `magnet:?xt=urn:btih:${H(n)}&dn=${encodeURIComponent(name)}`;
const day = n => new Date(Date.now() + n * 864e5).toISOString();
const ep = (season, episode, name, released) => ({ season, episode, name, released });
const show = {
  ...{ name: 'Long Show', releaseInfo: '2020-', imdbRating: '9.0', genres: ['Drama'], runtime: '50 min' },
  description: 'About a long show.',
  videos: [
    ...[ep(0, 1, 'Behind it', day(-900)), ep(2, 2, 'Not yet', day(5)), ep(1, 1, 'One', day(-800))],
    ...[ep(1, 2, 'Two', day(-790)), ep(2, 1, 'Fresh', day(-2))],
  ],
};
const film = (id, name, releaseInfo) => ({ id, name, releaseInfo });
const found = {
  movie: {
    'Plain Film': [film('tt10', 'Plain Film', '1999'), film('tt11', 'Plain Film 2', '2001')],
    Twice: [film('tt20', 'Twice', '1980'), film('tt21', 'Twice', '2010')],
    Amélie: [film('tt30', 'Amélie', '2001')],
    Unsure: [film('tt40', 'Unsure', '1980'), film('tt41', 'Unsure', '2010')],
    'Other Year': [film('tt50', 'Other Year', '1950')],
    Nearly: [film('tt60', 'Nearly There', '2000')],
  },
  series: { 'Long Show': [film('tt1', 'Long Show', '2020-')] },
};
let down = false;
http
  .createServer((q, r) => {
    const where = decodeURIComponent(q.url);
    const m = /^\/catalog\/(\w+)\/top\/search=(.*)\.json$/.exec(where);
    let x = null;
    if (m) x = { metas: found[m[1]][m[2]] || [] };
    else if (where === '/meta/series/tt1.json') x = { meta: show };
    else if (/^\/meta/.test(where)) x = { meta: { name: where, releaseInfo: '1999', imdbRating: '7.0' } };
    else if (/manifest/.test(where) && !/broken/.test(where))
      x = { id: 'a', name: 'Addon ' + where[1], resources: ['stream'] };
    else if (/^\/a\/stream/.test(where)) x = { streams: [{ title: 'V 1080p\n👤 3', infoHash: H(77), fileIdx: 0 }] };
    if (down) x = null;
    r.writeHead(x ? 200 : 404, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' });
    r.end(JSON.stringify(x || {}));
  })
  .listen(9481);

(async () => {
  introduce(MEET.port);
  const [one, two] = await Promise.all([new Engine(8941).start(), new Engine(8942).start()]);
  const saved = (n, name, title, more) => ({
    ...{ k: H(n), uri: link(n, name), title, single: true, i: 0, tv: false, by: 'x', at: 1.7e12 + n, ...more },
  });
  await one.post('memory', {
    us: { name: 'Ann', room: 'QQCDEFGHJK', partner: 'Ben', seat: 0 },
    addons: [
      { url: WEB + '/old', query: '', name: 'Addon o' },
      { url: WEB + KEY, query: '', name: 'Mine' },
    ], // from 2.13
    watch: [
      saved(1, 'Plain.Film.1999.1080p', 'Plain Film'),
      saved(2, 'Twice.2010', 'Twice 2010'),
      saved(3, 'Amelie.2001', 'Amélie'),
      saved(4, 'Unsure', 'Unsure'),
      saved(5, 'Other.Year.2015', 'Other Year 2015'),
      saved(6, 'Nearly', 'Nearly'),
      saved(7, 'Long.Show.S01', 'Long Show', { single: false, i: -1, tv: true }),
    ],
  });
  await two.post('memory', { us: { name: 'Ben', room: 'QQCDEFGHJK', partner: 'Ann', seat: 1 } });
  const browser = await chromium.launch({
      args: [
        '--disable-features=WebRtcHideLocalIpsWithMdns,LocalNetworkAccessChecks,PrivateNetworkAccessChecks,BlockInsecurePrivateNetworkRequests',
      ],
    }),
    errors = [];
  const visit = async (engine, strict) => {
    const page = await (await browser.newContext({ viewport: { width: 1000, height: 800 } })).newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(
      ([meet, web, strict]) => {
        Object.assign(window, { PEER_CONFIG: meet, TITLE_SEARCH: web, POSTERS: web + '/poster', ANY_ADDON: !strict });
      },
      [MEET, WEB, strict],
    );
    // Lets this test look at what the page keeps to itself.
    await page.route(engine.url, async r => {
      const x = await r.fetch(),
        html = await x.text(),
        end = html.lastIndexOf('}\n</script>');
      if (end < 0) throw Error('The page looks different now');
      await r.fulfill({ response: x, body: html.slice(0, end) + ';window.peek = x => eval(x);\n' + html.slice(end) });
    });
    page.do = (f, x) => page.evaluate(([f, x]) => peek(f)(x), [f.toString(), x]);
    await page.goto(engine.url);
    await page.waitForSelector('#tabs button');
    return page;
  };
  const connected = page =>
    until(() => page.do(() => !!conn?.open && document.getElementById('status').classList.contains('on')), 40);
  const tab = (page, name) => page.locator('#tabs button', { hasText: name }).click();
  const names = (page, id) => page.locator(`#${id} .card h3`).allTextContents();
  const both = async test => until(async () => (await test(a)) && (await test(b)), 10);
  const urls = page =>
    page.do(() =>
      addons()
        .map(a => a.url + (a.fine ? '' : ' no'))
        .sort()
        .join(),
    );

  /* matching pasted links, alone and away */
  const a = await visit(one);
  const ties = () => a.do(() => Object.fromEntries(mem.ids.map(x => [parseInt(x.h.replace(/^b+/, ''), 16), x.id])));
  await until(async () => (await a.do(() => guesses.size)) === 7 && !(await a.do(() => matching)), 15);
  const t = await ties();
  ok('a poster for a link with a clear name', t[1] === 'tt10', JSON.stringify(t));
  ok('the year tells two apart', t[2] === 'tt21');
  ok('accents are fine', t[3] === 'tt30');
  ok('no guess without a year, with another year, or with another name', !t[4] && !t[5] && !t[6]);
  ok('shows as well', t[7] === 'tt1');
  await a.locator('#movies .card', { hasText: 'Unsure' }).click();
  await a.getByText('Find its poster').click();
  await a.locator('#ieps .ep', { hasText: '2010' }).click();
  ok('you can say which one it is', await until(async () => (await ties())[4] === 'tt41', 5));
  await a.click('#home');

  /* adding a show while the other one is away */
  await a.fill('#magnet', 'Long Show');
  await a.press('#magnet', 'Enter');
  await a.getByLabel('Add to Series').click();
  ok('Add in search puts it in Series', await a.getByLabel('On your list').isVisible());
  await a.click('#home');
  await tab(a, 'Series');
  ok(
    'one card for the show and a link to it',
    (await names(a, 'series')).join() === 'Long Show',
    String(await names(a, 'series')),
  );

  let b = await visit(two);
  ok('two people meet', (await connected(a)) && (await connected(b)));
  await tab(b, 'Series');
  ok(
    'it’s there when the other one comes',
    await until(async () => (await names(b, 'series')).includes('Long Show'), 10),
  );
  await tab(b, 'Movies');
  ok(
    'with the movie you pointed out',
    await until(async () => b.do(() => mem.ids.some(x => x.id === 'tt41' && x.at > 1)), 5),
  );
  await b.do(() => {
    homeTab = 'series';
    drawHome();
  });
  await b.locator('#series .card', { hasText: 'Long Show' }).click();
  const eps = () => b.locator('#ieps .ep').allInnerTexts();
  ok(
    'all its episodes',
    await until(async () => /One[\s\S]*Two/.test((await eps()).join()), 8),
    (await eps()).join('|'),
  );
  const seasons = await b.locator('#ichips button').allTextContents();
  ok('specials last', seasons.join() === 'Season 1,Season 2,Specials', seasons.join());
  await b.getByText('Season 2').click();
  ok('not the episode still to come', !/Not yet/.test((await eps()).join()) && /Fresh/.test((await eps()).join()));

  /* watched, next, new */
  const watched = (k, end) =>
    b.do(
      ([k, end]) => {
        mem.eps[k] = { p: 1200, d: 3000, end, at: Date.now() - 3 * 864e5 };
        keep('eps');
        drawHome();
      },
      [k, end],
    );
  await watched('tt1:1:1', false);
  ok('Continue where you stopped', await until(async () => /Continue S1 E1/.test(await b.innerText('#ibtns')), 5));
  await watched('tt1:1:1', true);
  ok(
    'then the next one',
    await until(async () => /Watch S1 E2/.test(await b.innerText('#ibtns')), 5),
    await b.innerText('#ibtns'),
  );
  await b.getByText('Season 1').click();
  ok('watched ones say so', /Watched/.test((await eps())[0]));
  await b.click('#home');
  ok(
    'the next episode is on top',
    /Long Show: S1 E2[\s\S]*Next episode/.test(await b.innerText('#nowbox')),
    await b.innerText('#nowbox'),
  );
  const flag = () => b.locator('#series .card .flag').innerText();
  await watched('tt1:1:2', true);
  await b.do(() => {
    mem.titles[0].at = Date.now() - 9 * 864e5;
    drawHome();
  });
  ok('a new episode shows New', await until(async () => (await flag()) === 'New', 5));
  if (process.argv[2]) await b.screenshot({ path: process.argv[2] + '/show.png' });

  /* addons */
  ok(
    'the addon from 2.13 is shared, the one with a key isn’t',
    await until(async () => (await urls(b)) === WEB + '/old', 8),
    await urls(b),
  );
  const add = async (page, x) => {
    await page.click('#setb');
    await page.fill('#set .addon input', WEB + x);
    await page.click('#set .addon button');
  };
  await Promise.all([add(a, '/a'), add(b, '/b')]);
  const three = [WEB + '/a', WEB + '/b', WEB + '/old'];
  ok(
    'both adding one at once',
    await until(async () => (await urls(b)) === three.join() && (await urls(a)).includes('/b'), 8),
    await urls(b),
  );
  await b.fill('#set .addon input', WEB + '/a/manifest.json');
  await b.click('#set .addon button');
  ok(
    'the same one twice stays one',
    await until(async () => (await b.locator('#set .us', { hasText: 'Addon a' }).count()) === 1, 5),
  );
  await until(async () => (await b.inputValue('#set .addon input')) === '', 5);
  await b.fill('#set .addon input', WEB + '/c/torbox=0123456789abcdef');
  await b.click('#set .addon button');
  ok(
    'a key asks first',
    (await b
      .getByText('Only on this device')
      .isVisible()
      .catch(() => false)) || (await until(() => b.getByText('Only on this device', { exact: true }).isVisible(), 5)),
  );
  await b.getByText('Only on this device', { exact: true }).click();
  await until(async () => (await urls(b)).includes('torbox'), 5);
  ok('and then stays here', !(await urls(a)).includes('torbox'));
  await a.locator('#set .us', { hasText: 'Share Mine' }).getByText('Share', { exact: true }).click();
  ok('unless you share it after all', await until(async () => (await urls(b)).includes('realdebrid'), 5));
  await b.locator('#set .us', { hasText: 'Addon o' }).getByText('Remove').click();
  ok('removing is for both', await both(async p => !(await urls(p)).includes('/old')));
  await a.click('#setx');
  await b.click('#setx');
  await b.locator('#series .card').click();
  await b.getByText('Season 1').click();
  await b.locator('#ieps .ep', { hasText: 'Two' }).locator('button').first().click();
  ok('the partner’s addon works here', await until(async () => /V 1080p/.test(await b.innerText('#ieps')), 8));
  await b.click('#home');

  /* what the other side may not send */
  const odd = await b.do(web => {
    window.ANY_ADDON = false;
    const n = mem.addons.length;
    addonsGot(
      [
        'http://1.2.3.4/x',
        'https://192.168.1.1/x',
        'https://router.local/x',
        'https://[::1]/x',
        'https://localhost/x',
        'javascript:1',
        7,
        null,
      ].map(url => ({ url, query: '', name: 'x', at: Date.now() })),
    );
    addonsGot([null, 5]);
    titlesGot([{ id: '../../x', name: 'x', at: Date.now() }, null, { id: 'tt5"onerror=1', at: Date.now() }]);
    tiesGot([{ h: 'zz', id: 'tt5', at: Date.now() }, { h: 'a'.repeat(40), id: 'bad', at: Date.now() }, null]);
    const good = mem.addons.length === n;
    addonsGot([{ url: 'https://example.invalid/x', query: '', name: 'Far', at: Date.now() }]);
    return [good, mem.addons.length - n, mem.titles.length, mem.ids.some(x => x.h[0] === 'a' || x.h === 'zz')].join();
  }, WEB);
  ok('odd things from the other side are refused', odd === 'true,1,1,false', odd);
  ok('an addon that doesn’t answer isn’t used', await b.do(() => !usable().some(a => a.name === 'Far')));

  /* removing, while the other is away; offline */
  await b.close();
  await a.locator('#series .card').click();
  await a.locator('#ibtns').getByText('Remove', { exact: true }).click();
  await a.locator('#iask').getByText('Remove', { exact: true }).click();
  await a.click('#home');
  ok('removing a show', await until(async () => !(await names(a, 'series')).length, 5));
  b = await visit(two);
  await connected(b);
  ok('for both', await until(async () => !(await b.do(() => liveTitles().length)), 10));
  await b.do(() => getDetails({ id: 'tt1', type: 'series' }));
  down = true;
  await b.do(() => {
    titleAdd({ id: 'tt1', type: 'series', name: 'Long Show', year: '2020-' });
    homeTab = 'series';
    drawHome();
  });
  await b.locator('#series .card').click();
  ok(
    'offline, details seen before are still there',
    await until(async () => /★ 9\.0/.test(await b.innerText('#ifacts')) && /Fresh/.test(await b.innerText('#ieps')), 5),
  );
  await b.do(() => openTitle({ id: 'tt999', type: 'series', name: 'Unknown Show' }));
  ok(
    'and others say why they’re empty',
    await until(async () => /can’t be loaded/.test(await b.innerText('#iload')), 6),
  );
  ok('no errors on the pages', !errors.length, errors.join(' | '));
  process.exit();
})().catch(e => {
  console.log('FAIL the test itself', e.stack);
  process.exit(1);
});
