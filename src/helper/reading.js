// ---------- who reads what: picking pieces for the player
// Files are named "torrent id - number".
const find = k => {
  const m = /^([a-f0-9]{40})-(\d+)$/.exec(k || ''),
    me = m && tors.get(m[1]),
    f = me && me.t && me.t.ready && me.t.files[+m[2]];
  return f ? { me, f, i: +m[2] } : null;
};
// How far ahead to download for a reader: to the end of the file, or as far as the cache or the data saver allows.
function aim(r) {
  const t = r.t;
  if (t.destroyed || r.done) return;
  const far = r.video ? reach(r.me) : 0,
    to = far ? Math.min(r.last, r.p + far - 1) : r.last;
  if (r.sel && r.sel[1] === to && r.sel[0] <= r.p) return;
  if (r.sel && to > r.sel[1] && to !== r.last && to - r.sel[1] < far / 8 && r.sel[0] <= r.p) return;
  if (r.sel) t.deselect(...r.sel, r.prio);
  r.sel = [r.p, to];
  t.select(r.p, to, r.prio);
}
const release = r => {
  if (r && r.sel) {
    if (!r.t.destroyed) r.t.deselect(...r.sel, r.prio);
    r.sel = null;
  }
};
function background(me) {
  // the whole movie downloads in the background unless only the next part should
  const f = me.t.files[me.sel];
  if (!f) return;
  if (me.bg) {
    f.deselect();
    me.bg = false;
  }
  if (!reach(me)) {
    f.select();
    me.bg = true;
  }
}
