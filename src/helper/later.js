// ---------- downloads for later
async function plan(magnet, i, on, keepIt) {
  // keepIt: take it off the list, but leave a finished movie in the folder
  const { hash, uri } = norm(magnet);
  if (on) {
    await add(uri);
    const me = tors.get(hash),
      f = me && me.t && me.t.files[i];
    if (!f || !VIDEO.test(f.name)) throw Error('That video isn’t in this torrent.');
    makeRoom(f.length * (1 - f.progress) + 300 * MB);
    if (free(DIR) < f.length * (1 - f.progress) + 300 * MB)
      throw Error('There isn’t enough free space on this device.');
    me.plan.add(i);
    mem.dl[hash] = { uri, files: [...me.plan] };
  } else {
    if (LIB && !keepIt) {
      unsave(hash, i);
      const o = tors.get(hash);
      if (o) {
        o.skip = i;
        if (o === cur && o.sel === i) cur = null;
      }
    }
    const me = tors.get(hash),
      left = (mem.dl[hash] ? mem.dl[hash].files : []).filter(x => x !== i);
    if (left.length) mem.dl[hash].files = left;
    else delete mem.dl[hash];
    if (me) {
      me.plan.delete(i);
      if (me.on.delete(i) && me.t.files) me.t.deselect(me.t.files[i]._startPiece, me.t.files[i]._endPiece, 0.5);
      if (!me.plan.size && me !== cur) shut(me);
      else if (me.t && me.t.ready && me.sel !== i) {
        const f = me.t.files[i],
          planned = plannedIn(me);
        for (let p = f._startPiece; p <= f._endPiece; p++)
          if (me.have.has(p) && !planned(p) && !within(me, me.sel, p)) drop(me, p);
      }
    } else if (!left.length) wipe(cur ? [cur.hash] : []);
  }
  remember();
  balance();
}
const within = (me, i, p) => {
  const f = me.t.files[i];
  return !!f && p >= f._startPiece && p <= f._endPiece;
};
// Pieces of a movie that's downloaded for later or saved. Gives a check, so the list is only looked up once.
const plannedIn = me => {
  const own = [...new Set([...me.plan, ...savedOf(me.hash)])];
  return p => own.some(i => within(me, i, p));
};
// What you're watching comes first: other downloads wait until it's all here.
function balance() {
  const c = cur && cur.t && cur.t.ready ? cur : null,
    f = c && c.t.files[c.sel],
    watching = !!f && [...c.readers].some(r => r.video) && f.progress < 1;
  for (const me of tors.values())
    if (me.t && me.t.ready && !me.t.destroyed)
      for (const i of me.plan) {
        const f = me.t.files[i],
          want = f.progress < 1 && !lean() && (!watching || (me === c && i === c.sel));
        if (want && !me.on.has(i)) {
          me.on.add(i);
          me.t.select(f._startPiece, f._endPiece, 0.5);
        } else if (!want && me.on.delete(i)) me.t.deselect(f._startPiece, f._endPiece, 0.5);
      }
}
setInterval(balance, 3000);
// Already saved, but the folder can't be reached now: don't download it again.
const outOfReach = h => savedOf(h).some(i => saved(h, i).done && !isFolder(rootOf(saved(h, i))));
const resume = () => {
  for (const h in mem.dl) if (!tors.has(h) && !outOfReach(h)) add(mem.dl[h].uri).catch(() => {});
  if (LIB)
    for (const [k, e] of Object.entries(mem.lib))
      if (!e.done && !tors.has(k.slice(0, 40)) && !jobs.some(j => j.k === k)) add(e.uri).catch(() => {});
};
setInterval(resume, 60e3);
setTimeout(resume, 500);
const ready = () =>
  Object.entries(mem.dl).flatMap(([h, d]) =>
    d.files.map(i => {
      const me = tors.get(h),
        t = me && me.t,
        f = t && t.ready && t.files[i];
      return {
        k: `${h}-${i}`,
        got: f ? f.progress : 0,
        looking: !f,
        waiting: !!f && f.progress < 1 && !me.on.has(i),
        saver: lean(),
        peers: t ? t.numPeers : 0,
        down: f && f.progress < 1 && me.on.has(i) ? t.downloadSpeed : 0,
      };
    }),
  );

// Forget a piece, so the engine will fetch it again if it's needed.
function drop(me, i) {
  const t = me.t,
    n = t.pieces.length;
  t.bitfield.set(i, false);
  t.pieces[i] = new Piece(i === n - 1 ? t.lastPieceLength : t.pieceLength);
  t._reservations[i] = [];
  for (const f of t.files) if (i >= f._startPiece && i <= f._endPiece) f.done = false;
  me.lost += t.pieceLength;
  me.have.delete(i);
  t.store.store.del(i);
}
// With a cache limit, keep what's just been watched, what's coming up, and the file's index. The rest goes, oldest first.
function trim(me, all) {
  const t = me.t;
  if (!t || !t.ready || (!all && !limit(me))) return;
  const spots = [...me.readers].filter(r => r.video).map(r => r.p);
  if (!spots.length && me.linger) spots.push(me.linger.p);
  if (!spots.length && !all) return;
  const goal = all ? 0 : limit(me),
    planned = plannedIn(me),
    loose = [...me.have].filter(([i]) => !planned(i));
  let used = loose.length * t.pieceLength;
  if (used <= goal) return;
  const back = set.cache ? pieces(me, 0.15) : 4,
    on = set.cache ? pieces(me, 0.7) : 8;
  const old = loose
    .filter(([i]) => !me.pins.has(i) && !spots.some(p => i >= p - back && i <= p + on))
    .sort((a, b) => a[1] - b[1]);
  for (const [i] of old) {
    if (used <= goal * 0.97) break;
    drop(me, i);
    used -= t.pieceLength;
  }
  if (old.length) {
    t.done = false;
    for (const w of [...t.wires]) if (w.told > t.pieces.length * 0.9) w.destroy();
  } // they think we're complete: reconnect
}
