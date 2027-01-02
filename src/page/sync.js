/* ---------- how ready each side is ---------- */
// wait: seconds to wait now so the rest of the movie never stops. soon: the same for the next 10 minutes. ahead: seconds already in the player.
const NONE = { ok: false, known: false, wait: 0, soon: 0, ahead: 0, speed: 0, at: 0 };
let mine = NONE,
  mate = NONE,
  told = false;
const fresh = x => x.ok && Date.now() - x.at < 7000;
// The slower of the two decides, because you watch together.
function both() {
  const a = fresh(mine) ? mine : null,
    b = conn?.open && same() && them.file && fresh(mate) ? mate : null,
    l = [a, b].filter(Boolean);
  if (!l.length) return null;
  const w = l.reduce((x, y) => (y.wait > x.wait ? y : x));
  return {
    known: l.every(x => x.known),
    wait: w.wait,
    soon: Math.max(...l.map(x => x.soon)),
    speed: w.speed,
    small: w === a && a.small,
    saver: w === a && a.saver,
    who: w === a ? 'Your' : `${them.name}’s`,
    two: l.length > 1,
  };
}
const span = s =>
  s < 50
    ? `${Math.max(10, Math.ceil(s / 10) * 10)} seconds`
    : s < 90
      ? '1 minute'
      : s < 5400
        ? `${Math.ceil(s / 60)} minutes`
        : `${(s / 3600).toFixed(1)} hours`;
function verdict() {
  const x = both();
  if (!x) return '';
  if (x.wait > 1e5 && x.known) return `${x.who} side isn’t receiving anything. Still looking.`;
  if (!x.known) return 'Checking your speed…';
  const go = here() > 1 ? 'carry on' : 'start';
  if (x.small && x.saver)
    return 'It may pause: your internet is too slow for the data saver. You can turn it off in Settings.';
  if (x.small) return `It may pause. Set Cache size to “Whole movie” in Settings.`;
  if (x.wait <= 8) {
    if (told) {
      told = false;
      if (!going()) toast(`Safe to ${go} now`);
    }
    return `Safe to ${go} now`;
  }
  if (x.wait > 30) told = true;
  const why = x.two ? ` ${x.who} side is slower.` : '';
  return x.wait > 5400
    ? `Too slow to watch now. Needs about ${span(x.wait)} of downloading first.`
    : `Wait about ${span(x.wait)} to avoid pauses.${why}`;
}

/* ---------- sync ---------- */
const dur = () => (!ready ? them.file?.dur || 0 : v.duration || 0);
function target() {
  const t = S.pos + (S.playing ? Math.max(0, Date.now() - S.at) / 1000 : 0),
    d = dur();
  return d ? Math.min(t, d) : t;
}
const here = () => (ready && S.playing && !v.paused ? v.currentTime : target());
const going = () => S.playing || !!S.hold;
function commit(playing, pos, why, hold) {
  // Starting a moment in the future lets both sides begin together despite network delay.
  S = { playing, pos: Math.max(0, pos), at: Date.now() + (playing ? 350 : 0), rev: S.rev + 1, by: me, hold: !!hold };
  send({ t: 'state', s: S, why });
  apply();
}
let startT = 0,
  jumped = 0,
  slow = 0,
  held = 0,
  heldAt = 0,
  goneOn = 0,
  again = 0,
  whole = false,
  best = 0,
  bestAt = 0;
// Our own pauses. The browser tells about them later, sometimes only when the movie should be playing again.
let ours = false;
const halt = () => {
  if (v.paused) return;
  ours = true;
  v.pause();
};
const LONGEST = 300; // never hold the movie longer than this, in seconds
function apply() {
  clearTimeout(startT);
  v.playbackRate = 1;
  if (ready) {
    const t = target();
    if (Math.abs(v.currentTime - t) > (S.playing ? 0.2 : 0.04)) {
      v.currentTime = t;
      jumped = Date.now();
    }
    if (S.playing) {
      const w = S.at - Date.now();
      if (w > 0) {
        halt();
        startT = setTimeout(startLocal, w);
      } else startLocal();
    } else halt();
  }
  if (!S.playing) $('tap').hidden = true;
  showMode();
}
const blocked = e => {
  if (e.name === 'NotAllowedError') $('tap').hidden = false;
};
const startLocal = () => {
  if (S.playing && ready && target() < v.duration - 0.05) v.play().catch(blocked);
};
$('tap').onclick = () => {
  $('tap').hidden = true;
  apply();
};

const ahead = () => {
  for (let i = 0; i < v.buffered.length; i++)
    if (v.buffered.start(i) <= v.currentTime + 0.1 && v.buffered.end(i) > v.currentTime)
      return v.buffered.end(i) - v.currentTime;
  return 0;
};
// Safari sometimes never finishes a skip, also when that part is loaded. Asking again helps, or else opening the movie again.
let stuck = 0;
function unstick() {
  if (!ready || !v.seeking || chip?.on || !torrent || torrent.direct || !has(v.currentTime)) stuck = 0;
  else if (++stuck === 10) v.currentTime = v.currentTime + 0.05;
  else if (stuck > 25) {
    stuck = 0;
    console.warn('The skip didn’t finish');
    reopen();
  }
}
setInterval(() => {
  unstick();
  // If one side runs out of downloaded video, both wait, then both carry on.
  if (held && (held !== S.rev || !ready)) held = 0;
  if (held) {
    // Wait for the slower side too, and load enough that it shouldn't stop again: the rest of the movie if that's quick, otherwise the next 10 minutes.
    const been = (Date.now() - heldAt) / 1000,
      x = both(),
      need = !x ? 0 : !x.known ? (been < 8 ? 9 : 0) : whole ? x.wait : x.soon,
      enough = need <= 1 || been > LONGEST;
    // Stopping again soon after the last time asks for more each time. Browsers sometimes stop loading ahead while paused, so settle for less if nothing more comes.
    const want = Math.min(cfg.cushion * 2 ** again, cfg.buffer - 5),
      a = ahead();
    if (a > best + 0.3) {
      best = a;
      bestAt = Date.now();
    }
    const still = (Date.now() - Math.max(bestAt, heldAt)) / 1000,
      cushion = still > 10 ? 0.5 : still > 5 ? Math.min(2, want) : want,
      other = conn?.open && same() && fresh(mate) && them.file ? mate.ahead : 99;
    if (
      enough &&
      v.readyState >= 3 &&
      !v.seeking &&
      (a > cushion || v.currentTime + a > v.duration - 1) &&
      (other > 2 || been > 30)
    ) {
      held = 0;
      goneOn = Date.now();
      commit(true, v.currentTime);
    }
  }
  if (S.playing && ready && !v.paused && Date.now() > S.at && v.readyState < 3 && !v.ended) {
    if (++slow >= (chip?.on && v.seeking ? 10 : 4)) {
      slow = 0;
      commit(false, v.currentTime, 'is buffering, hold on', true);
      held = S.rev;
      heldAt = Date.now();
      again = heldAt - goneOn < 120000 ? Math.min(3, again + 1) : 0;
      best = 0;
      bestAt = heldAt;
      const x = both();
      whole = !!x && x.known && x.wait <= LONGEST;
      shareReady();
    }
    return;
  }
  slow = 0;
  if (S.playing && ready && !v.paused && !v.seeking && Date.now() > S.at) {
    const d = v.currentTime - target();
    if (Math.abs(d) > 1.2) {
      if (Date.now() - jumped > 2500) {
        v.currentTime = target() + 0.15;
        jumped = Date.now();
      }
    } else v.playbackRate = Math.abs(d) < 0.04 ? 1 : 1 - Math.max(-0.08, Math.min(0.08, d * 0.4));
  } else if (S.playing && ready && v.paused && !v.ended && $('tap').hidden && Date.now() > S.at + 500) startLocal();
}, 400);

// A pause we didn't ask for (headset button, phone switched apps) pauses both.
v.addEventListener('pause', () => {
  if (ours) return void (ours = false);
  if (S.playing && ready && v.paused && !v.ended && Date.now() > S.at) {
    track();
    commit(false, v.currentTime, 'paused');
  }
});
v.addEventListener('playing', () => (ours = false));
v.addEventListener('ended', () => {
  track();
  if (S.playing) commit(false, v.duration);
});

const can = () => ready || !!them.file;
const toggle = () => {
  if (!can()) return;
  if (S.playing) track();
  if (S.playing) commit(false, here(), 'paused');
  else {
    const t = here(),
      d = dur();
    commit(true, d && t > d - 0.5 ? 0 : t, 'pressed play');
  }
};
const jump = s => {
  if (can()) {
    const t = Math.max(0, Math.min(dur() || 1e9, here() + s));
    commit(going(), t, `skipped to ${fmt(t)}`);
  }
};
$('play').onclick = toggle;
$('back').onclick = () => jump(-10);
$('fwd').onclick = () => jump(10);
let drag = false;
$('seek').oninput = () => {
  drag = true;
  paint();
};
$('seek').onchange = () => {
  drag = false;
  const t = +$('seek').value;
  if (can()) commit(going(), t, `skipped to ${fmt(t)}`);
};
if (navigator.mediaSession)
  for (const [k, f] of [
    ['play', () => S.playing || toggle()],
    ['pause', () => S.playing && toggle()],
    ['seekbackward', () => jump(-10)],
    ['seekforward', () => jump(10)],
  ])
    try {
      navigator.mediaSession.setActionHandler(k, f);
    } catch {}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && room) {
    ping();
    apply();
    if (!conn && peer?.disconnected) enter();
  }
});
