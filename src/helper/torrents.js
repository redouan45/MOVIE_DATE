// ---------- opening and closing torrents
const tors = new Map(),
  gone = new Map(); // every open torrent, by its id; and those still closing
let cur = null,
  tick = 0,
  trouble = ''; // cur: the one being watched
const limit = me => (me && set.cache && !me.plan.has(me.sel) && !saved(me.hash, me.sel) ? set.cache * MB : 0); // no limit on something downloaded for later
// How many pieces ahead to load: as many as the cache holds, about 5 minutes with the data saver, or 0 for the whole movie.
const reach = me => {
  const most = [];
  if (limit(me)) most.push(pieces(me, 0.7));
  if (lean()) most.push(Math.max(3, Math.ceil((me.rate ? me.rate * 300 : 40 * MB) / me.t.pieceLength)));
  return most.length ? Math.min(...most) : 0;
};
const pieces = (me, share) => Math.max(3, Math.floor((set.cache * MB * share) / me.t.pieceLength));
// Writes a link's id the same way every time, so both devices agree on it.
function norm(magnet) {
  const h = /xt=urn:btih:([a-z0-9]+)/i.exec(magnet)[1];
  let hex = h.toLowerCase();
  if (h.length === 32) {
    let bits = '';
    for (const c of h.toUpperCase()) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
    hex = bits
      .match(/.{4}/g)
      .map(x => parseInt(x, 2).toString(16))
      .join('');
  }
  return { hash: hex, uri: magnet.replace(/xt=urn:btih:[a-z0-9]+/i, 'xt=urn:btih:' + hex) };
}
function add(magnet) {
  const { hash, uri } = norm(magnet),
    had = tors.get(hash);
  if (had) {
    had.born = Date.now();
    return had.meta;
  }
  const me = {
    hash,
    uri,
    have: new Map(),
    pins: new Set(),
    readers: new Set(),
    linger: null,
    plan: new Set((mem.dl[hash] || { files: [] }).files),
    on: new Set(),
    born: Date.now(),
    lost: 0,
    tries: [],
    looked: Date.now(),
    gap: 15e3,
    ahead: 0,
    told: 0,
    rate: 0,
    twice: new Set(),
  };
  if (LIB) checkSaved();
  tors.set(hash, me);
  trouble = '';
  me.meta = (async () => {
    await gone.get(hash);
    return new Promise((ok, no) => {
      const saved = path.join(DIR, hash, 'info.torrent');
      let from = uri;
      try {
        from = fs.readFileSync(saved);
      } catch {}
      const t = (me.t = client.add(from, {
        path: DIR,
        store: Store,
        storeCacheSlots: 0,
        ...(Buffer.isBuffer(from) && from.includes('7:privatei1e') ? {} : { announce: TRACKERS }),
      }));
      if (LIB)
        t._verifyPieces = cb =>
          verify(t, hash).then(() => (t.destroyed ? cb(Error('torrent is destroyed')) : cb(null)), cb);
      const mark = t._markVerified,
        fail = e => {
          clearTimeout(timer);
          if (tors.get(hash) === me) tors.delete(hash);
          if (cur === me) cur = null;
          no(e);
        };
      t._markVerified = i => {
        mark.call(t, i);
        me.have.set(i, ++tick);
        for (const r of me.readers) r.wake();
        trim(me);
      };
      // Others stop sending to anyone who seems to have everything. Once parts can be deleted, only announce up to half.
      t.on('wire', w => {
        const have = w.have.bind(w);
        w.told = me.have.size;
        w.have = i => {
          if (limit(me) && w.told > t.pieces.length / 2) return;
          w.told++;
          have(i);
        };
      });
      // A block that rush asked for twice is cancelled on the other side once it's here. (Cancelling any others only wastes what's already on its way.)
      t.on('wire', w =>
        w.on('piece', (i, at) => {
          w.sent = Date.now();
          if (me.twice.delete(i + ':' + at))
            for (const o of t.wires)
              if (o !== w) {
                const q = o.requests.find(q => q.piece === i && q.offset === at);
                if (q) o.cancel(i, at, q.length);
              }
        }),
      );
      const check = t._checkDone;
      t._checkDone = () => {
        check.call(t);
        return !t.destroyed && (t.done = t._hasAllPieces());
      }; // finished means all of it, not just the part in view
      const timer = setTimeout(() => {
        t.destroy();
        fail(Error('Nobody is sharing this right now, or your network blocks torrents.'));
      }, 180e3);
      t.on('ready', () => {
        clearTimeout(timer);
        t.deselect(0, t.pieces.length - 1, false); // only fetch the files we want
        fs.writeFile(saved, t.torrentFile, () => {});
        ok({
          hash,
          uri,
          title: t.name,
          files: t.files
            .map((f, i) => ({
              i,
              name: f.name,
              path: String(f.path).replace(/\\/g, '/'),
              size: f.length,
              video: VIDEO.test(f.name),
              sub: SUB.test(f.name) && f.length < 2e6,
            }))
            .filter(f => f.video || f.sub),
        });
        balance();
      });
      t.on('error', e => {
        console.log('Torrent problem:', e.message);
        if (cur === me || me.plan.size)
          trouble =
            e.code === 'ENOSPC'
              ? 'This device is out of space. Remove a download, or choose a smaller cache in Settings.'
              : 'The download stopped. Open the movie again.';
        fail(e);
      });
    });
  })();
  me.meta.catch(() => {});
  return me.meta;
}
function shut(me) {
  // closes a torrent and deletes what isn't needed again
  tors.delete(me.hash);
  if (cur === me) cur = null;
  if (me.t && !me.t.destroyed) {
    if (LIB && me.t.ready && set.save && me.skip !== me.sel && me.sel !== undefined) queueSave(me, me.sel); // it had just finished
    const mine = savedOf(me.hash),
      again = started(me.hash);
    if (again) mine.push(again.i); // you haven't finished it: keep what's here of that one
    if (mine.length && me.t.ready)
      for (const p of me.have.keys()) if (!mine.some(i => within(me, i, p))) me.t.store.store.del(p);
    const p = new Promise(ok => me.t.destroy({ destroyStore: !mine.length }, ok)).then(() => {
      if (gone.get(me.hash) === p) gone.delete(me.hash);
    });
    gone.set(me.hash, p);
  }
}
// On a TV, when you're done with a movie: nothing of it stays, except downloads for later from before.
function done() {
  if (cur && !cur.plan.size) shut(cur);
  cur = null;
  wipe(tors.keys(), true);
}
function use(me) {
  // the one being watched; anything else that isn't downloaded for later is closed
  cur = me;
  for (const o of [...tors.values()]) if (o !== me && !o.plan.size) shut(o);
}
setInterval(() => makeRoom(LOW), 60e3);
setInterval(() => wipe(tors.keys()), 3600e3);
