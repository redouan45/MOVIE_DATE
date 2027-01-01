// Does the finished Android app have every part its code uses? A missing one closes the app only once it's needed, which
// may be on another version of Android than the one it's tried on. After android/build.sh: node test/apk.js [app.apk]
const { execFileSync } = require('child_process'),
  path = require('path');
const root = path.join(__dirname, '..'),
  apk = process.argv[2] || path.join(root, 'out/MovieDate-Android.apk');
const run = (...a) => execFileSync('unzip', a, { maxBuffer: 1e9 });
const dex = run('-p', apk, 'classes.dex'),
  int = at => dex.readUInt32LE(at);
const text = i => {
  let at = int(int(60) + 4 * i);
  while (dex[at] & 128) at++;
  return dex.toString('utf8', at + 1, dex.indexOf(0, at + 1));
};
const types = [...Array(int(64)).keys()].map(i => text(int(int(68) + 4 * i))),
  own = new Set([...Array(int(96)).keys()].map(i => types[int(int(100) + 32 * i)])),
  used = new Set(types.map(t => t.replace(/^\[+/, '')).filter(t => t[0] === 'L')),
  system = new Set(
    run('-Z1', path.join(root, 'vendor/player/android.jar'))
      .toString()
      .split('\n')
      .map(n => `L${n.replace(/\.class$/, '')};`),
  );
// Notes for programmers, and a class from Android 15 that's only touched there. The same as in android/keep.txt.
const fine =
  /^L(com\/google\/(errorprone|j2objc)\/annotations|javax\/annotation|kotlin|org\/checkerframework)\/|LoudnessCodecController/;
const missing = [...used].filter(t => !own.has(t) && !system.has(t) && !fine.test(t));
console.log(
  missing.length
    ? `FAIL  parts missing from the app: ${missing.join(' ')}`
    : `PASS  every part is there (${used.size})`,
);
process.exit(missing.length ? 1 : 0);
