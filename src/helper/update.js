// ---------- new versions: looks at the newest release on GitHub. The Mac app can replace itself, the others offer the download.
const VERSION = require('./package.json').version.replace(/\.0$/, '');
const MINE = 'https://github.com/redouan45/MOVIE_DATE/releases/download/';
const RELEASES = process.env.MOVIEDATE_RELEASES || 'https://api.github.com/repos/redouan45/MOVIE_DATE/releases/latest';
const NAMES = { darwin: 'MovieDate-Mac.dmg', win32: 'MovieDate-Setup.exe', android: 'MovieDate-Android.apk' };
const NAME = process.env.MOVIEDATE_UPDATE_FILE || NAMES[PHONE ? 'android' : process.platform];
const APP = process.env.MOVIEDATE_APP; // where the Mac app is. Only that app sets this
const UPDATES = path.join(os.homedir(), '.movie-date', 'update');
const SWAP = 42; // tells the Mac app: put the new version in place
let update = { version: VERSION, latest: '', state: '', got: 0, error: '' },
  offer = null,
  lookedAt = 0;

const newer = (a, b) => {
  const [x, y] = [a, b].map(v => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
function get(url, hops = 5) {
  return new Promise((ok, no) => {
    const from = /^https:/.test(url) ? require('https') : process.env.MOVIEDATE_RELEASES ? http : null;
    if (!from) return no(Error('The address isn’t secure.'));
    const req = from.get(url, { headers: { 'User-Agent': 'movie-date' }, timeout: 20000 }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops) {
        res.resume();
        return get(new URL(res.headers.location, url).href, hops - 1).then(ok, no);
      }
      if (res.statusCode === 200) return ok(res);
      res.resume();
      no(Error('GitHub didn’t answer as expected.'));
    });
    req.on('timeout', () => req.destroy(Error('The connection is too slow.')));
    req.on('error', no);
  });
}
// A phone renames a second download, and GitHub turns "MovieDate-Mac (1).dmg" into "MovieDate-Mac.1.dmg". Those count too.
const plainName = name => String(name).replace(/[ ._-]*\(?\b\d{1,2}\)?(?=\.\w+$)/, '');
async function lookForUpdate() {
  if (!NAME || (update.state && update.state !== 'failed')) return;
  lookedAt = Date.now();
  const x = JSON.parse(await readBody(await get(RELEASES), 1e6));
  const version = /^v?(\d+(\.\d+){1,2})$/.exec(x.tag_name || '')?.[1],
    file = (x.assets || []).find(f => plainName(f.name) === NAME && f.state !== 'starter');
  const fine = version && file && !x.draft && !x.prerelease && newer(version, VERSION);
  if (!fine || !(file.browser_download_url.startsWith(MINE) || process.env.MOVIEDATE_RELEASES)) {
    offer = null;
    update.latest = '';
    return;
  }
  offer = { version, url: file.browser_download_url, size: file.size, hash: file.digest };
  Object.assign(update, { latest: version, url: offer.url, itself: !!APP || TV });
  let bad = '';
  try {
    bad = fs.readFileSync(path.join(UPDATES, 'failed'), 'utf8').trim();
  } catch {}
  if (bad === version)
    Object.assign(update, { state: 'failed', error: `${version} didn’t start, so ${VERSION} was kept.` });
}
if (NAME && (!process.env.NO_UPDATES || process.env.MOVIEDATE_RELEASES)) {
  setTimeout(() => lookForUpdate().catch(() => {}), 15e3).unref();
  setInterval(() => {
    if (Date.now() - lookedAt > 24 * 3600e3) lookForUpdate().catch(() => {});
  }, 600e3).unref();
}
const run = (cmd, ...args) =>
  new Promise((ok, no) =>
    require('child_process').execFile(cmd, args, (e, out) => (e ? no(e) : ok(String(out).trim()))),
  );
// Downloads the new version and compares it with the fingerprint GitHub gives.
async function download(to) {
  const { url, size, hash } = offer;
  if (!/^sha256:[a-f0-9]{64}$/.test(hash || '')) throw Error('GitHub lists no fingerprint for it.');
  fs.mkdirSync(UPDATES, { recursive: true });
  const sum = crypto.createHash('sha256');
  let n = 0;
  await require('stream/promises').pipeline(
    await get(url),
    async function* (parts) {
      for await (const c of parts) {
        sum.update(c);
        n += c.length;
        if (n > size) throw Error('The file is bigger than it should be.');
        update.got = n / size;
        yield c;
      }
    },
    fs.createWriteStream(to),
  );
  update.state = 'checking';
  if ('sha256:' + sum.digest('hex') !== hash) throw Error('The file was damaged on the way.');
}
// On a TV: the app then asks Android to install it. Android refuses anything that isn't signed with the same key.
async function fetchForTv() {
  const file = path.join(UPDATES, 'MovieDate.apk');
  Object.assign(update, { state: 'downloading', got: 0, error: '' });
  try {
    await download(file);
    Object.assign(update, { state: 'fetched', file });
  } catch (e) {
    console.log('Update:', e.message);
    fs.rmSync(file, { force: true });
    Object.assign(update, { state: 'failed', error: e.message });
  }
}
if (TV) fs.rmSync(path.join(UPDATES, 'MovieDate.apk'), { force: true }); // from last time
// Leaves the new Mac app next to this one. The menu bar app then swaps them.
async function fetchUpdate() {
  const { version } = offer,
    dmg = path.join(UPDATES, 'MovieDate-Mac.dmg'),
    disk = path.join(UPDATES, 'disk'),
    fresh = path.join(path.dirname(APP), '.movie-date-new.app');
  Object.assign(update, { state: 'downloading', got: 0, error: '' });
  try {
    fs.mkdirSync(disk, { recursive: true });
    fs.rmSync(path.join(UPDATES, 'failed'), { force: true });
    await download(dmg);
    try {
      fs.accessSync(path.dirname(APP), fs.constants.W_OK);
    } catch {
      run('open', dmg).catch(() => {});
      throw Error('This Mac doesn’t let Movie Date replace itself. Drag the new one into Applications.');
    }
    fs.rmSync(fresh, { recursive: true, force: true });
    await run('hdiutil', 'detach', '-force', disk).catch(() => {});
    await run('hdiutil', 'attach', '-quiet', '-nobrowse', '-readonly', '-mountpoint', disk, dmg);
    try {
      await run('ditto', path.join(disk, 'Movie Date.app'), fresh);
    } finally {
      await run('hdiutil', 'detach', '-force', disk).catch(() => {});
    }
    const says = k => run('/usr/libexec/PlistBuddy', '-c', 'Print :' + k, path.join(fresh, 'Contents/Info.plist'));
    if ((await says('CFBundleIdentifier')) !== 'com.redouan.moviedate') throw Error('That file isn’t Movie Date.');
    if (newer(version, await says('CFBundleShortVersionString'))) throw Error('That file is an older version.');
    await run('codesign', '--verify', '--deep', '--strict', fresh);
    fs.rmSync(dmg, { force: true });
    fs.writeFileSync(path.join(UPDATES, 'version'), version);
    update.state = 'swapping';
    setTimeout(() => quit(SWAP), 700); // the page hears about it first
  } catch (e) {
    console.log('Update:', e.message);
    fs.rmSync(fresh, { recursive: true, force: true });
    Object.assign(update, { state: 'failed', error: e.cmd ? 'The new version couldn’t be unpacked.' : e.message });
  }
}
function getUpdate() {
  if (!offer || (update.state && update.state !== 'failed')) return;
  if (APP) return void fetchUpdate();
  if (TV) return void fetchForTv();
  console.log('Opening', offer.url);
  if (!PHONE) open(offer.url); // a phone opens it itself
}
