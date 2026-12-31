// The home screen, with a made-up library: every state a movie can be in, shows from several links, and lists from version 2.9.
// npm run build, then: node test/home.js [folder for pictures]. MAKING=safari: in Safari's engine.
const fs = require('fs');
const { chromium, webkit } = require('playwright');
const { nap, ok, until, Engine } = require('./kit');
const pictures = process.argv[2];

const H = n => n.toString(16).padStart(40, 'a');
const link = (n, name) => `magnet:?xt=urn:btih:${H(n)}&dn=${encodeURIComponent(name)}`;
const T = 1.7e12;
const plan = (n, i, title, ep, name, more) => ({
  ...{ k: `${H(n)}-${i}`, uri: link(n, name), i, hash: H(n), title, ep, size: 2e9, by: 'x', at: T + n * 1000 + i },
  ...more,
});
const file = (n, i, name, title, many) => ({
  ...{ k: `${H(n)}-${i}`, uri: link(n, title), i, name, path: name, size: 3e9, title, many, at: T + n * 1000 + i },
});
const seen = (n, i, title, ep, name, more) => ({
  ...{ hash: H(n), uri: link(n, name), i, name: name + '.mkv', size: 5, title, ep, pos: 3000, dur: 6000, end: false },
  ...{ next: null, at: T + n * 1000 + 500, ...more },
});
const LONG = 'The Extraordinarily Long And Winding Story Of A Film Whose Title Never Seems To End At All, Part One';
const memory = {
  us: { name: 'Ann', room: 'ABCDEFGHJK', partner: 'Ben', seat: 0 },
  recent: [
    seen(1, 0, 'Heat', '', 'Heat.1995.1080p'),
    seen(20, 3, 'Dark', 'S1 E4: Double Lives', 'Dark.S01.1080p', { at: T + 9e6 }),
    seen(21, 0, 'Severance', 'S2 E1: Hello', 'Severance.S02', { end: true, next: { i: 1, ep: 'S2 E2: Goodbye' } }),
    seen(2, 0, 'Finished Film', '', 'Finished.Film.2020', { end: true }),
  ],
  plan: [
    plan(3, 0, 'Dune 2021', '', 'Dune.2021.2160p'),
    plan(4, 0, 'Loading Film', '', 'Loading.Film.2024'),
    plan(5, 0, 'Partner Pick', '', 'Partner.Pick.2024'),
    plan(20, 4, 'Dark', 'S1 E5: Truths', 'Dark.S01.1080p'),
    plan(22, 0, 'Dark', '', 'Dark.S02E01.1080p.WEB'), // one episode on its own, from another link
    plan(23, 1, 'Iron Man Collection', 'Episode 2: Iron Man 2 2010', 'Iron Man Collection'),
    plan(6, 0, 'Dropped', '', 'Dropped', { gone: true }),
  ],
  watch: [
    { k: H(7), uri: link(7, 'Alien.1979'), title: 'Alien', single: true, i: 0, by: 'x', at: T + 7000 },
    { k: H(3), uri: link(3, 'Dune.2021.2160p'), title: 'Dune 2021', single: true, i: 0, by: 'x', at: T + 3000 }, // twice
    { k: H(24), uri: link(24, 'Old Show'), title: 'Old Show', single: false, i: -1, by: 'x', at: T + 24 }, // from 2.9
    { k: H(25), uri: link(25, 'Film Pack'), title: 'Film Pack', single: false, tv: false, i: -1, by: 'x', at: T + 25 },
    { k: H(8), uri: link(8, '12 Angry Men 1957'), title: '12 Angry Men 1957', single: true, i: 0, by: 'x', at: T + 8 },
    { k: H(9), uri: link(9, LONG), title: LONG, single: true, i: 0, by: 'x', at: T + 9 },
  ],
  history: [
    {
      k: H(2) + '-0',
      uri: link(2, 'Finished'),
      i: 0,
      hash: H(2),
      title: 'Finished Film',
      ep: '',
      at: T,
      heart: { 1: true },
      note: {},
    },
    {
      k: H(20) + '-2',
      uri: link(20, 'Dark.S01'),
      i: 2,
      hash: H(20),
      title: 'Dark',
      ep: 'S1 E3',
      at: T,
      heart: {},
      note: {},
    },
  ],
};
const ready = {
  list: [
    { k: H(3) + '-0', got: 1 },
    { k: H(4) + '-0', got: 0.4, down: 3e6, peers: 4 },
    { k: H(20) + '-4', got: 1 },
  ],
  saved: [
    file(3, 0, 'Dune.2021.2160p.mkv', 'Dune', false),
    file(10, 0, 'Only.A.File.2019.1080p.mkv', 'Only.A.File', false),
    file(20, 4, 'Dark.S01E05.Truths.mkv', 'Dark.S01.1080p', true),
  ],
  copying: false,
};

(async () => {
  const engine = await new Engine(8861).start();
  await engine.post('memory', memory);
  const browser = await (process.env.MAKING === 'safari' ? webkit : chromium).launch(),
    errors = [],
    sent = [];
  const visit = async (size, data = ready, where = engine) => {
    const page = await (await browser.newContext({ viewport: size, deviceScaleFactor: 2 })).newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.PEER_CONFIG = { host: '127.0.0.1', port: 9, secure: false };
      window.TITLE_SEARCH = window.POSTERS = 'http://127.0.0.1:9'; // nobody there: everything has to work without posters
    });
    await page.route('**/ready', r => r.fulfill({ json: data }));
    await page.route('**/plan', r => {
      const x = JSON.parse(r.request().postData());
      sent.push(x);
      const hash = /btih:(\w+)/.exec(x.uri)[1],
        k = `${hash}-${x.i}`;
      data = {
        ...data,
        list: data.list.filter(y => y.k !== k),
        saved: x.keep ? data.saved : data.saved.filter(y => y.k !== k),
      };
      return r.fulfill({ json: data });
    });
    await page.goto(where.url);
    await page.waitForSelector('#tabs button');
    if (data.saved.length) await page.evaluate(d => took(d), data);
    return page;
  };
  const wide = { width: 1100, height: 760 };
  const page = await visit(wide);
  const shot = async (p, name) => pictures && (await p.screenshot({ path: `${pictures}/${name}.png` }));
  // A card says its name and how it stands; its page has the button.
  const list = (id, p = page) =>
    p.evaluate(
      id =>
        [...document.getElementById(id).children].map(e =>
          [e.querySelector('h3').textContent, e.querySelector('p').textContent, e.querySelector('button').title].join(
            ' | ',
          ),
        ),
      id,
    );
  const nowbox = () =>
    page.evaluate(() =>
      [...document.getElementById('nowbox').children].map(e =>
        ['h3', 'p', '.main'].map(x => e.querySelector(x).textContent).join(' | '),
      ),
    );
  const card = (title, id = 'movies') =>
    page.locator(`#${id} > .card`, { has: page.getByRole('heading', { name: title, exact: true }) });
  const visitPage = async (title, id) => {
    await card(title, id).click();
    return page.innerText('#ibtns');
  };
  const home = () => page.click('#home');
  const tab = (name, p = page) => p.locator('#tabs button', { hasText: name }).click();
  const has = (rows, title, ...words) => {
    const hits = rows.filter(r => r.startsWith(title + ' | '));
    return hits.length === 1 && words.every(w => hits[0].includes(w));
  };
  await page.evaluate(p => receive({ t: 'prog', p }), { [H(3) + '-0']: 100 });

  const top = await nowbox();
  ok(
    'Continue shows the last thing you didn’t finish',
    top.length === 1 && /^Dark: S1 E4.*50:00 left \| Continue/.test(top[0]),
    top[0],
  );
  let movies = await list('movies');
  for (const [title, ...words] of [
    ['Heat', '50:00 left'],
    ['Dune 2021', 'Ready on both sides'],
    ['Loading Film', 'Downloading 40%', 'MB/s'],
    ['Partner Pick', 'Not on this device yet'],
    ['Alien', 'Saved for later'],
    ['Only A File 2019', 'On this device'],
    ['Iron Man 2 2010', 'Not on this device yet'],
    ['Film Pack', 'Saved for later'],
    ['12 Angry Men 1957', 'Saved for later'],
  ])
    ok(`movies: ${title}, once`, has(movies, title, ...words), movies.find(r => r.startsWith(title)) || '');
  ok('and nothing else', movies.length === 10, movies.join(' / '));
  const flags = await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('#movies .card')].map(c => [
        c.querySelector('h3').textContent,
        c.querySelector('.flag').textContent + (c.querySelector('progress').hidden ? '' : ' bar'),
      ]),
    ),
  );
  ok(
    'posters show progress, a tick, and downloads',
    flags.Heat === ' bar' && flags['Dune 2021'] === '✓' && flags['Loading Film'] === '40%' && flags.Alien === '',
    JSON.stringify(flags),
  );
  for (const [title, button] of [
    ['Heat', 'Continue'],
    ['Dune 2021', 'Watch'],
    ['Alien', 'Watch'],
    ['Film Pack', 'Choose'],
  ]) {
    const buttons = await visitPage(title);
    ok(`${title}: ${button}`, buttons.startsWith(button), buttons.replace(/\n+/g, ', '));
    await home();
  }
  await visitPage('Loading Film');
  const sides = (await page.innerText('#ieps .two')).replace(/\s+/g, ' ');
  ok('its page shows both downloads', /You 40% Ben –/.test(sides), sides);
  await home();
  await shot(page, 'movies');
  await tab('Series');
  const series = await list('series');
  ok('one row for a show from two links', has(series, 'Dark', 'S1 E4', '50:00 left'), series.join(' / '));
  ok('a finished episode offers the next', has(series, 'Severance', 'S2 E2'));
  ok('a show saved in 2.9 is still a show', has(series, 'Old Show', 'Saved for later') && series.length === 3);
  ok('Next episode on its page', /^Next episode/.test(await visitPage('Severance', 'series')));
  await home();
  ok('Choose for a whole link', /^Choose/.test(await visitPage('Old Show', 'series')));
  await home();
  ok('Continue on its page', /^Continue/.test(await visitPage('Dark', 'series')));
  const eps = async () => (await page.locator('#ieps .ep b').allTextContents()).join();
  const first = await eps();
  await page.locator('#ichips').getByText('Season 2').click();
  ok('its episodes are in order, by season', first === '4,5' && (await eps()) === '1', `${first} / ${await eps()}`);
  await page.locator('#ichips').getByText('Season 1').click();
  await shot(page, 'show');
  await home();
  await shot(page, 'series');
  await tab('History');
  ok(
    'history keeps hearts and notes',
    (await page.locator('#hist .item').count()) === 2 && (await page.locator('#hist .them:visible').count()) === 1,
  );
  await shot(page, 'history');

  // Removing
  await tab('Movies');
  const press = (where, name) => page.locator(where).getByRole('button', { name, exact: true }).click();
  await visitPage('Dune 2021');
  await press('#ibtns', 'Remove');
  ok(
    'Remove only asks',
    sent.length === 0 && (await page.isVisible('#iask .ask')),
    await page.innerText('#iask .ask p'),
  );
  await shot(page, 'remove');
  await page.evaluate(d => took(d), ready);
  await nap(300);
  ok('and stays open while numbers change', await page.isVisible('#iask .ask'));
  await press('#iask', 'Cancel');
  await nap(300);
  ok('Cancel changes nothing', sent.length === 0 && !(await page.locator('#iask .ask').count()));
  await press('#ibtns', 'Remove');
  await press('#iask', 'Remove, keep the file');
  await nap(400);
  await home();
  ok(
    'keeping the file keeps it',
    sent.length === 1 &&
      sent[0].keep === true &&
      !sent[0].on &&
      has(await list('movies'), 'Dune 2021', 'On this device'),
  );
  await visitPage('Dune 2021');
  await press('#ibtns', 'Remove');
  await page.locator('#iask').getByText('Delete the file').click();
  await nap(400);
  ok('a movie that’s gone closes its page', await page.isVisible('#homev'));
  ok(
    'Delete deletes that one file',
    sent.length === 2 && sent[1].keep === false && sent[1].uri.includes(H(3)) && !(await card('Dune 2021').count()),
  );
  const drop = async title => {
    await visitPage(title);
    await press('#ibtns', 'Remove');
    const says = await page.innerText('#iask .ask');
    await press('#iask', 'Remove');
    await nap(400);
    return says;
  };
  ok('no file, so no question about one', !/file/.test(await drop('Alien')));
  ok('removing a saved movie', !(await card('Alien').count()) && sent.length === 2);
  await drop('Film Pack');
  ok('removing a saved link with several videos', !(await card('Film Pack').count()));
  await drop('Heat');
  ok('removing an unfinished movie', !(await card('Heat').count()));
  await tab('Series');
  await visitPage('Dark', 'series');
  await page.getByLabel('More for episode 5').click();
  await page
    .locator('#ieps .sub')
    .getByLabel(/^Remove S1 E5/)
    .click();
  await page.locator('#ieps .sub').getByText('Remove and delete the file').click();
  await nap(400);
  ok('removing one episode leaves the rest', sent.length === 3 && (await eps()) === '4', await eps());
  await press('#ibtns', 'Remove');
  await press('#iask', 'Remove');
  await nap(400);
  ok(
    'removing a show removes all of it',
    !(await card('Dark', 'series').count()) && !(await page.locator('#nowbox', { hasText: 'Dark' }).count()),
  );
  ok('but not other files', (await tab('Movies'), has(await list('movies'), 'Only A File 2019', 'On this device')));

  // Things your partner adds
  await page.evaluate(x => planGot([x]), { ...plan(30, 2, 'New Show', 'S1 E1', 'New.Show.S01'), at: Date.now() });
  ok('an episode from your partner opens Series', await page.locator('#p-series').isVisible());
  await page.evaluate(x => watchGot([x]), {
    ...memory.watch[0],
    k: H(31),
    uri: link(31, 'New.Film.2024'),
    title: 'New Film',
    at: Date.now(),
  });
  ok('a movie from your partner opens Movies', await page.locator('#p-movies').isVisible());

  // The cat
  await page.evaluate(() => {
    setView('watch');
    document.getElementById('stage').style.background = '#345';
  });
  const button = x => page.locator(`#emo button[data-x="${x}"]`);
  await button('cat').click();
  await button('cat').click({ delay: 600 }); // held
  await button('🔥').click();
  await nap(700);
  const cats = await page.evaluate(() =>
    [...document.querySelectorAll('.fly')].map(f => {
      const c = f.querySelector('.cat');
      return c ? [c.offsetHeight, getComputedStyle(c).animationName, f.textContent].join() : f.textContent;
    }),
  );
  ok('the cat dances, small and big, next to the others', cats.join('|') === '96,dance,|220,dance,|🔥', cats.join('|'));
  await shot(page, 'cat');

  // Other screens
  for (const [name, size] of [
    ['phone', { width: 384, height: 780 }],
    ['phone-sideways', { width: 780, height: 384 }],
  ]) {
    const p = await visit(size);
    const over = await p.evaluate(
      () => document.querySelector('#homev').scrollWidth - document.querySelector('#homev').clientWidth,
    );
    ok(`fits a ${name}`, over <= 0, `${over} px too wide`);
    await shot(p, name);
    await tab('Series', p);
    await shot(p, name + '-series');
    await p.locator('#series .card').first().click();
    const wide = await p.evaluate(() => infov.scrollWidth - infov.clientWidth);
    ok('and so does a show’s page', wide <= 0, `${wide} px too wide`);
    await shot(p, name + '-show');
  }
  const fresh = await new Engine(8862).start();
  await fresh.post('memory', { us: memory.us });
  const none = await visit(wide, { list: [], saved: [], copying: false }, fresh);
  ok(
    'an empty home screen explains itself',
    /No movies yet/.test(await none.innerText('#empty')) && (await none.locator('#tabs button').count()) === 3,
  );
  await shot(none, 'empty');
  await fresh.post('memory', {
    watch: Array.from({ length: 40 }, (_, i) => ({
      ...memory.watch[0],
      k: H(100 + i),
      uri: link(100 + i, 'F'),
      title: 'Film ' + i,
    })),
  });
  const many = await visit(wide, { list: [], saved: [], copying: false }, fresh);
  ok('forty movies', (await many.locator('#movies .card').count()) === 40);
  ok('no errors on the page', !errors.length, errors.join('; '));
  await browser.close();
  await engine.stop();
  await fresh.stop();
  process.exit();
})().catch(e => {
  console.log('FAIL the test itself', e.message);
  process.exit(1);
});
