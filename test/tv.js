// The page on a pretend TV, used with only the remote's keys, together with a partner's laptop and your own.
// npm run build, then: node test/tv.js. SHOTS=folder keeps pictures.
const fs = require('fs'),
  path = require('path');
const { chromium } = require('playwright');
const { nap, ok, until, temp, makeFilm, share, introduce, wayIn, pretendPlayer, Engine } = require('./kit');

const FLAGS = [
  '--autoplay-policy=no-user-gesture-required',
  '--disable-features=WebRtcHideLocalIpsWithMdns,LocalNetworkAccessChecks',
];
const MEET = { host: '127.0.0.1', port: 9960, path: '/', secure: false, config: { iceServers: [] } };
const H = n => n.toString(16).padStart(40, 'c');
const text = (page, id) => page.evaluate(id => document.getElementById(id).textContent, id);
const film = page => page.inside(() => ({ at: v.currentTime, now: Date.now() / 1000, paused: v.paused }));
const on = page => page.inside(() => !$('app').hidden && !!conn?.open && them.known);
const loaded = page => page.inside(() => ready && v.readyState >= 3);

(async () => {
  introduce(MEET.port);
  const what = makeFilm(path.join(temp(), 'Test Film 2026.mkv'), { seconds: 150, rate: 6 });
  const seed = await share(what, 9961);
  const [e1, e2, e3] = await Promise.all([
    new Engine(8971, { MOVIEDATE_PHONE: '1', MOVIEDATE_TV: '1' }).start(),
    new Engine(8972).start(),
    new Engine(8973).start(),
  ]);
  const browser = await chromium.launch({ args: FLAGS }),
    errors = [];
  const visit = async (engine, isTv) => {
    const page = await (await browser.newContext({ viewport: isTv ? { width: 960, height: 540 } : null })).newPage();
    page.on('pageerror', e => errors.push(e.stack));
    if (isTv && !process.env.OLD_PLAYER) await page.addInitScript(`window.movieApp = (${pretendPlayer})()`);
    await page.addInitScript(
      ([meet, isTv]) => {
        window.PEER_CONFIG = meet;
        window.test = { keyboard: 0, awake: null, installs: [] };
        if (isTv)
          window.MovieDatePhone = {
            ...window.movieApp,
            ...{ tv: () => true, ask: () => true, busy() {}, metered: () => false, found() {} },
            keyboard: () => window.test.keyboard++,
            awake: x => (window.test.awake = x),
            install: x => window.test.installs.push(x),
          };
      },
      [MEET, isTv],
    );
    await wayIn(page, engine.url);
    await page.goto(engine.url);
    await until(() => page.inside(() => !!helper), 10);
    return page;
  };
  const tv = await visit(e1, true);
  const press = async (...keys) => {
    for (const k of keys) {
      await tv.keyboard.press(k);
      await nap(40);
    }
  };
  const now = () => tv.inside(() => (document.activeElement === document.body ? '' : tvName(document.activeElement)));
  const settled = async () => {
    await nap(700);
    return now();
  };
  const back = () => tv.evaluate(() => window.goBack());
  const shot = name => process.env.SHOTS && tv.screenshot({ path: `${process.env.SHOTS}/tv-${name}.png` });
  const type = async words => {
    const before = await tv.evaluate(() => window.test.keyboard);
    await press('Enter');
    const opened = (await tv.evaluate(() => window.test.keyboard)) === before + 1;
    await tv.keyboard.type(words);
    await press('Enter');
    return opened;
  };
  // Goes to every button from every other one. Which can't be reached, aren't fully on the screen, or lead nowhere?
  const walk = async where => {
    await settled();
    await shot(where.replace(/\W+/g, '-'));
    const bad = await tv.inside(async () => {
      const start = document.activeElement,
        all = tvAll(),
        seen = new Set([start]),
        todo = [start],
        out = [],
        id = e => tvName(e).slice(0, 25);
      if (!all.includes(start)) return ['nothing selected'];
      while (todo.length) {
        const from = todo.pop();
        for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
          tvPick(from);
          tvMove(key);
          const to = document.activeElement;
          if (!seen.has(to)) {
            seen.add(to);
            todo.push(to);
          }
        }
        tvPick(from);
        const r = from.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth)
          out.push('off screen: ' + id(from));
      }
      for (const e of all) if (!seen.has(e)) out.push('out of reach: ' + id(e));
      tvPick(start);
      return out;
    });
    ok(`${where}: every button can be reached and seen`, !bad.length, bad.join(', '));
  };

  // First time
  await walk('first time');
  ok('starts at your name', (await now()) === 'name');
  await press('ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp');
  ok('passing over text doesn’t open the keyboard', (await tv.evaluate(() => window.test.keyboard)) === 0);
  ok('OK opens the keyboard', (await type('Ann')) && (await now()) === 'code', await now());
  await type('ABCDEFGH23');
  ok('name and code are enough', await until(() => tv.inside(() => !$('app').hidden), 5));

  const her = await visit(e2);
  await her.fill('#name', 'Ben');
  await her.fill('#code', 'ABCDEFGH23');
  await her.click('#join');
  ok('meets the partner', await until(async () => (await on(tv)) && (await on(her)), 40));

  // A home screen with things on it
  await tv.inside(
    list => {
      mem.watch = list;
      keep('watch');
      homeTab = 'movies';
      drawHome();
    },
    Array.from({ length: 14 }, (_, i) => ({
      ...{ k: H(i + 1), uri: `magnet:?xt=urn:btih:${H(i + 1)}`, title: `Film number ${i + 1}`, single: true, i: 0 },
      ...{ tv: false, by: 'x', at: Date.now() - i * 1000 },
    })),
  );
  await walk('home');
  await tv.inside(() => tvPick($('magnet')));
  await press('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight');
  const card = await now();
  ok('down and right to a poster', /Film number/.test(card), card);
  await tv.inside(() => {
    mem.watch = mem.watch.map(x => ({ ...x }));
    drawHome();
  });
  ok('stays there when the list is drawn again', (await settled()) === card, await now());
  await press('Enter');
  await until(() => tv.inside(() => view === 'info'), 5);
  await walk('a movie');
  await back();
  ok('Back returns to the same poster', (await settled()) === card, await now());

  // Versions: what the TV's chip can't play goes last
  const order = await tv.inside(() => {
    const x = (name, seeds) => version({ infoHash: 'a'.repeat(40), name, title: `${name}\n👤 ${seeds}` });
    return [
      x('Film 2160p HEVC', 900),
      x('Film 1080p x264 10bit', 800),
      x('Film 1080p x265 10bit', 700),
      x('Film 1080p AV1', 600),
      x('Film 1080p x264', 50),
      x('Film 720p', 40),
    ]
      .map(v => (v.heavy ? 'heavy' : 'fine'))
      .join();
  });
  ok('versions too heavy for this TV are known', order === 'heavy,heavy,heavy,heavy,fine,fine', order);

  // Settings, with a list to choose from
  await tv.inside(() => $('setb').click());
  await nap(500);
  await walk('settings');
  const set = await e1.get('settings');
  ok('it chooses the playback settings itself', set.conns === 20 && set.save === 0 && set.stay === 0);
  ok('a movie gets at most 1 GB', set.cache <= 1000 && set.cache >= 300, `${set.cache} MB`);
  await e1.post('settings', { cache: 8000, conns: 200 });
  ok('also when something else was saved before', (await e1.get('settings')).conns === 20);
  const offered = await tv.inside(() =>
    [...document.querySelectorAll('#setl select, #setl input')].map(x => x.id).join(),
  );
  ok('only the settings that matter', /^set-name,set-seat(,[^,]*)?$/.test(offered), offered);
  await tv.inside(() => tvPick($('set-seat')));
  await press('Enter');
  await walk('a choice');
  await press('ArrowDown', 'Enter');
  ok('a choice is saved', await until(() => tv.inside(() => mem.us.seat === 1), 3));
  ok('and stays selected', (await settled()) === 'set-seat', await now());
  ok('nothing that needs a file picker', !/Change folder/.test(await text(tv, 'setl')));
  await back();
  ok('Back closes it', !(await tv.inside(() => $('set').open)) && (await settled()) !== '');

  // Chat from the home screen
  await tv.inside(() => tvPick($('chatbtn')));
  await press('Enter');
  await walk('chat');
  await tv.inside(() => tvPick($('msg')));
  await type('Hello from the couch');
  ok('a message arrives', await until(async () => /from the couch/.test(await text(her, 'log')), 5));
  await back();

  // Something to watch
  await tv.inside(() => tvPick($('magnet')));
  await type(seed.uri);
  await until(() => tv.inside(() => view === 'info' && !!document.querySelector('#ibtns .main')), 30);
  ok('no download for later on a TV', !/Download/.test(await text(tv, 'ibtns')), await text(tv, 'ibtns'));
  await settled();
  const main = () => tv.inside(() => document.activeElement.closest('#ibtns .main') !== null);
  ok('the movie’s main button is ready to press', await main(), await now());
  await tv.inside(() => tvPick(document.querySelector('#ibtns .main')));
  await press('Enter');
  await her.click('#inv button', { timeout: 30000 });
  ok('both have the movie', await until(async () => (await loaded(tv)) && (await loaded(her)), 60));
  const chipped = !process.env.OLD_PLAYER;
  const whole = await tv.inside(() => {
    const f = window.pretend?.film || $('v');
    return [stage.clientWidth, stage.clientHeight, f.clientWidth, f.clientHeight].join();
  });
  ok('it fills the whole screen', whole === '960,540,960,540', whole);
  if (chipped) {
    const opened = await tv.evaluate(() => window.pretend.opened);
    ok('Android’s own player has it, untouched', opened.length === 1 && /\/raw\//.test(opened[0].url), opened[0].url);
    ok(
      'and shows through the page',
      await tv.inside(() => getComputedStyle(stage).backgroundColor === 'rgba(0, 0, 0, 0)'),
    );
  }
  await nap(1500);
  await shot('ready');
  await press('Enter');
  await until(async () => (await film(tv)).at > 5 && (await film(her)).at > 5, 40);
  const apart = async () => {
    const [x, y] = await Promise.all([film(tv), film(her)]);
    return Math.round((x.at - x.now - (y.at - y.now)) * 1000);
  };
  let gap = await apart();
  ok('OK plays, in sync', !(await film(tv)).paused && Math.abs(gap) < 200, `${gap} ms apart`);
  ok('the screen stays on', (await tv.evaluate(() => window.test.awake)) === true);
  const at = (await film(her)).at;
  await press('ArrowRight', 'ArrowRight');
  ok('right skips, for both', await until(async () => (await film(her)).at > at + 18, 8));
  await until(async () => !(await film(tv)).paused, 10);
  await press('ArrowUp');
  ok('up selects the reactions', (await now()) === '❤️', await now());
  await walk('the player');
  await press('Enter');
  const flew = big => her.evaluate(b => !!document.querySelector(b ? '.fly.big' : '.fly'), big);
  ok('a reaction arrives', await until(() => flew(false), 3));
  await tv.keyboard.down('Enter');
  await nap(600);
  await tv.keyboard.up('Enter');
  ok('hold OK for a big one', await until(() => flew(true), 3));
  ok('and the movie carries on', !(await film(tv)).paused);
  await tv.inside(() => tvPick($('stkb')));
  await press('Enter');
  await settled();
  ok('stickers open, without a way to make them', !/Add/.test(await text(tv, 'stks')));
  ok('Back closes them', (await back()) && (await tv.inside(() => $('stks').hidden)) && (await now()) === 'stkb');
  ok('Back again leaves only the movie', (await back()) && (await now()) === '' && !(await film(tv)).paused);

  await press('ArrowDown');
  ok('down selects the controls', (await now()) === 'play', await now());
  await tv.inside(() => tvPick($('tvsay')));
  await press('Enter');
  ok('the message box opens', (await now()) === 'msg' && (await tv.isVisible('#msg')));
  await shot('writing');
  await tv.keyboard.type('Popcorn?');
  await press('Enter');
  ok('and sends', await until(async () => /Popcorn/.test(await text(her, 'log')), 5));
  ok('then it’s gone again', !(await tv.isVisible('#msg')));
  await press('ArrowDown');
  await tv.inside(() => tvPick($('cc')));
  await press('Enter');
  await walk('subtitles');
  await shot('subtitles');
  await back();
  ok('Back closes subtitles, not the movie', await tv.inside(() => $('ccp').hidden && view === 'watch'));
  if (chipped) {
    const words = await tv.inside(async () => {
      torrent.info.subs = [
        { n: 0, lang: 'en', codec: 'subrip', text: true },
        { n: 1, lang: 'fr', codec: 'ass', text: true },
      ];
      const t = v.currentTime * 1000;
      window.pretend.cues.push(
        [0, 'srt', t, '1\n00:00:00,000 --> 00:01:00,000\nHello <i>there</i>'],
        [1, 'ass', t, 'Dialogue: 0:00:00:00,0:01:00:00,1,0,Default,,0,0,0,,{\\an8}Bonjour, toi\\NEncore'],
      );
      window.pretend.say();
      const out = [];
      for (const s of torrent.info.subs) {
        inner(s);
        paint();
        out.push($('sub').textContent);
      }
      shift(-70);
      paint();
      out.push($('sub').textContent);
      clearSubs();
      torrent.s = null;
      return out;
    });
    ok(
      'subtitles inside the movie, in every language',
      words.join('|') === 'Hello there|Bonjour, toi\nEncore|',
      words.join('|'),
    );
    const fits = await tv.inside(() => {
      $('crop').click();
      const x = window.pretend.fit;
      setCrop('fit', true);
      return x;
    });
    ok('screen fit is passed on', fits === 'fill', fits);
    const calls = await tv.evaluate(() => window.pretend.rates.length);
    ok('the speed is hardly ever adjusted', calls < 12, `${calls} times`);
  }
  await nap(4500);
  ok(
    'left alone, the controls go away',
    (await now()) === '' && (await tv.inside(() => stage.classList.contains('idle'))),
  );

  await tv.evaluate(() => {
    window.tvMediaKey('MediaPlayPause');
    for (let i = 0; i < 5; i++) window.tvMediaKey('MediaPlayPause', true); // still held down
  });
  ok('the remote’s pause button', await until(async () => (await film(tv)).paused && (await film(her)).paused, 5));
  await nap(500);
  ok('then the TV may rest', (await tv.evaluate(() => window.test.awake)) === false);
  const before = (await film(tv)).at;
  for (let i = 0; i < 20; i++) await tv.keyboard.down('ArrowLeft');
  await tv.keyboard.up('ArrowLeft');
  await nap(300);
  const skipped = before - (await film(tv)).at;
  ok('a held button can’t skip through the whole movie', skipped > 5 && skipped < 35, `${skipped.toFixed(1)} s`);

  // Over to the laptop and back
  const laptop = await visit(e3);
  await laptop.fill('#name', 'Ann');
  await laptop.fill('#code', 'ABCDEFGH23');
  await laptop.click('#join');
  ok('your laptop takes over', await until(async () => (await on(laptop)) && (await on(her)), 30));
  await until(() => tv.inside(() => !$('pairmsg').hidden), 10);
  await walk('used on another device');
  await press('Enter');
  ok(
    'and OK brings it back to the TV',
    await until(async () => (await on(tv).catch(() => false)) && (await on(her)), 30),
  );
  await tv.inside(() => tvPick(document.querySelector('#inv button')));
  if (await tv.inside(() => view === 'home')) await press('Enter');
  ok('with the movie', await until(() => loaded(tv), 40));
  if (chipped) {
    const again = await tv.evaluate(() => window.pretend.opened.length);
    await tv.inside(() => {
      window.pretend.refuse = ['whole'];
      torrent.how = 'whole';
      chip.say('trouble');
    });
    ok('sound it can’t play is converted', await until(() => loaded(tv), 20));
    const next = (await tv.evaluate(() => window.pretend.opened)).slice(again);
    ok('and only the sound', next.length === 1 && /mse\/.*&x=0/.test(next[0].url), next.map(x => x.url).join(' '));
    await tv.inside(() => {
      window.pretend.refuse = ['whole', 'sound'];
      chip.say('trouble');
    });
    ok(
      'otherwise the page plays it',
      await until(() => tv.inside(() => ready && !chip.on && $('v').readyState >= 3), 30),
    );
    await tv.evaluate(() => (window.pretend.refuse = []));
    const last = await tv.inside(() => {
      drawSettings();
      return $('set-last').textContent;
    });
    ok('Settings tells how it was played', /^Browser player/.test(last), last);
    const why = await text(tv, 'set-ended');
    ok('and why the app closed by itself', /not enough memory/.test(why), why);
  }
  await back();
  ok('Back goes home', (await tv.inside(() => view)) === 'home');

  // Closing the app, which asks the page to close the movie first
  const pieces = () => fs.readdirSync(e1.dir + '/movies', { recursive: true }).filter(n => /\/\d+$/.test(n)).length,
    had = pieces(),
    place = await tv.inside(() => here());
  await tv.evaluate(() => window.tvClosed());
  ok('closing the app deletes the movie', had > 0 && (await until(() => !pieces(), 10)), had);
  ok('and the page lets go of it', await tv.inside(() => !torrent && !pack && !ready));
  const kept = await tv.inside(() => Math.max(...mem.recent.map(x => x.pos)));
  ok('but not your place', place > 0 && Math.abs(kept - place) < 5, `${kept} ${place}`);

  // A new version
  await tv.inside(() => {
    upd = { latest: '9.9', itself: true, state: 'fetched', file: '/x/MovieDate.apk' };
    drawUpdate();
    installIt();
    installIt();
  });
  ok(
    'a new version is handed over once',
    (await tv.evaluate(() => window.test.installs.join())) === '/x/MovieDate.apk',
  );
  ok('and can be asked for again', /Install/.test(await text(tv, 'upd')));

  ok('no errors on the pages', !errors.length, errors.join(' | '));
  await browser.close();
  await Promise.all([e1.stop(), e2.stop(), e3.stop()]);
  process.exit();
})().catch(e => {
  console.log('FAIL', e.stack);
  process.exit(1);
});
