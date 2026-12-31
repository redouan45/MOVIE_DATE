/* ---------- what this device remembers (kept by the program, so it survives browser clean-ups) ---------- */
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
  },
  dirty = new Set(),
  memT = 0;
function keep(...what) {
  for (const k of what) dirty.add(k);
  clearTimeout(memT);
  memT = setTimeout(flush, 400);
}
function flush() {
  clearTimeout(memT);
  if (!dirty.size || !helper) return;
  const x = JSON.stringify(Object.fromEntries([...dirty].map(k => [k, mem[k]])));
  dirty.clear();
  tellEngine('memory', x, { keepalive: x.length < 6e4 }).catch(() => {});
}
addEventListener('pagehide', flush);
const key = f => `moviedate:${f.name}:${f.size}`;
const mark = f => mem.marks[key(f)] ?? store.get(key(f)); // seconds, or "end"
// Where you were on your other device, for the Continue card.
function recentGot(r) {
  if (!r || !/^[a-f0-9]{40}$/.test(r.hash) || !/^magnet:\?/.test(r.uri) || !r.uri.toLowerCase().includes(r.hash))
    return;
  if (mem.recent.some(x => x.hash === r.hash && x.at >= num(r.at))) return;
  const x = {
    hash: r.hash,
    uri: str(r.uri, 8e3),
    i: num(r.i),
    name: str(r.name, 300),
    size: num(r.size),
    title: str(r.title, 200),
    ep: str(r.ep, 160),
    pos: num(r.pos),
    dur: num(r.dur),
    end: !!r.end,
    next: r.next ? { i: num(r.next.i), ep: str(r.next.ep, 160) } : null,
    at: Math.min(num(r.at), Date.now()),
  };
  mem.recent = [x, ...mem.recent.filter(y => y.hash !== x.hash)].slice(0, 24);
  mem.marks[key(x)] = x.end ? 'end' : Math.round(x.pos);
  keep('recent', 'marks');
}
function track() {
  if (!ready || !file || !(v.currentTime > 5)) return;
  const d = v.duration,
    end = d - v.currentTime < Math.min(60, d * 0.05);
  mem.marks[key(file)] = end ? 'end' : Math.round(v.currentTime);
  const ks = Object.keys(mem.marks);
  if (ks.length > 600) delete mem.marks[ks[0]];
  if (pack && /^magnet:/.test(pack.uri)) {
    const f = pack.vids.find(f => f.i === chosen),
      n = end && upNext();
    mem.recent = [
      {
        hash: pack.hash,
        uri: pack.uri,
        i: chosen,
        name: f.name,
        size: f.size,
        title: pack.title,
        ep: show() ? label(f) : '',
        pos: v.currentTime,
        dur: d,
        end,
        next: n ? { i: n.i, ep: label(n) } : null,
        at: Date.now(),
      },
      ...mem.recent.filter(r => r.hash !== pack.hash),
    ].slice(0, 24);
  }
  trackEpisode(d, end);
  histTouch();
  keep('marks', 'recent');
}
setInterval(() => {
  if (S.playing) track();
}, 15000); // also when you pause, close or go back
