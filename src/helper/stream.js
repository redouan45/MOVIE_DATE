// ---------- handing files to the player
let rid = 0;
async function feed(me, f, a, b, res, video) {
  const t = me.t,
    size = t.pieceLength;
  let wake = () => {},
    off = (a + f.offset) % size,
    left = b - a + 1;
  const r = {
    me,
    t,
    video,
    p: Math.floor((a + f.offset) / size),
    last: Math.floor((b + f.offset) / size),
    prio: 1 + (++rid % 1000) / 1e4,
    sel: null,
    done: false,
    wake: () => wake(),
  };
  me.readers.add(r);
  res.on('close', () => {
    r.done = true;
    wake();
  });
  res.on('drain', () => wake());
  if (video) {
    release(me.linger);
    me.linger = null;
  }
  const wait = () =>
    new Promise(ok => {
      wake = ok;
    });
  try {
    while (left > 0 && !r.done && !t.destroyed) {
      aim(r);
      if (!t.bitfield.get(r.p)) {
        t.critical(r.p, Math.min(r.last, r.p + 2));
        await Promise.race([wait(), new Promise(ok => setTimeout(ok, 2000))]);
        continue;
      }
      const piece = await new Promise(ok => t.store.get(r.p, (e, x) => ok(e ? null : x)));
      if (r.done || t.destroyed) break;
      if (!piece) {
        if (t.bitfield.get(r.p)) drop(me, r.p);
        continue;
      } // its file is gone: fetch it again
      me.have.set(r.p, ++tick);
      if (me.pinning && me.pins.size * size < 60 * MB) me.pins.add(r.p);
      const part = piece.subarray(off, Math.min(piece.length, off + left));
      off = 0;
      left -= part.length;
      r.p++;
      if (!res.write(part)) while (!r.done && res.writableNeedDrain) await wait();
    }
    if (left <= 0) res.end();
    else if (t.destroyed) res.destroy();
  } finally {
    r.done = true;
    me.readers.delete(r);
    // Browsers close and reopen the connection while buffering, so keep downloading ahead in between.
    if (video && reach(me) && cur === me && ![...me.readers].some(x => x.video)) {
      release(me.linger);
      me.linger = r;
    } else release(r);
  }
}
function raw(req, res, i) {
  const own = localFile(i),
    at = own ? null : find(i),
    f = own || (at && at.f);
  if (!f) return end(res, 404);
  if (own) f.length = f.size;
  const video = VIDEO.test(f.name),
    me = at && at.me;
  if (me && video && me.sel !== at.i) {
    const was = me.t.files[me.sel];
    if (was && me.bg) was.deselect();
    me.bg = false;
    release(me.linger);
    me.linger = null;
    me.pins.clear();
    me.sel = at.i;
    background(me);
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let a = 0,
    b = f.length - 1;
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      a = +m[1];
      if (m[2]) b = Math.min(b, +m[2]);
    } else a = Math.max(0, f.length - m[2]);
  }
  if (a > b) {
    res.writeHead(416, { 'Content-Range': `bytes */${f.length}` });
    return res.end();
  }
  res.writeHead(m ? 206 : 200, {
    'Content-Type': TYPES[f.name.split('.').pop().toLowerCase()] || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Content-Length': b - a + 1,
    ...(m && { 'Content-Range': `bytes ${a}-${b}/${f.length}` }),
  });
  if (req.method === 'HEAD') return res.end();
  if (own) {
    const s = fs.createReadStream(f.path, { start: a, end: b });
    s.on('error', () => res.destroy());
    res.on('close', () => s.destroy());
    return s.pipe(res);
  }
  feed(me, f, a, b, res, video).catch(e => {
    console.log('Reading:', e.message);
    res.destroy();
  });
}
function change(x) {
  const was = set;
  set = clean({ ...set, ...x });
  try {
    fs.writeFileSync(CONF, JSON.stringify(set));
  } catch (e) {
    console.log('Couldn’t save settings:', e.message);
  }
  applyNet();
  if (was.cache !== set.cache || was.saver !== set.saver) loadAgain();
}
// Starts loading the right amount ahead, after a change of cache or data saver.
function loadAgain() {
  balance();
  if (!cur || !cur.t || !cur.t.ready) return;
  background(cur);
  if (!reach(cur)) {
    release(cur.linger);
    cur.linger = null;
  }
  for (const r of cur.readers)
    if (r.video) {
      release(r);
      aim(r);
    }
  trim(cur);
}
function onMobileData(yes) {
  if (yes === metered) return;
  metered = yes;
  applyNet();
  loadAgain();
}
const used = () => {
  let n = 0;
  for (const me of tors.values()) if (me.t && me.t.pieceLength) n += me.have.size * me.t.pieceLength;
  return n;
};
const spare = me => {
  const planned = plannedIn(me);
  let n = 0;
  for (const i of me.have.keys()) if (!planned(i)) n++;
  return n * me.t.pieceLength;
};
const report = () => {
  let free = null;
  try {
    const d = fs.statfsSync(fs.existsSync(DIR) ? DIR : path.dirname(DIR));
    free = d.bavail * d.bsize;
  } catch {}
  return {
    ...set,
    defaults: DEFAULTS,
    used: used(),
    free,
    ffmpeg: !!FF,
    phone: PHONE,
    library: LIB,
    movable: PHONE && !!LIB,
    moved: !!mem.place,
    missing: PHONE && mem.place && LIB !== mem.place ? mem.place : '',
    metered,
    kept: LIB ? Object.values(mem.lib).reduce((a, e) => a + (e.done ? e.size : 0), 0) : 0,
  };
};
const shelf = () => {
  const there = new Map(), // each folder is looked at once
    has = root => {
      if (!there.has(root)) there.set(root, isFolder(root));
      return there.get(root);
    };
  return LIB
    ? Object.entries(mem.lib)
        .filter(([, e]) => e.done && (!e.root || has(e.root)))
        .map(([k, e]) => ({
          k,
          uri: e.uri,
          i: e.i,
          title: e.title,
          name: e.name,
          path: e.path,
          many: e.many,
          size: e.size,
          at: e.at,
          ...(PHONE && { file: savedAt(e) }),
        }))
    : [];
};
