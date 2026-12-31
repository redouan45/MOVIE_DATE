// One room, and one of you with two devices: a phone and a laptop that take turns, and a partner on another laptop.
// npm run build, then: node test/devices.js
const path = require('path');
const { chromium } = require('playwright');
const { nap, ok, until, temp, makeFilm, share, introduce, Engine } = require('./kit');

const FLAGS = [
  '--autoplay-policy=no-user-gesture-required',
  '--disable-features=WebRtcHideLocalIpsWithMdns,LocalNetworkAccessChecks',
];
const MEET = { host: '127.0.0.1', port: 9950, path: '/', secure: false, config: { iceServers: [] } };
const PLACE = 'You’re using Movie Date on your other device';
const text = (page, id) => page.evaluate(id => document.getElementById(id).textContent, id);
const on = page => page.inside(() => !document.getElementById('app').hidden && !!conn?.open && them.known);
const aside = page =>
  page
    .evaluate(
      x =>
        document.getElementById('app').hidden &&
        !document.getElementById('pairmsg').hidden &&
        document.getElementById('pairmsg').textContent.includes(x),
      PLACE,
    )
    .catch(() => false);
const film = page => page.inside(() => ({ at: v.currentTime, now: Date.now() / 1000, paused: v.paused, ready }));
const back = page => page.click('#pairmsg button');
const seat = page => page.inside(() => mySeat());
const loaded = page => page.inside(() => ready && v.readyState >= 3);
const says = (page, x) => page.evaluate(x => window.told.some(t => t.includes(x)), x);

const swap = async (name, to, from, her) => {
  const t = Date.now();
  await back(to);
  ok(
    `${name}: connected`,
    await until(async () => (await on(to).catch(() => false)) && (await on(her)), 30),
    `${Date.now() - t} ms`,
  );
  ok(`${name}: the other one steps aside`, await until(() => aside(from), 10));
};

(async () => {
  introduce(MEET.port);
  const seed = await share(makeFilm(path.join(temp(), 'Test Film 2026.mkv'), { seconds: 150, rate: 6 }), 9951);
  const browser = await chromium.launch({ args: FLAGS }),
    errors = [];
  const visit = async engine => {
    const page = await (await browser.newContext({ viewport: { width: 1100, height: 700 } })).newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(x => {
      window.PEER_CONFIG = x;
      window.told = [];
      addEventListener('DOMContentLoaded', () =>
        new MutationObserver(l => {
          for (const m of l) if (m.target.textContent) window.told.push(m.target.textContent);
        }).observe(document.body, { subtree: true, childList: true, characterData: true }),
      );
    }, MEET);
    // The page keeps its insides to itself, so the test's own copy gets a way in.
    await page.route(engine.url, async r => {
      const got = await r.fetch(),
        html = await got.text(),
        end = html.lastIndexOf('}\n</script>');
      const body = `${html.slice(0, end)};window.look2=(f,a)=>eval('('+f+')')(a);${html.slice(end)}`;
      await r.fulfill({ response: got, body });
    });
    page.inside = (f, a) => page.evaluate(([f, a]) => window.look2(f, a), [String(f), a]);
    await page.goto(engine.url);
    await until(() => page.inside(() => !!helper), 10);
    return page;
  };
  const join = async (page, name, code) => {
    await page.fill('#name', name);
    await page.fill('#code', code);
    await page.click('#join');
  };

  const watching = async ([one, two, three]) => {
    // The phone makes the room and saves something, then the laptop comes in before the partner ever did.
    let phone = await visit(one);
    await phone.fill('#name', 'Ann');
    await phone.click('#open');
    const code = await until(() => text(phone, 'bigcode'));
    await phone.click('#goin');
    await until(async () => /Waiting/.test(await text(phone, 'status')), 20);
    await phone.inside(() => {
      const hash = 'ab'.repeat(20);
      mem.recent = [
        {
          hash,
          uri: 'magnet:?xt=urn:btih:' + hash,
          i: 0,
          name: 'Half Way.mkv',
          size: 1e9,
          title: 'Half Way',
          ep: '',
          pos: 1200,
          dur: 6000,
          end: false,
          next: null,
          at: Date.now(),
        },
      ];
      keep('recent');
    });
    await phone.inside(() => titleAdd({ id: 'tt0000001', type: 'movie', name: 'Early Bird', year: '2020' }));
    let laptop = await visit(two);
    await join(laptop, 'ann', code);
    ok('nobody else here: the phone steps aside for the laptop', await until(() => aside(phone), 20));
    ok(
      'and hands over the list',
      await until(() => laptop.inside(() => mem.titles.some(x => x.name === 'Early Bird')), 10),
    );
    ok(
      'and where you stopped',
      await laptop.inside(() => mem.recent[0]?.pos === 1200 && /Half Way/.test($('nowbox').textContent)),
    );
    ok('your own device never counts as your partner', !(await laptop.inside(() => them.known)));
    ok('the laptop sits in the same seat', (await seat(laptop)) === 0);

    const her = await visit(three);
    await join(her, 'Ben', code);
    ok('the partner finds the laptop', await until(async () => (await on(laptop)) && (await on(her)), 40));
    await nap(1500);
    ok('each in their own seat', (await seat(laptop)) === 0 && (await seat(her)) === 1);

    // A film together, then over to the phone in the middle of it.
    await her.fill('#magnet', seed.uri);
    await her.click('#mform button');
    await her.click('#ibtns .main', { timeout: 30000 });
    await laptop.click('#inv button', { timeout: 30000 });
    ok('both have the film', await until(async () => (await loaded(laptop)) && (await loaded(her)), 60));
    await her.click('#big');
    await until(async () => (await film(laptop)).at > 12 && (await film(her)).at > 12, 40);

    await swap('to the phone, mid-film', phone, laptop, her);
    ok('it pauses for the partner', await until(async () => (await film(her)).paused, 5));
    ok('who is told why', await says(her, 'switched to another device'));
    const stopped = (await film(her)).at;
    await nap(2500);
    ok('the phone knows what is on', await phone.inside(() => !!them.magnet));
    await phone.inside(() => view === 'watch' || $('inv').querySelector('button').click());
    await until(() => loaded(phone), 40);
    ok(
      'and opens it at the same moment',
      await until(async () => Math.abs((await film(phone)).at - stopped) < 1, 10),
      `${(await film(phone)).at} and ${stopped}`,
    );
    await nap(3000);
    await phone.inside(() => $('play').click());
    await until(async () => (await film(phone)).at > stopped + 5, 30);
    const [x, y] = await Promise.all([film(phone), film(her)]),
      gap = Math.round((x.at - x.now - (y.at - y.now)) * 1000);
    ok('and plays in sync', !x.paused && !y.paused && Math.abs(gap) < 200, `${gap} ms apart`);
    ok('still in the right seats', (await seat(phone)) === 0 && (await seat(her)) === 1);

    await phone.inside(() => {
      const h = mem.history.find(h => !h.gone);
      histMark(h.k, 'heart', true);
      histMark(h.k, 'note', 'lovely');
    });
    await nap(1000);
    await swap('back to the laptop', laptop, phone, her);
    ok(
      'your heart and note are there too',
      await until(
        () => laptop.inside(() => mem.history.some(h => h.heart?.[0] === true && h.note?.[0] === 'lovely')),
        10,
      ),
    );
    ok('and not as the partner’s', await laptop.inside(() => !mem.history.some(h => h.heart?.[1])));
    await laptop.inside(() => {
      $('msg').value = 'Hi from the laptop';
      $('msg').form.requestSubmit();
    });
    ok('chat arrives', await until(async () => /Hi from the laptop/.test(await text(her, 'log')), 5));

    // A file on its way stops with a reason.
    await laptop.inside(() => offer([new File([new Uint8Array(3e7)], 'big.bin')]));
    await until(() => her.inside(() => [...boxes.values()].some(b => b.state === 'offered')), 10);
    await laptop.inside(() => $('msg').blur());

    // The one that stepped aside stays quiet.
    await nap(12000);
    ok('nobody pushes back in', (await aside(phone)) && (await on(laptop)) && (await on(her)));
    await swap('with a file waiting', phone, laptop, her);
    ok(
      'the file says why it stopped',
      await until(
        () => her.inside(() => [...boxes.values()].every(b => b.state === 'stopped' && /another device/.test(b.why))),
        5,
      ),
    );
    ok('and the chat still knows your name', (await her.inside(() => them.name.toLowerCase())) === 'ann');

    // The phone sleeps: nothing on it runs, until it wakes up while the laptop is in use.
    const cdp = await phone.context().newCDPSession(phone);
    await cdp.send('Debugger.enable');
    await cdp.send('Debugger.pause');
    const t = Date.now();
    await back(laptop);
    ok(
      'a sleeping phone doesn’t keep the laptop out',
      await until(async () => (await on(laptop).catch(() => false)) && (await on(her)), 60),
      `${Date.now() - t} ms`,
    );
    await cdp.send('Debugger.resume');
    await cdp.send('Debugger.disable');
    ok(
      'and gives way when it wakes up',
      (await until(() => aside(phone), 20)) && (await on(laptop)) && (await on(her)),
    );

    // The phone holds the room and goes into a pocket: Android may stop it completely right after.
    await swap('to the phone once more', phone, laptop, her);
    await her.inside(() => closeRoom());
    await until(() => phone.inside(() => peer?.id === PREFIX + room && peer.open), 20);
    await her.inside(() => enter());
    await until(async () => (await on(phone)) && (await on(her)), 20);
    await phone.inside(() => doze());
    await phone.inside(() => rouse());
    await nap(1500);
    ok('a short look at another app changes nothing', (await on(phone)) && (await on(her)));
    await phone.inside(() => doze());
    await nap(300);
    const zz = await phone.context().newCDPSession(phone);
    await zz.send('Debugger.enable');
    await zz.send('Debugger.pause');
    const t2 = Date.now();
    await back(laptop);
    ok(
      'the laptop gets in while the phone is stopped',
      await until(async () => (await on(laptop).catch(() => false)) && (await on(her)), 60),
      `${Date.now() - t2} ms`,
    );
    await zz.send('Debugger.resume');
    await zz.send('Debugger.disable');
    await phone.inside(() => rouse());
    ok(
      'and stays when you look at the phone',
      (await until(() => aside(phone), 30)) && (await on(laptop)) && (await on(her)),
    );
  };

  const who = async ([one, two, three, four]) => {
    let phone = await visit(one);
    await join(phone, 'Ann', 'ABCDEFGH23');
    let laptop = await visit(two);
    const her = await visit(three);
    await join(her, 'Ben', 'ABCDEFGH23');
    ok('phone and partner meet', await until(async () => (await on(phone)) && (await on(her)), 40));
    await nap(1500);
    ok('in different seats, though both typed the code', (await seat(phone)) !== (await seat(her)));
    await join(laptop, ' ANN', 'ABCDEFGH23');
    ok(
      'a new device with the code takes over',
      await until(async () => (await on(laptop)) && (await aside(phone)), 40),
    );
    await nap(1500);
    ok('and gets the seat left over', (await seat(laptop)) !== (await seat(her)));
    // First the partner holds the room, then the device you leave does.
    for (const [i, [to, from]] of [
      [phone, laptop],
      [laptop, phone],
      [phone, laptop],
    ].entries()) {
      if (i) {
        await her.inside(() => closeRoom());
        await until(() => from.inside(() => peer?.id === PREFIX + room && peer.open), 20);
        await her.inside(() => enter());
        await until(async () => (await on(from)) && (await on(her)), 20);
      }
      const holds = await from.inside(() => peer?.id === PREFIX + room);
      await swap(`switch ${i + 1}, room held by ${holds ? 'your old device' : 'the partner'}`, to, from, her);
      await nap(2000);
    }

    // The device in use dies without a word.
    await phone.context().close();
    await back(laptop);
    ok(
      'after the phone dies, the laptop gets in',
      await until(async () => (await on(laptop).catch(() => false)) && (await on(her)), 60),
    );

    // The line drops for the laptop while the phone has taken over: the older one gives way.
    phone = await visit(one);
    await until(() => aside(laptop), 30);
    await until(async () => (await on(phone)) && (await on(her)), 30);
    ok('opening the app is enough to switch', (await on(phone)) && (await aside(laptop)));

    // Both at once.
    await phone.close();
    phone = await visit(one);
    await back(laptop);
    await until(async () => !(await aside(laptop)), 5);
    await nap(4000);
    ok(
      'both opened at once: exactly one stays',
      await until(async () => {
        const [p, l] = await Promise.all([aside(phone), aside(laptop)]);
        return p !== l && (await on(p ? laptop : phone).catch(() => false)) && (await on(her));
      }, 60),
    );

    const chosen = await aside(phone);
    await nap(5000);
    ok('and it stays that way', (await aside(phone)) === chosen && (await on(her)));
    const used = (await aside(phone)) ? laptop : phone;

    // A name nobody has.
    const guest = await visit(four);
    await join(guest, 'Tablet', 'ABCDEFGH23');
    ok(
      'an unknown name is asked about',
      await until(async () => /Who uses this device/.test(await text(guest, 'pairmsg')), 30),
    );
    const names = await guest.$$eval('#pairmsg button', l =>
      l
        .map(b => b.textContent.toLowerCase())
        .sort()
        .join(),
    );
    ok('with both names to choose from', names === 'ann,ben', names);
    ok('and nobody is disturbed', await on(her));
    await guest.click('#pairmsg button:has-text("ben")');
    ok(
      'the partner’s second device takes her place',
      await until(async () => (await on(guest)) && (await aside(her)), 40),
    );
    await nap(1500);
    ok('in her seat', (await seat(guest)) !== (await seat(used)));

    // What version 2 left behind: your own name saved as your partner's.
    await guest.close();
    await used.inside(() => {
      remind('partner', myName);
      flush();
    });
    await nap(500);
    await used.reload();
    ok(
      'a mix-up from version 2 is cleared',
      await until(() => used.inside(() => room && !them.known).catch(() => false), 20),
    );
  };

  const start = list => Promise.all(list.map(p => new Engine(p).start()));
  const [a, b] = await Promise.all([start([8951, 8952, 8953]), start([8955, 8956, 8957, 8958])]);
  await Promise.all([watching(a), who(b)]);
  ok('no errors on the pages', !errors.length, errors.join(' | '));
  await browser.close();
  await Promise.all([...a, ...b].map(e => e.stop()));
  process.exit();
})().catch(e => {
  console.log('FAIL', e.stack);
  process.exit(1);
});
