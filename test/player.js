// How a movie gets to the screen: as it is, repackaged or converted, and what happens when that goes wrong.
// npm run build, then: node test/player.js (or some parts: ten, pause, stuck, picture, pace, chip)
const fs = require('fs'),
  path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { nap, ok, until, temp, makeFilm, share, wayIn, Engine } = require('./kit');

const FLAGS = ['--autoplay-policy=no-user-gesture-required', '--disable-features=LocalNetworkAccessChecks'];
let browser;
// Opens a movie in a new page. asked: what the page wanted from the converter, 0 for repackaged and 1 for converted.
async function open(engine, seed, before) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  page.asked = [];
  page.on('request', r => {
    const x = /\/mse\/.*&x=(\d)/.exec(r.url());
    if (x) page.asked.push(x[1]);
  });
  page.on('pageerror', e => ok('no error on the page', false, e.message));
  await engine.post('memory', { us: { name: 'Ann', room: 'ABCDEFGHJK', partner: '', seat: 0 } });
  await page.addInitScript("window.PEER_CONFIG={host:'127.0.0.1',port:9,secure:false}");
  if (before) await page.addInitScript(before);
  await wayIn(page, engine.url);
  await page.goto(engine.url);
  await until(() => page.inside(() => !$('app').hidden && view === 'home'));
  await page.inside(uri => void open(uri, 0), seed.uri);
  await until(() => page.inside(() => ready), 40);
  await page.inside(() => S.playing || toggle());
  return page;
}
const state = page =>
  page.inside(() => ({
    at: v.currentTime,
    playing: S.playing,
    paused: v.paused,
    wide: v.videoWidth,
    converting: !!torrent?.converting,
    note: $('note').textContent,
  }));
const plays = (page, from = 0.5) =>
  until(async () => {
    const x = await state(page);
    return x.at > from && !x.paused && x.wide > 0;
  }, 25);

async function ten(engine, film) {
  let page = await open(engine, film);
  ok('a 10-bit movie plays without converting', (await plays(page)) && page.asked.join() === '0', page.asked.join());
  await page.close();

  page = await open(engine, film, () => {
    const real = MediaSource.isTypeSupported;
    MediaSource.isTypeSupported = x => !/avc1\.6e/i.test(x) && real.call(MediaSource, x);
  });
  ok('it’s converted when the browser can’t', (await plays(page)) && page.asked.join() === '1', page.asked.join());
  await page.close();

  page = await open(engine, film, () => {
    const real = MediaSource.isTypeSupported; // knows better once it's asked about exactly this file
    MediaSource.isTypeSupported = x => !/avc1\.6e00(?!28)/i.test(x) && real.call(MediaSource, x);
  });
  ok('or can’t play exactly this one', (await plays(page)) && page.asked.join() === '0,1', page.asked.join());
  await page.close();

  page = await open(engine, film, () => {
    const real = SourceBuffer.prototype.appendBuffer;
    SourceBuffer.prototype.appendBuffer = function (x) {
      if (window.spoil) x = new Uint8Array(x.length).fill(255);
      return real.call(this, x);
    };
    const ask = window.fetch;
    window.fetch = (x, o) => (/&x=1/.test(x) && (window.spoil = false), ask(x, o));
  });
  await plays(page);
  await page.inside(() => {
    window.spoil = true;
    commit(true, 40);
  });
  const again = await until(async () => (await state(page)).converting && (await plays(page, 40.5)), 30),
    x = await state(page);
  ok('when it goes wrong halfway, it’s converted from there', again && x.at < 60, `${x.at.toFixed(1)}, ${page.asked}`);
  await page.close();
}

async function pause(engine, film) {
  const page = await open(engine, film);
  await plays(page);
  // A busy Safari: the pause is told late, and playing starts late.
  const rev = await page.inside(() => {
    const play = v.play.bind(v);
    v.play = () => new Promise(r => setTimeout(r, 900)).then(play);
    addEventListener(
      'pause',
      e => {
        if (e.late) return;
        e.stopImmediatePropagation();
        setTimeout(() => v.dispatchEvent(Object.assign(new Event('pause'), { late: true })), 600);
      },
      true,
    );
    commit(true, 30, 'skipped');
    return S.rev;
  });
  await nap(2500);
  const x = await state(page);
  ok(
    'after a skip the movie carries on, also in a slow browser',
    x.playing && !x.paused && x.at > 30 && (await page.inside(() => S.rev)) === rev,
  );
  await page.inside(() => v.pause());
  ok('a headset button still pauses', await until(async () => !(await state(page)).playing, 3));
  await page.inside(() => toggle());
  await nap(2500);
  await page.inside(() => v.pause());
  ok('and again', await until(async () => !(await state(page)).playing, 3));
  await page.close();
}

// Safari: a skip that never finishes, although that part is loaded
async function stuck(engine, film) {
  for (const [name, cure] of [
    ['a skip that hangs is asked again', 'again'],
    ['or else the movie opens again there', 'open'],
  ]) {
    const page = await open(engine, film);
    await plays(page);
    await page.inside(cure => {
      let hangs = true,
        asked = 0;
      const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
      Object.defineProperty(v, 'seeking', { configurable: true, get: () => hangs });
      Object.defineProperty(v, 'readyState', { configurable: true, get: () => (hangs ? 1 : 4) });
      Object.defineProperty(v, 'currentTime', {
        configurable: true,
        get: () => real.get.call(v),
        set(t) {
          if (++asked > 1 && cure === 'again') hangs = false;
          real.set.call(v, t);
        },
      });
      v.addEventListener('loadstart', () => (hangs = false));
      commit(true, 30);
    }, cure);
    const good = await until(() => page.inside(() => S.playing && !v.paused && v.currentTime > 31.5), 25);
    ok(name, good && page.asked.length === (cure === 'open' ? 3 : 2), page.asked.join());
    await page.close();
  }
}

async function picture(engine, film) {
  const blind = until => {
    const real = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, 'videoWidth').get;
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', {
      get() {
        return this.currentTime < UNTIL ? 0 : real.call(this);
      },
    });
  };
  const hide = t => `(${blind})()`.replace('UNTIL', t);
  let page = await open(engine, film, hide(1));
  await plays(page, 6);
  let x = await state(page);
  ok('no warning when the picture’s size is known late', !/can’t show/.test(x.note) && !x.converting, x.note);
  await page.close();
  page = await open(engine, film, hide(1e9));
  const warned = await until(async () => /can’t show the picture/.test((await state(page)).note), 25);
  ok(
    'without any picture it’s converted, and then it says so',
    warned && /^0(,1)+$/.test(page.asked),
    page.asked.join(),
  );
  await page.close();
}

async function pace(engine, film) {
  const key = 'ABCDEFGHJKLMNPQRSTUV',
    size = film.torrent.length;
  await engine.post('add', film.uri);
  await engine.get(`probe/${film.hash}-0`);
  await (await fetch(`${engine.url}raw/${film.hash}-0`)).arrayBuffer();
  let got = 0;
  const rd = (await fetch(`${engine.url}mse/${film.hash}-0?ss=0&a=0&x=0&w=${key}`)).body.getReader();
  const all = (async () => {
    for (let x; !(x = await rd.read()).done;) got += x.value.length;
  })();
  await nap(4000);
  const first = got;
  ok('the converter waits when nothing is used', first > 20e6 && first < 27e6, `${(first / 1e6).toFixed(1)} MB sent`);
  await fetch(`${engine.url}used/${key}?n=10000000`);
  await nap(2000);
  const more = got - first;
  ok('and sends as much as was used', more > 9e6 && more < 11e6, `${(more / 1e6).toFixed(1)} MB more`);
  await fetch(`${engine.url}used/${key}?n=1000000000`);
  await all;
  ok('up to the end', got > size * 0.95, `${(got / 1e6).toFixed(1)} of ${(size / 1e6).toFixed(1)} MB`);

  // The page does this by itself, with subtitles from inside the movie.
  const page = await open(engine, film);
  await plays(page);
  await page.inside(() => {
    torrent.s = 0;
    sub = { kind: 'in', id: 0 };
    load();
  });
  await until(() => page.inside(() => ready), 20);
  for (const to of [30, 5, 50]) {
    await page.inside(t => commit(true, t), to);
    const good = await until(
      () => page.inside(t => v.currentTime > t + 1 && !v.paused && cues.some(c => c.a >= t && c.a < t + 9), to),
      20,
    );
    ok(`plays at ${to} seconds, with subtitles`, good);
  }
  ok('to the last second', await until(() => page.inside(() => v.ended || v.currentTime > 59), 30));
  await page.close();
}

async function chip(engine, film) {
  // A converter with an extra video chip. Here the real one does its work, badly if asked.
  const real = execFileSync('sh', ['-c', `command -v ${process.env.FFMPEG || 'ffmpeg'}`], { encoding: 'utf8' }).trim();
  const make = body => {
    const f = path.join(temp(), 'ffmpeg');
    fs.writeFileSync(f, `#!/bin/bash\ncase "$*" in *somechip*) echo "$*" >> "$0.log";; esac\n${body}\n`, {
      mode: 0o755,
    });
    return f;
  };
  const go = `exec ${real} "\${@/somechip/libx264}"`;
  const broken = `case "$*" in *lavfi*somechip*) exit 0;; *somechip*) ${real} "\${@/somechip/libx264}" | head -c 1500000; exit 1;; esac\n${go}`;
  const without = `case "$*" in *somechip*) exit 1;; esac\n${go}`;
  for (const [name, body, used] of [
    ['a movie is converted by the video chip', go, 2],
    ['without one, by the processor', without, 1],
    ['also when the chip fails halfway', broken, 2],
  ]) {
    const f = make(body),
      e = await new Engine(8846, { MOVIEDATE_FFMPEG: f, MOVIEDATE_CHIP: 'somechip' }).start();
    await e.post('settings', { always: 1 });
    const page = await open(e, film),
      good = (await plays(page, 2)) && (await page.inside(() => commit(true, 20)), await plays(page, 26));
    const times = fs
      .readFileSync(f + '.log', 'utf8')
      .trim()
      .split('\n').length;
    ok(name, good && (used === 1 ? times === 1 : times >= used), `chip asked ${times} times`);
    await page.close();
    await e.stop();
  }
}

(async () => {
  const dir = temp(),
    words = dir + '/words.srt',
    stamp = s => `00:00:${String(s).padStart(2, '0')},000`;
  fs.writeFileSync(
    words,
    [...Array(19)].map((_, i) => `${i + 1}\n${stamp(i * 3)} --> ${stamp(i * 3 + 2)}\nLine ${i}\n`).join('\n'),
  );
  const parts = process.argv.slice(2),
    films = {};
  const film = async (name, port, how) =>
    (films[name] ??= await share(makeFilm(path.join(dir, `${name} 2026.mkv`), { seconds: 60, ...how }), port));
  const engine = await new Engine(8845).start();
  browser = await chromium.launch({ args: FLAGS });
  const ALL = {
    ten: async () => ten(engine, await film('Ten Film', 9321, { ten: true })),
    pause: async () => pause(engine, await film('Plain Film', 9322, { rate: 8, words })),
    stuck: async () => stuck(engine, await film('Plain Film', 9322, { rate: 8, words })),
    picture: async () => picture(engine, await film('Plain Film', 9322, { rate: 8, words })),
    pace: async () => pace(engine, await film('Plain Film', 9322, { rate: 8, words })),
    chip: async () => chip(engine, await film('Plain Film', 9322, { rate: 8, words })),
  };
  for (const name of parts.length ? parts : Object.keys(ALL)) await ALL[name]();
  process.exit();
})().catch(e => {
  console.log('FAIL', e.stack);
  process.exit(1);
});
