// The home screen, with a made-up library: every state a movie can be in, shows from several links, and lists from version 2.9.
// npm run build, then: node test/home.js [folder for pictures]
const fs = require('fs');
const { chromium } = require('playwright');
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
  const browser = await chromium.launch(),
    errors = [],
    sent = [];
  const visit = async (size, data = ready, where = engine) => {
    const page = await (await browser.newContext({ viewport: size, deviceScaleFactor: 2 })).newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.PEER_CONFIG = { host: '127.0.0.1', port: 9, secure: false };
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
  const list = (id, p = page) =>
    p.evaluate(
      id =>
        [...document.getElementById(id).children].map(e =>
          [
            e.querySelector('h3').textContent,
            e.querySelector('p').textContent,
            e.querySelector('.main').textContent,
          ].join(' | '),
        ),
      id,
    );
  const tab = (name, p = page) => p.locator('#tabs button', { hasText: name }).click();
  const has = (rows, title, ...words) => {
    const hits = rows.filter(r => r.startsWith(title + ' | '));
    return hits.length === 1 && words.every(w => hits[0].includes(w));
  };
  await page.evaluate(p => receive({ t: 'prog', p }), { [H(3) + '-0']: 100 });

  const top = await list('nowbox');
  ok(
    'Continue shows the last thing you didn’t finish',
    top.length === 1 && /^Dark: S1 E4.*50:00 left \| Continue/.test(top[0]),
    top[0],
  );
  let movies = await list('movies');
  for (const [title, ...words] of [
    ['Heat', '50:00 left', 'Continue'],
    ['Dune 2021', 'Ready on both sides', 'Watch'],
    ['Loading Film', 'Downloading 40%', 'MB/s'],
    ['Partner Pick', 'Not on this device yet'],
    ['Alien', 'Saved for later', 'Watch'],
    ['Only A File 2019', 'On this device'],
    ['Iron Man 2 2010', 'Not on this device yet'],
    ['Film Pack', 'Saved for later', 'Choose'],
    ['12 Angry Men 1957', 'Saved for later'],
  ])
    ok(`movies: ${title}, once`, has(movies, title, ...words), movies.find(r => r.startsWith(title)) || '');
  ok('and nothing else', movies.length === 10, movies.join(' / '));
  await shot(page, 'movies');
  await tab('Series');
  const series = await list('series');
  ok('one row for a show from two links', has(series, 'Dark', 'S1 E4', '50:00 left', 'Continue'), series.join(' / '));
  ok('a finished episode offers the next', has(series, 'Severance', 'S2 E2', 'Next episode'));
  ok('a show saved in 2.9 is still a show', has(series, 'Old Show', 'Choose') && series.length === 3);
  const dark = page.locator('#series > .item', { has: page.getByRole('heading', { name: 'Dark', exact: true }) });
  await dark.getByRole('button', { name: 'Episodes', exact: true }).click();
  const eps = await dark.locator('.sub h3').allTextContents();
  ok('its episodes are in order', eps.map(x => x.replace(/:.*/, '')).join() === 'S1 E4,S1 E5,S2 E1', eps.join());
  await shot(page, 'series');
  await tab('History');
  ok(
    'history keeps hearts and notes',
    (await page.locator('#hist .item').count()) === 2 && (await page.locator('#hist .them:visible').count()) === 1,
  );
  await shot(page, 'history');

  // The x
  await tab('Movies');
  const item = title =>
    page.locator('#movies > .item', { has: page.getByRole('heading', { name: title, exact: true }) });
  await item('Dune 2021').getByLabel('Remove Dune 2021').click();
  ok(
    'the x only asks',
    sent.length === 0 && (await item('Dune 2021').locator('.ask').isVisible()),
    await item('Dune 2021').locator('.ask p').innerText(),
  );
  await shot(page, 'remove');
  await page.evaluate(d => took(d), ready);
  ok('and stays open while numbers change', await item('Dune 2021').locator('.ask').isVisible());
  await item('Dune 2021').getByText('Cancel').click();
  ok('Cancel changes nothing', sent.length === 0 && !(await item('Dune 2021').locator('.ask').count()));
  await item('Dune 2021').getByLabel('Remove Dune 2021').click();
  await item('Dune 2021').getByText('Remove, keep the file').click();
  await nap(300);
  ok(
    'keeping the file keeps it',
    sent.length === 1 &&
      sent[0].keep === true &&
      !sent[0].on &&
      has(await list('movies'), 'Dune 2021', 'On this device'),
  );
  await item('Dune 2021').getByLabel('Remove Dune 2021').click();
  await item('Dune 2021').getByText('Delete the file').click();
  await nap(300);
  ok(
    'Delete deletes that one file',
    sent.length === 2 && sent[1].keep === false && sent[1].uri.includes(H(3)) && !(await item('Dune 2021').count()),
  );
  await item('Alien').getByLabel('Remove Alien').click();
  ok('no file, so no question about one', !/file/.test(await item('Alien').locator('.ask').innerText()));
  await item('Alien').getByRole('button', { name: 'Remove', exact: true }).click();
  ok('removing a saved movie', !(await item('Alien').count()) && sent.length === 2);
  await item('Heat').getByLabel('Remove Heat').click();
  await item('Heat').getByRole('button', { name: 'Remove', exact: true }).click();
  ok('removing an unfinished movie', !(await item('Heat').count()));
  await tab('Series');
  await dark.getByLabel('Remove Dark', { exact: true }).click();
  await dark.locator('.ask').first().getByText('Remove and delete').click();
  await nap(300);
  ok(
    'removing a show removes all of it',
    !(await dark.count()) && !(await page.locator('#nowbox', { hasText: 'Dark' }).count()),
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
    await p.getByRole('button', { name: 'Episodes', exact: true }).first().click();
    await shot(p, name + '-series');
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
  ok('forty movies', (await many.locator('#movies .item').count()) === 40);
  ok('no errors on the page', !errors.length, errors.join('; '));
  await browser.close();
  await engine.stop();
  await fresh.stop();
  process.exit();
})().catch(e => {
  console.log('FAIL the test itself', e.message);
  process.exit(1);
});
