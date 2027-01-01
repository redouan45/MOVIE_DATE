// ---------- finding people, speed, and what's needed next
const FEW = 8,
  wanting = t => !t.ready || t._selections.length > 0;
// While few people are found, ask everyone again: after 15 seconds, then less and less often, down to every 2 minutes.
setInterval(() => {
  const now = Date.now();
  for (const me of tors.values()) {
    const t = me.t;
    if (!t || t.destroyed || t.paused || !t.discovery || !wanting(t)) continue;
    if (t.numPeers >= FEW) {
      me.gap = 15e3;
      me.looked = now;
      continue;
    }
    if (now - me.looked < me.gap) continue;
    me.looked = now;
    me.gap = Math.min(me.gap * 2, 120e3);
    me.asked = (me.asked || 0) + 1;
    try {
      if (t.discovery.tracker) t.discovery.tracker.update();
      if (t.discovery.dht) t.discovery._dhtAnnounce();
    } catch (e) {
      console.log('Searching:', e.message);
    }
  }
}, 3000);
// In the Windows tray this keeps running after the page is closed. When no page has been in touch for 10 minutes, it stops
// sharing and searching. Only unfinished downloads for later carry on. Counted in minutes awake, so sleep doesn't matter.
const TRAY = !!process.env.MOVIEDATE_TRAY,
  REST = +process.env.REST_AFTER || 10;
let quietFor = 0;
function rest(me) {
  const t = me.t;
  if (!t || t.destroyed || t.paused || !t.ready) return;
  if ([...me.plan].some(i => t.files[i].progress < 1)) return;
  t.pause();
  for (const w of [...t.wires]) w.destroy();
}
function awake() {
  quietFor = 0;
  for (const me of tors.values())
    if (me.t && me.t.paused) {
      me.t.resume();
      me.gap = 15e3;
      me.looked = 0;
    }
}
if (TRAY && process.platform !== 'win32') {
  const boss = process.ppid;
  setInterval(() => {
    if (process.ppid !== boss) quit();
  }, 2000);
} // the menu bar app is gone, so stop too
const seen = new Map();
let front = '';
let clicked = ''; // a magnet link opened from outside, waiting for the page to pick it up
if (TRAY)
  setInterval(() => {
    if (++quietFor >= REST) for (const me of tors.values()) rest(me);
  }, +process.env.REST_TICK || 60e3);
// Useful bytes per second over the last 12 seconds, counted only while there's something to download.
setInterval(() => {
  const me = cur,
    t = me && me.t;
  if (!t || !t.ready || t.destroyed) return;
  const n = t.downloaded + me.lost,
    d = n - (me.sum ?? n);
  me.sum = n;
  if (wanting(t) && (me.tries.length || d > 0 || t.numPeers)) {
    me.tries.push(Math.max(0, d));
    if (me.tries.length > 12) me.tries.shift();
  }
}, 1000);
// On a TV, downloading at full speed costs the picture its smoothness. With 90 seconds ready, twice what the movie needs is
// plenty, until there are only 45 left.
let easy = false;
function takeItEasy() {
  const me = cur,
    t = me && me.t,
    r = me && ([...me.readers].find(r => r.video) || me.linger);
  let secs = 0;
  if (r && t.ready && !t.destroyed && me.rate && Date.now() - me.told < 15e3) {
    let p = r.p;
    while (p <= r.last && t.bitfield.get(p)) p++;
    secs = ((p - r.p) * t.pieceLength) / me.rate;
  }
  const to = secs > (easy ? 45 : 90);
  if (to) client.throttleDownload(Math.max(3e5, me.rate * 2));
  else if (easy) client.throttleDownload(-1);
  easy = to;
}
if (TV) setInterval(takeItEasy, 1000);
const pace = me => (me.tries.length < 5 ? null : me.tries.reduce((a, b) => a + b, 0) / me.tries.length);
// How long to wait at this speed so the rest never has to stop. "wait" is for the whole movie, "soon" for the next 10 minutes.
function outlook(me, at, ahead, dur) {
  const t = me.t,
    f = t.files[me.sel],
    size = t.pieceLength,
    rate = f.length / dur,
    real = pace(me),
    D = Math.max(1, (real || 0) * 0.85),
    far = reach(me) || Infinity;
  me.ahead = ahead;
  me.told = Date.now();
  me.rate = rate;
  const from = f.offset + Math.min(f.length - 1, (at + ahead) * rate),
    first = Math.floor(from / size);
  let missing = 0,
    wait = 0,
    soon = 0;
  for (let p = first; p <= f._endPiece; p++)
    if (t.pieces[p] && !t.bitfield.get(p)) {
      if (p - first > far) break; // it won't load further than this for now
      missing += t.pieces[p].missing;
      const due = ahead + Math.max(0, p * size - from) / rate,
        w = missing / D - due;
      if (w > wait) wait = w;
      if (due < 600 && w > soon) soon = w;
    }
  return {
    known: real !== null || !missing,
    wait: Math.min(1e6, wait),
    soon: Math.min(1e6, soon),
    speed: real || 0,
    rate,
    small: !!reach(me) && missing > 0 && real !== null && real * 0.85 < rate,
  };
}
// When playback is about to run out, blocks stuck with slow people are also asked from faster ones. The first copy wins.
const BLOCK = Piece.BLOCK_LENGTH;
setInterval(() => {
  const me = cur,
    t = me && me.t;
  if (!t || !t.ready || t.destroyed || t.wires.length < 2 || process.env.NO_RUSH) return;
  // Asking twice costs some download, so be generous only when there's speed to spare. Otherwise only step in for someone who has stopped sending.
  const room = !lean() && (pace(me) || 0) > me.rate * 1.5;
  if (Date.now() - me.told < 5000 && me.ahead > (room ? 15 : 10)) return;
  const now = Date.now(),
    quiet = w =>
      w.requests.length > 0 && now - Math.max(w.sent || 0, w.requests[0].since || now) > (room ? 1200 : 4000),
    slow = w => (quiet(w) ? 1 : 1 / Math.max(1, w.downloadSpeed())),
    todo = new Set();
  let left = 48;
  for (const r of me.readers)
    if (r.video && !r.done)
      for (
        let p = r.p, n = Math.max(1, Math.min(4, Math.ceil((me.rate * 8) / t.pieceLength)));
        p <= r.last && p < r.p + n;
        p++
      )
        if (t.pieces[p] && !t.bitfield.get(p)) todo.add(p);
  if (!todo.size) return;
  const held = new Map(); // block -> who has been asked, and when it should arrive
  for (const w of t.wires)
    w.requests.forEach((q, k) => {
      q.since = q.since || now;
      if (!todo.has(q.piece)) return;
      const id = q.piece + ':' + q.offset / BLOCK,
        h = held.get(id) || { who: [], eta: Infinity, age: Infinity };
      h.who.push(w);
      h.eta = Math.min(h.eta, (k + 1) * BLOCK * slow(w));
      h.age = Math.min(h.age, (now - q.since) / 1000);
      held.set(id, h);
    });
  for (const p of todo) {
    const piece = t.pieces[p];
    if (!piece || !piece._buffer) continue;
    for (let b = 0; b < piece._chunks && left; b++) {
      const h = held.get(p + ':' + b);
      if (
        !h ||
        piece._buffer[b] ||
        h.who.length > (room ? 2 : 1) ||
        !((h.age > 0.7 && h.eta > (room ? 1.5 : 4)) || (room && h.age > 4))
      )
        continue;
      let best = null,
        eta = room && h.age > 4 ? 4 : h.eta / 2;
      for (const w of t.wires) {
        if (w.peerChoking || w.destroyed || w.type === 'webSeed' || h.who.includes(w) || !w.peerPieces.get(p)) continue;
        const e = (w.requests.length + 1) * BLOCK * slow(w);
        if (e < eta) {
          eta = e;
          best = w;
        }
      }
      if (!best) continue;
      piece._cancellations.push(b);
      if (t._request(best, p, false)) {
        left--;
        me.twice.add(p + ':' + b * BLOCK);
        me.rushed = (me.rushed || 0) + 1;
      } else {
        const i = piece._cancellations.lastIndexOf(b);
        if (i >= 0) piece._cancellations.splice(i, 1);
      }
    }
  }
}, 250);
