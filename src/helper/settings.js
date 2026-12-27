// ---------- settings, kept on this device
const PHONE = process.platform === 'android',
  MB = 1e6;
const DEFAULTS = {
  cache: 0,
  keep: 0,
  buffer: 45,
  cushion: 6,
  conns: 55,
  down: 0,
  up: 250,
  save: 1,
  size: PHONE ? 720 : 1080,
  speed: PHONE ? 'ultrafast' : 'veryfast',
  always: 0,
};
const ALLOWED = {
  save: [0, 1],
  cache: [0, 500, 1000, 2000, 4000, 8000],
  keep: [0, 1],
  buffer: [15, 30, 45, 60, 90, 120],
  cushion: [3, 6, 10, 20, 30],
  conns: [20, 35, 55, 100, 150, 200],
  down: [0, 500, 1000, 2000, 5000, 10000],
  up: [0, 20, 50, 250, 1000, 5000],
  size: [480, 720, 1080, 2160],
  speed: ['ultrafast', 'superfast', 'veryfast', 'fast'],
  always: [0, 1],
};
const CONF = process.env.MOVIEDATE_CONF || path.join(os.homedir(), '.movie-date.json');
const clean = x => {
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
let mem = { us: null, recent: [], marks: {}, plan: [], watch: [], history: [], prefs: {}, dl: {}, last: '', lib: {} };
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

// Clears stored movies, except the ones downloaded for later (and the last one, if that's the setting).
const wipe = (...keep) => {
  const ok = new Set([
    ...keep,
    ...Object.keys(mem.dl),
    ...(LIB ? Object.keys(mem.lib).map(k => k.slice(0, 40)) : []),
    ...(set.keep ? [mem.last] : []),
  ]);
  try {
    for (const n of fs.readdirSync(DIR)) if (!ok.has(n)) fs.rmSync(path.join(DIR, n), { recursive: true, force: true });
  } catch {}
};
if (LIB && HOME !== DIR)
  for (const h of [...Object.keys(mem.dl), ...(set.keep && mem.last ? [mem.last] : [])]) {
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
checkSaved();
wipe();
const client = new WebTorrent({ maxConns: set.conns });
client.on('error', e => console.log('Torrent problem:', e.message));
const applyNet = () => {
  client.maxConns = set.conns;
  client.throttleDownload(set.down ? set.down * 1e3 : -1);
  client.throttleUpload(set.up ? set.up * 1e3 : -1);
};
applyNet();
