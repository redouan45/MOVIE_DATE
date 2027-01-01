// What stays on the device: unfinished movies, the data saver, and the phone's movies folder.
// npm run build, then: node test/keep.js (or one part: unfinished, saver, television or folder)
const fs = require('fs'),
  path = require('path');
const WebTorrent = require('webtorrent');
const { nap, ok, until, temp, makeFilm, share, Engine } = require('./kit');

const DAY = 864e5;
const sizeOf = dir => {
  if (!fs.existsSync(dir)) return 0;
  const all = fs.readdirSync(dir, { withFileTypes: true });
  return all.reduce(
    (n, f) => n + (f.isDirectory() ? sizeOf(path.join(dir, f.name)) : fs.statSync(path.join(dir, f.name)).size),
    0,
  );
};
const mb = n => (n / 1e6).toFixed(1) + ' MB';
const start = (port, env, dir) => new Engine(port, env, dir).start();

// Opens a movie the way the page does, and starts reading it from the beginning.
async function watch(engine, seed, i = 0) {
  await engine.post('add', seed.uri);
  await engine.get(`probe/${seed.hash}-${i}`);
  const stop = new AbortController();
  const r = await fetch(`${engine.url}raw/${seed.hash}-${i}`, { signal: stop.signal });
  await r.body.getReader().read();
  return () => stop.abort();
}
const recent = (seed, more) => ({
  hash: seed.hash,
  uri: seed.uri,
  i: 0,
  name: 'x',
  pos: 20,
  dur: 60,
  end: false,
  at: Date.now(),
  ...more,
});
const remember = (engine, ...list) => engine.post('memory', { recent: list });

// A TV: little room, and a slow processor.
async function television(film) {
  const env = { MOVIEDATE_PHONE: '1', MOVIEDATE_TV: '1' },
    size = film.torrent.length,
    pieces = e => path.join(e.dir, 'movies', film.hash);
  let a = await start(8835, env);
  const stop = await watch(a, film);
  // As if it's a movie of 20 minutes, so what it needs each second is known.
  const dur = 1200,
    stat = () => a.get(`stat?at=0&ahead=25&dur=${dur}`);
  await until(async () => (await stat()).got * dur > 120, 60);
  await nap(1500);
  const one = (await stat()).data;
  await nap(4000);
  const pace = ((await stat()).data - one) / 4,
    most = Math.max(3e5, (size / dur) * 2);
  ok('with enough ready, a TV downloads calmly', pace < most * 1.4, `${mb(pace)} each second, ${mb(most)} at most`);
  const { limit } = await stat();
  ok('a movie gets 1 GB at most', limit >= 300e6 && limit <= 1000e6, mb(limit));
  stop();
  await remember(a, recent(film));
  await a.post('done');
  ok('closing the movie deletes it', await until(() => !fs.existsSync(pieces(a)), 5));
  ok('but not where you stopped', (await a.get('memory')).recent[0].pos === 20);

  await watch(a, film);
  await until(async () => (await stat()).got > 0.02, 30);
  await a.stop('SIGKILL');
  ok('after a crash it’s still there', fs.existsSync(pieces(a)));
  a = await start(8835, env, a.dir);
  ok('until the app opens again', await until(() => !fs.existsSync(pieces(a)), 5));
  await a.stop();

  // Downloaded for later with a version from before
  fs.mkdirSync(pieces(a), { recursive: true });
  fs.writeFileSync(path.join(pieces(a), '0'), 'x');
  const was = { dl: { [film.hash]: { uri: film.uri, files: [0] } } };
  fs.writeFileSync(a.dir + '/settings-memory.json', JSON.stringify(was));
  a = await start(8835, env, a.dir);
  await a.post('done');
  await nap(500);
  ok('an old download for later stays', fs.existsSync(pieces(a)));
  await a.stop();
}

async function unfinished(film, other) {
  const pieces = engine => path.join(engine.dir, 'movies', film.hash);
  const size = film.torrent.length;
  let a = await start(8831);
  await a.post('settings', { down: 5000 });
  await watch(a, film);
  await until(async () => (await a.get('stat')).got > 0.4, 60);
  await remember(a, recent(film));
  await a.stop();
  const had = sizeOf(pieces(a));
  ok('an unfinished movie stays when the app closes', had > size * 0.35 && had < size, `${mb(had)} of ${mb(size)}`);

  a = await start(8831, {}, a.dir);
  await watch(a, film);
  await until(async () => (await a.get('stat')).got === 1, 60);
  const { data } = await a.get('stat');
  ok(
    'only the rest is downloaded',
    data > 0 && data < (size - had) * 1.15 + 1e6,
    `${mb(data)} for the missing ${mb(size - had)}`,
  );

  await watch(a, other);
  await nap(1500);
  ok('it stays when you open another movie', sizeOf(pieces(a)) > size * 0.9);
  await remember(a);
  ok(
    'taking it off Continue frees the space',
    await until(() => !fs.existsSync(pieces(a)), 5),
    String(fs.existsSync(pieces(a)) && fs.readdirSync(pieces(a)).slice(0, 5)),
  );
  await a.stop();

  const again = async (name, more, env, kept) => {
    // puts a stored movie back, starts the engine and looks if it's still there
    fs.mkdirSync(pieces(a), { recursive: true });
    fs.writeFileSync(path.join(pieces(a), '0'), 'x');
    fs.writeFileSync(a.dir + '/settings-memory.json', JSON.stringify({ recent: [recent(film, more)] }));
    const b = await start(8831, env, a.dir);
    await nap(500);
    ok(name, fs.existsSync(pieces(a)) === kept);
    return b;
  };
  await (await again('6 days later it’s still there', { at: Date.now() - 6 * DAY }, {}, true)).stop();
  await (await again('8 days later it’s gone', { at: Date.now() - 8 * DAY }, {}, false)).stop();
  await (await again('a finished one goes', { end: true }, {}, false)).stop();
  await (await again('it goes when space is low', {}, { MOVIEDATE_LOW: '1e18' }, false)).stop();
  a = await again('and stays otherwise', {}, {}, true);
  await a.post('clear');
  ok('Clear cache removes it', !fs.existsSync(pieces(a)));
  await a.stop();
  fs.writeFileSync(a.dir + '/settings.json', JSON.stringify({ stay: 0 }));
  await (await again('nothing stays if that’s the setting', {}, {}, false)).stop();
}

async function saver(long, film) {
  const length = 900,
    at = `stat?at=0&ahead=0&dur=${length}`;
  const a = await start(8832, { MOVIEDATE_PHONE: '1', MOVIEDATE_METERED: '1' });
  await watch(a, long);
  await a.get(at);
  await nap(15000);
  const x = await a.get(at);
  ok(
    'on mobile data only about 5 minutes are loaded',
    x.saver && x.got > 0.15 && x.got < 0.5,
    `${Math.round(x.got * length)} seconds of ${length}`,
  );

  await a.post('plan', { uri: film.uri, i: 0, on: true });
  await nap(6000);
  let [later] = (await a.get('ready')).list;
  ok('downloads for later wait', later.saver && later.got < 0.05, `${Math.round(later.got * 100)}%`);

  await a.post('net', { metered: false });
  ok('on Wi-Fi the whole movie loads', await until(async () => (await a.get(at)).got === 1, 60));
  ok(
    'and downloads for later carry on',
    await until(async () => ([later] = (await a.get('ready')).list)[0].got === 1, 60),
  );

  // How much is shared back, to someone who can only get the movie from this device.
  long.client.throttleUpload(1);
  const shared = async metered => {
    await a.post('net', { metered });
    const other = new WebTorrent({ dht: false, lsd: false });
    const t = other.add(long.uri, { path: temp() });
    await until(() => t.received > 1000, 30);
    const from = t.received;
    await nap(8000);
    const speed = (t.received - from) / 8;
    await new Promise(r => other.destroy(r));
    return speed;
  };
  const free = await shared(false),
    saving = await shared(true);
  ok(
    'and it shares back far less',
    free > 100e3 && saving < 40e3,
    `${Math.round(free / 1e3)} KB/s, then ${Math.round(saving / 1e3)} KB/s`,
  );
  long.client.throttleUpload(-1);
  await a.stop();
}

async function folder(film, other) {
  const storage = temp(),
    place = storage + '/Movies/cashed_movies',
    next = storage + '/My films';
  const env = { MOVIEDATE_PHONE: '1', MOVIEDATE_STORAGE: storage, MOVIEDATE_LIBRARY: place };
  let a = await start(8833, env);
  const save = async (seed, count) => {
    await a.post('plan', { uri: seed.uri, i: 0, on: true });
    return until(async () => (await a.get('ready')).saved.length === count, 60);
  };
  const plays = async seed => {
    await a.post('add', seed.uri);
    return (await (await fetch(`${a.url}raw/${seed.hash}-0`)).arrayBuffer()).byteLength === seed.torrent.length;
  };
  const [one, two] = [film, other].map(s => s.torrent.files[0].path);
  ok(
    'a phone saves finished movies in the movies folder',
    (await save(film, 1)) && fs.existsSync(path.join(place, one)),
  );
  ok('without piece files next to them', fs.readdirSync(place).length === 1, fs.readdirSync(place).join());

  fs.mkdirSync(next);
  fs.writeFileSync(path.join(next, one), 'someone else’s');
  const x = await a.post('place', { dir: next }),
    renamed = one.replace('.mkv', ' (2).mkv');
  ok(
    'choosing another folder moves them',
    x.library === next && !fs.existsSync(path.join(place, one)) && fs.existsSync(path.join(next, renamed)),
  );
  ok('without touching a file that was there', fs.readFileSync(path.join(next, one), 'utf8') === 'someone else’s');
  ok('and the movie still plays', await plays(film));
  ok('new ones go there too', (await save(other, 2)) && fs.existsSync(path.join(next, two)));

  fs.writeFileSync(storage + '/file', '');
  for (const [name, dir] of [
    ['a folder that can’t be written to', storage + '/file/x'],
    ['a folder outside the storage', temp()],
  ])
    ok(`${name} is refused`, !!(await a.post('place', { dir })).error && (await a.get('settings')).library === next);

  // One movie can't be moved: nothing may be lost, and nothing may change.
  const blocked = storage + '/Blocked';
  fs.mkdirSync(blocked);
  const memory = a.dir + '/settings-memory.json',
    all = Object.values(JSON.parse(fs.readFileSync(memory)).lib);
  await a.stop();
  const deep = JSON.parse(fs.readFileSync(memory));
  Object.values(deep.lib)[1].path = 'Show/' + two;
  fs.mkdirSync(next + '/Show');
  fs.renameSync(path.join(next, two), path.join(next, 'Show', two));
  fs.writeFileSync(memory, JSON.stringify(deep));
  fs.writeFileSync(blocked + '/Show', 'a file where a folder is needed');
  a = await start(8833, env, a.dir);
  const y = await a.post('place', { dir: blocked });
  const there = fs.existsSync(path.join(next, renamed)) && fs.existsSync(path.join(next, 'Show', two));
  ok(
    'if one can’t be moved, all stay',
    !!y.error && there && fs.readdirSync(blocked).length === 1 && all.length === 2,
    y.error,
  );
  ok('the choice is remembered', (await a.get('settings')).library === next);
  await a.stop();

  fs.renameSync(next, storage + '/elsewhere');
  fs.writeFileSync(next, 'in the way'); // the chosen folder can't be used now
  a = await start(8833, env, a.dir);
  ok('without that folder it uses the usual one', (await a.get('settings')).library === place);
  await a.stop();
  fs.unlinkSync(next);
  fs.renameSync(storage + '/elsewhere', next);
  a = await start(8833, env, a.dir);
  ok('and finds the movies again when it’s back', (await a.get('ready')).saved.length === 2 && (await plays(film)));
  ok(
    'back to the usual folder',
    (await a.post('place', { dir: '' })).library === place && fs.existsSync(path.join(place, renamed)),
  );
  await a.stop();
}

const film = port => share(makeFilm(path.join(temp(), 'Test Film 2026.mkv'), { seconds: 60, rate: 8 }), port);
const short = port => share(makeFilm(path.join(temp(), 'Other Film 2026.mkv'), { seconds: 20 }), port);
const long = port => share(makeFilm(path.join(temp(), 'Long Film 2026.mkv'), { seconds: 900, rate: 0.6 }), port);
const PARTS = {
  unfinished: async () => unfinished(await film(9311), await short(9312)),
  saver: async () => saver(await long(9313), await short(9314)),
  television: async () => television(await long(9317)),
  folder: async () => folder(await film(9315), await short(9316)),
};
(async () => {
  for (const name of process.argv[2] ? [process.argv[2]] : Object.keys(PARTS)) await PARTS[name]();
  process.exit();
})().catch(e => {
  console.log('FAIL', e.stack);
  process.exit(1);
});
