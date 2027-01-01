/* ---------- on a TV: the movie plays behind the page, in Android's own player ---------- */
// The page uses this like a <video>. Player.java in the Android app does the playing and tells how it's going twice a second.
class TvMovie extends EventTarget {
  constructor(page) {
    super();
    this.page = page; // the page's own <video>, for what Android's player can't do
    this.on = false;
    this.n = 0; // numbers what we ask, so an answer from before a skip isn't used
    this.last = '';
    this.reset();
    for (const x of ['loadedmetadata', 'error', 'pause', 'ended', 'playing', 'seeking'])
      page.addEventListener(x, () => this.on || this.say(x));
  }
  reset() {
    this.now = { at: 0, from: 0, to: 0, dur: 0, w: 0, h: 0, on: false, is: 'loading' };
    this.since = 0;
    this.stopped = true;
    this.known = false;
    this.skipping = false;
    this.speed = 1;
  }
  say(name) {
    const e = new Event(name);
    this['on' + name]?.(e);
    this.dispatchEvent(e);
  }
  // live: with the sound converted by the engine, which starts again for every place that isn't loaded
  open(what, { live = false, sound = 0, at = 0, dur = 0 } = {}) {
    if (this.page.getAttribute('src')) {
      this.page.removeAttribute('src');
      this.page.load();
    }
    const play = this.on && !this.stopped;
    if (!this.on || this.what !== what || this.live !== live) this.reset();
    Object.assign(this, { on: true, what, live, sound, dur });
    this.start(at);
    if (play) this.play();
    this.look();
  }
  start(at) {
    Object.assign(this.now, { at, from: at, to: at, on: false, is: 'loading' });
    const from = Math.max(0, at - 1).toFixed(3);
    const url = this.live ? `mse/${this.what}?ss=${from}&a=${this.sound}&x=0${this.words()}` : `raw/${this.what}`;
    this.speed = 1;
    phone.movieOpen(++this.n, new URL(url, location.href).href, at, this.sound, this.live ? this.dur : 0);
    phone.movieFit(stage.dataset.crop || 'fit');
    if (!this.stopped) phone.moviePlay(true);
  }
  // While only the sound is converted, the subtitles come from the converter, like everywhere else.
  words() {
    this.hearing?.abort();
    if (torrent.s === null) return '';
    const k = rand(20);
    this.hearing = new AbortController();
    listen(k, this.hearing.signal, torrent);
    return `&s=${torrent.s}&k=${k}`;
  }
  close() {
    this.hearing?.abort();
    if (!this.on) return;
    this.on = false;
    this.n++;
    phone.movieClose();
    this.reset();
    this.look();
  }
  // The page lets the movie through only while you're watching it.
  look() {
    const on = this.on && view === 'watch';
    if (on === this.shown) return;
    this.shown = on;
    document.documentElement.classList.toggle('behind', on);
    if (this.on) phone.movieShow(on);
  }
  hear(x) {
    if (!this.on || x.n !== this.n) return;
    for (const c of x.cues) hearCue(c);
    if (x.is === 'trouble') return this.say('trouble');
    const was = this.now;
    this.now = { ...x, at: x.at / 1000, from: x.from / 1000, to: x.to / 1000, dur: x.dur / 1000 };
    this.since = x.now;
    if (x.chip)
      this.last = `TV player${this.live ? ', converted sound' : ''}, ${x.w} × ${x.h}, ${x.chip}, ${x.missed} of ${x.shown + x.missed} pictures missed`;
    if (x.is !== 'loading') this.skipping = false;
    if (!this.known && x.is !== 'loading' && this.duration) {
      this.known = true;
      this.say('loadedmetadata');
    }
    if (x.on && !was.on) this.say('playing');
    if (x.is === 'over' && was.is !== 'over') {
      this.stopped = true;
      this.say('ended');
    } else if (!x.want && !this.stopped && this.known && was.want) {
      this.stopped = true; // another app wanted the sound, or the TV went to sleep
      this.say('pause');
    }
  }
  play() {
    if (!this.on) return this.page.play();
    this.stopped = false;
    this.now.want = false;
    phone.moviePlay(true);
    return Promise.resolve();
  }
  pause() {
    if (!this.on) return this.page.pause();
    this.now.at = this.currentTime;
    this.now.on = false;
    this.stopped = true;
    phone.moviePlay(false);
  }
  load() {
    this.page.load();
  }
  getAttribute(x) {
    return this.page.getAttribute(x);
  }
  get src() {
    return this.page.src;
  }
  set src(x) {
    this.close();
    this.page.src = x;
  }
  get currentTime() {
    if (!this.on) return this.page.currentTime;
    const { at, on } = this.now,
      t = on ? at + (Math.max(0, Date.now() - this.since) / 1000) * this.speed : at;
    return Math.min(t, this.duration || t);
  }
  set currentTime(t) {
    if (!this.on) return void (this.page.currentTime = t);
    const { from, to } = this.now,
      near = this.currentTime + 15; // soon loaded
    this.skipping = true;
    if (this.live && (t < from || (t > to - 1 && t > near))) this.start(t);
    else {
      Object.assign(this.now, { at: t, on: false, is: 'loading' });
      if (!this.live && (t > to || t < from)) Object.assign(this.now, { from: t, to: t });
      phone.movieSeek(++this.n, t);
    }
    this.say('seeking');
  }
  get duration() {
    return this.on ? this.dur || this.now.dur || NaN : this.page.duration;
  }
  get paused() {
    return this.on ? this.stopped : this.page.paused;
  }
  get ended() {
    return this.on ? this.now.is === 'over' : this.page.ended;
  }
  get seeking() {
    return this.on ? this.skipping : this.page.seeking;
  }
  get readyState() {
    return this.on ? (this.now.is === 'loading' ? 2 : 4) : this.page.readyState;
  }
  get buffered() {
    if (!this.on) return this.page.buffered;
    const { at, to } = this.now;
    return { length: 1, start: () => Math.min(at, this.currentTime), end: () => Math.max(at, to) };
  }
  get videoWidth() {
    return this.on ? this.now.w || 1 : this.page.videoWidth;
  }
  get webkitAudioDecodedByteCount() {
    return this.on ? undefined : this.page.webkitAudioDecodedByteCount;
  }
  get playbackRate() {
    return this.on ? this.speed : this.page.playbackRate;
  }
  // Every change of speed is a little work for the sound, so small differences wait until they're worth it.
  set playbackRate(r) {
    if (!this.on) return void (this.page.playbackRate = r);
    const off = Math.abs(r - 1),
      to = off < (this.speed === 1 ? 0.035 : 0.01) ? 1 : r > 1 ? 1.05 : 0.95;
    if (to === this.speed) return;
    this.now.at = this.currentTime;
    this.since = Date.now();
    this.speed = to;
    phone.movieRate(to);
  }
  set volume(x) {
    this.page.volume = x;
  }
  set muted(x) {
    this.page.muted = x;
  }
}
const chip = tv && phone.movieOpen ? new TvMovie($('v')) : null,
  v = chip || $('v');
window.tvMovieSays = x => chip?.hear(x);

// How this movie is played: whole, with only the sound converted, or by the page like everywhere else.
function chipLoad(how = torrent.how || 'whole') {
  torrent.how = how;
  ready = false;
  ms = null;
  sb = null;
  torrent.direct = true;
  insideSubs.clear();
  chip.open(torrent.src, {
    ...{ live: how === 'sound', sound: torrent.a, dur: torrent.info.dur },
    at: S.rev ? target() : 0,
  });
}
chip?.addEventListener('trouble', () => {
  if (!torrent) return;
  const { how } = torrent,
    sound = torrent.info.audio.length;
  console.warn('Android’s player:', how, chip.now);
  if (how === 'whole' && sound) return chipLoad('sound');
  torrent.how = 'page';
  chip.last = `Browser player, as the TV player can’t do this one${how === 'sound' ? ', even with converted sound' : ''}`;
  chip.close();
  load();
});
// Another sound track, from the same place
function chipSound() {
  const at = chip.currentTime;
  chip.open(torrent.src, { live: torrent.how === 'sound', sound: torrent.a, dur: torrent.info.dur, at });
}

// ---- subtitles inside the movie. Every language arrives while the movie loads, so turning one on is instant.
const insideSubs = new Map(); // which one: what it says so far
function hearCue([n, kind, at, text]) {
  const t = at / 1000,
    list = insideSubs.get(n) || [],
    clock = x => x.split(':').reduce((a, b) => a * 60 + +b, 0);
  insideSubs.set(n, list);
  let c = null;
  if (kind === 'ass') {
    const p = text.replace(/^Dialogue: /, '').split(','),
      e = p[1]?.split(':') || [];
    const long = clock(e.slice(0, 3).join(':')) + (+e[3] || 0) / 100;
    c = {
      a: t,
      b: t + long,
      x: p
        .slice(10)
        .join(',')
        .replace(/\{[^}]*\}/g, '')
        .replace(/\\[Nn]/g, '\n')
        .trim(),
    };
  } else if (kind === 'tx3g') {
    const x = text.trim(), // each one lasts until the next
      before = list[list.length - 1];
    if (before && before.open && before.a < t) Object.assign(before, { b: t, open: false });
    c = { a: t, b: t + 10, x, open: true };
  } else {
    const [s] = parseSubs(text);
    if (s) c = { a: t, b: t + s.b - s.a, x: s.x };
  }
  if (!c || !c.x || list.some(o => o.a === c.a && o.x === c.x)) return;
  list.push(c);
  list.sort((a, b) => a.a - b.a);
  if (sub.kind === 'in' && sub.id === n && chip.on) cues = list;
}
