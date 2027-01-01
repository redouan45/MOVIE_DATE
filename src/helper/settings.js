// ---------- settings, kept on this device
const DEFAULTS = {
  cache: 0,
  stay: 7,
  buffer: 45,
  cushion: 6,
  conns: 55,
  down: 0,
  up: 250,
  save: 1,
  size: PHONE ? 720 : 1080,
  speed: PHONE ? 'ultrafast' : 'veryfast',
  always: 0,
  saver: PHONE ? 1 : 0,
};
// A TV is slow and has little room, so there's nothing to choose: movies are only there while you watch them.
const ONTV = { cache: 1000, stay: 0, buffer: 30, conns: 20, save: 0, saver: 0 };
const ALLOWED = {
  save: [0, 1],
  cache: [0, 500, 1000, 2000, 4000, 8000],
  stay: [0, 7, 30], // days
  buffer: [15, 30, 45, 60, 90, 120],
  cushion: [3, 6, 10, 20, 30],
  conns: [20, 35, 55, 100, 150, 200],
  down: [0, 500, 1000, 2000, 5000, 10000],
  up: [0, 20, 50, 250, 1000, 5000],
  size: [480, 720, 1080, 2160],
  speed: ['ultrafast', 'superfast', 'veryfast', 'fast'],
  always: [0, 1],
  saver: [0, 1, 2], // off, on mobile data, always
};
const CONF = process.env.MOVIEDATE_CONF || path.join(os.homedir(), '.movie-date.json');
const clean = x => {
  if (TV) return { ...DEFAULTS, ...ONTV };
  const o = { ...DEFAULTS };
  for (const k in ALLOWED) if (x && ALLOWED[k].includes(x[k])) o[k] = x[k];
  return o;
};
let set = clean(
  (() => {
    try {
      return JSON.parse(fs.readFileSync(CONF, 'utf8'));
    } catch {
      return null;
    }
  })(),
);

// What this device remembers: the two of you, what you watched and where you stopped, and what's downloaded for later.
const MEM = CONF.replace(/\.json$/, '') + '-memory.json';
let mem = {
  us: null,
  recent: [],
  marks: {},
  plan: [],
  watch: [],
  history: [],
  prefs: {},
  stickers: [],
  addons: [],
  titles: [],
  ids: [],
  eps: {},
  dl: {},
  lib: {},
  place: '',
};
try {
  mem = { ...mem, ...JSON.parse(fs.readFileSync(MEM, 'utf8')) };
} catch {}
const remember = () => {
  try {
    fs.mkdirSync(path.dirname(MEM), { recursive: true });
    fs.writeFileSync(MEM + '.new', JSON.stringify(mem));
    fs.renameSync(MEM + '.new', MEM);
  } catch (e) {
    console.log('Couldn’t save:', e.message);
  }
};

// Where finished movies are kept as normal files (Windows: cashed_movies, next to Movie Date.exe). Without it, movies stay
// in pieces. On a phone it's a folder you can choose, and only finished movies go there.
const PLACE = process.env.MOVIEDATE_LIBRARY || '';
const canWrite = dir => {
  const test = path.join(dir, '.check');
  try {
    folder(dir);
    fs.writeFileSync(test, '');
    fs.unlinkSync(test);
    return true;
  } catch {
    return false;
  }
};
const PLACES = !PLACE ? [] : PHONE ? [mem.place, PLACE] : [PLACE, path.join(path.dirname(HOME), 'cashed_movies')];
let LIB = PLACES.find(d => d && canWrite(PHONE ? d : path.join(d, '.unfinished'))) || '';
const DIR = LIB && !PHONE ? path.join(LIB, '.unfinished') : HOME; // the pieces

// A movie you haven't finished stays for some days, so you can carry on without downloading it again.
const started = hash =>
  mem.recent.find(
    r => r.hash === hash && !r.end && Date.now() - r.at < set.stay * 864e5 && /^[a-f0-9]{40}$/.test(hash),
  );
// Clears stored movies, except open ones, downloads for later, saved ones and (unless it's everything) unfinished ones.
function wipe(open = [], everything) {
  const ok = new Set([...open, ...Object.keys(mem.dl), ...(LIB ? Object.keys(mem.lib).map(k => k.slice(0, 40)) : [])]);
  try {
    for (const n of fs.readdirSync(DIR))
      if (!ok.has(n) && (everything || !started(n))) fs.rmSync(path.join(DIR, n), { recursive: true, force: true });
  } catch {}
}
// When space runs low, unfinished movies go first, the oldest before the others.
const LOW = +process.env.MOVIEDATE_LOW || (TV ? 3e8 : 2e9);
function makeRoom(need) {
  for (const { hash } of [...mem.recent].sort((a, b) => a.at - b.at)) {
    if (free(DIR) >= need) return;
    if (started(hash) && !tors.has(hash) && !mem.dl[hash] && !savedOf(hash).length)
      fs.rmSync(path.join(DIR, hash), { recursive: true, force: true });
  }
}
if (DIR !== HOME)
  for (const h of [...Object.keys(mem.dl), ...mem.recent.map(r => r.hash).filter(started)]) {
    // bring over what was downloaded before this folder existed
    const a = path.join(HOME, h),
      b = path.join(DIR, h);
    if (!fs.existsSync(a) || fs.existsSync(b)) continue;
    try {
      fs.renameSync(a, b);
    } catch {
      try {
        fs.cpSync(a, b + '-new', { recursive: true });
        fs.renameSync(b + '-new', b);
        fs.rmSync(a, { recursive: true, force: true });
      } catch (e) {
        console.log('Couldn’t move a download:', e.message);
      }
    }
  }
// On a TV: at most 1 GB, and never more than 40% of what there's room for.
function fitRoom() {
  const mb = Math.round(Math.max(300, Math.min(ONTV.cache, ((free(DIR) + used()) / MB) * 0.4)) / 50) * 50;
  if (mb === set.cache) return;
  set.cache = mb;
  loadAgain();
}
setTimeout(() => {
  checkSaved();
  wipe(tors.keys());
  makeRoom(LOW);
  if (TV) {
    fitRoom();
    setInterval(fitRoom, 60e3);
  }
});
const client = new WebTorrent({ maxConns: set.conns });
client.on('error', e => console.log('Torrent problem:', e.message));
// The data saver: share back very little, and load only the next minutes.
let metered = !!process.env.MOVIEDATE_METERED;
const lean = () => set.saver === 2 || (set.saver === 1 && metered);
const applyNet = () => {
  const up = lean() ? Math.min(set.up || 20, 20) : set.up;
  client.maxConns = set.conns;
  client.throttleDownload(set.down ? set.down * 1e3 : -1);
  client.throttleUpload(up ? up * 1e3 : -1);
};
applyNet();
