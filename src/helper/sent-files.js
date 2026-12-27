// ---------- files sent between the two of you, and local copies of your own files for watching together
const SHARED = HOME + '-shared',
  PART = '.moviedate-part',
  files = new Map(); // id -> {name, path, size, at, done, own, hidden}
const scrub = () => {
  try {
    fs.rmSync(SHARED, { recursive: true, force: true });
  } catch {}
};
scrub();
// Not mkdir's own recursive mode: that can loop forever where the system refuses with an odd error.
function folder(d) {
  if (fs.existsSync(d)) return;
  const up = path.dirname(d);
  if (up !== d && !fs.existsSync(up)) folder(up);
  fs.mkdirSync(d);
}
function inbox() {
  // the Downloads folder if we may write there, otherwise our own folder (the phone app then copies it to Downloads)
  for (const [dir, hidden] of [
    [process.env.MOVIEDATE_DOWNLOADS || path.join(os.homedir(), 'Downloads'), false],
    [process.env.MOVIEDATE_FILES || SHARED, true],
  ]) {
    const d = path.join(dir, 'Movie Date'),
      t = path.join(d, '.check' + PART);
    try {
      folder(d);
      fs.writeFileSync(t, '');
      fs.unlinkSync(t);
      return { dir: d, hidden };
    } catch {}
  }
  throw Error('This device won’t let Movie Date save files.');
}
if (process.platform !== 'darwin')
  for (const d of [
    process.env.MOVIEDATE_FILES,
    process.env.MOVIEDATE_DOWNLOADS || path.join(os.homedir(), 'Downloads'),
  ])
    try {
      // leftovers from last time (a Mac would ask for permission just to look)
      const at = path.join(d, 'Movie Date');
      for (const n of fs.readdirSync(at))
        if (n.endsWith(PART)) fs.unlinkSync(path.join(at, n));
        else if (n.endsWith('.saved')) {
          fs.rmSync(path.join(at, n.slice(0, -6)), { force: true });
          fs.unlinkSync(path.join(at, n));
        }
    } catch {}
function safeName(x) {
  // a name from someone else must never point outside the folder
  let n = path
    .basename(String(x).replace(/\\/g, '/'))
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '');
  if (!n || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = '_' + n;
  const e = path.extname(n).slice(0, 20);
  return n.slice(0, n.length - path.extname(n).length).slice(0, 120) + e;
}
function free(dir) {
  try {
    const d = fs.statfsSync(dir);
    return d.bavail * d.bsize;
  } catch {
    return Infinity;
  }
}
function openFile(id, { name, size, own }) {
  if (!Number.isSafeInteger(size) || size < 0) throw Error('Bad file.');
  const had = files.get(id);
  if (had) return had;
  const box = own ? (fs.mkdirSync(SHARED, { recursive: true }), { dir: SHARED }) : inbox();
  if (free(box.dir) < size + 100e6) throw Error('There isn’t enough free space on this device.');
  let n = safeName(name),
    k = 1;
  const e = path.extname(n),
    stem = n.slice(0, n.length - e.length),
    taken = x => fs.existsSync(path.join(box.dir, x)) || fs.existsSync(path.join(box.dir, x + PART));
  while (taken(n)) n = `${stem} (${++k})${e}`;
  const f = {
    name: n,
    path: path.join(box.dir, n),
    size,
    at: 0,
    done: false,
    own: !!own,
    hidden: !!box.hidden && !own,
  };
  fs.writeFileSync(f.path + PART, '');
  files.set(id, f);
  if (!size) finish(f);
  return f;
}
function finish(f) {
  fs.renameSync(f.path + PART, f.path);
  f.done = true;
}
async function store(req, id, at) {
  // adds one chunk; a chunk that doesn't start where we are is ignored, so resuming is safe
  const f = files.get(id);
  if (!f) throw Error('Unknown file.');
  const parts = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > 9e6) throw Error('Chunk too large.');
    parts.push(c);
  }
  if (!f.done && !f.busy && at === f.at && at + n <= f.size) {
    f.busy = true;
    try {
      await fs.promises.appendFile(f.path + PART, Buffer.concat(parts));
      f.at += n;
      if (f.at === f.size) finish(f);
    } catch (e) {
      try {
        fs.truncateSync(f.path + PART, f.at);
      } catch {}
      throw e.code === 'ENOSPC' ? Error('This device is out of space.') : e;
    } finally {
      f.busy = false;
    }
  }
  return f;
}
function forget(id) {
  const f = files.get(id);
  if (!f) return;
  if (!f.done) {
    files.delete(id);
    fs.rm(f.path + PART, { force: true }, () => {});
  }
}
function reveal(f) {
  // no file: the folder with saved movies
  const [c, a] = !f
    ? [process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open', [LIB]]
    : process.platform === 'win32'
      ? ['explorer.exe', ['/select,', f.path]]
      : process.platform === 'darwin'
        ? ['open', ['-R', f.path]]
        : ['xdg-open', [path.dirname(f.path)]];
  spawn(c, a, { stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref();
}
const card = f =>
  f && {
    name: f.name,
    path: f.path,
    size: f.size,
    at: f.at,
    done: f.done,
    hidden: f.hidden,
    folder: path.dirname(f.path),
  };
const localFile = i => {
  const f = typeof i === 'string' && i[0] === 'f' ? files.get(i.slice(1)) : null;
  return f && f.done ? f : null;
};
const PICS = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
