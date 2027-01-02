/* ---------- movies and shows ---------- */
let helper = null,
  torrent = null,
  busy = false,
  feed = null,
  url = '',
  probe = 0,
  view = 'home';
let job = 0,
  pack = null,
  chosen = -1,
  turn = { n: 0, by: '' },
  autoplay = 0,
  sheet = null,
  looks = 0;
// pack: everything watchable in the open torrent. chosen: the file we're on. turn: who chose last, so both sides settle on one.
// sheet: a torrent that's only being looked at. autoplay: start by itself once both sides are ready.
const loading = t => {
  $('load').textContent = t;
};
const note = t => {
  $('note').textContent = t;
  $('note').hidden = !t;
};
const hash = u => (/btih:(\w+)/i.exec(u || '') || /^movie-file:(\w+)$/.exec(u || '') || [])[1]?.toLowerCase();
const same = () => !!pack && !!them.magnet && pack.hash === hash(them.magnet.uri) && chosen === them.magnet.i;
const titled = () => {
  const f = pack.vids.find(f => f.i === chosen);
  return f && show() ? `${pack.title}: ${label(f)}` : pack.title;
};
const show = (p = pack) => !!p && p.vids.length > 1,
  numbered = p => p.vids.some(f => f.e !== null);
const gb = n => (n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB');
const make = (tag, props, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

function setView(x) {
  if (view === 'watch' && x !== 'watch' && going()) commit(false, here(), 'went back to the home screen');
  if (view === 'watch' && x !== 'watch' && fullNow()) leaveFull();
  view = x;
  $('app').dataset.view = x;
  $('home').hidden = x === 'home';
  chip?.look();
  $('app').classList.remove('chat');
  $('ccp').hidden = $('epp').hidden = true;
  if (x === 'home') drawHome();
  dock();
  showMode();
}
// The phone's back button: closes whatever is on top, then goes home. Answers false when there's nothing left to close.
window.goBack = () => {
  if (tv && tvBack()) return true;
  if ($('set').open) $('set').close();
  else if ($('mk').open) $('mk').close();
  else if (!$('ccp').hidden || !$('epp').hidden) {
    $('ccp').hidden = $('epp').hidden = true;
    showMode();
  } else if (!$('stks').hidden && $('stks').offsetParent) showStickers(false);
  else if ($('app').classList.contains('chat')) $('shut').click();
  else if (searchBack()) return true;
  else if (view !== 'home' && !$('app').hidden) $('home').click();
  else return false;
  return true;
};
$('home').onclick = $('stop').onclick = () => {
  if (view === 'watch' && busy && !ready) {
    stopTorrent();
    pack = null;
    chosen = -1;
    sendInfo();
  }
  setView('home');
};
function showMode() {
  const f = pack?.vids.find(f => f.i === chosen),
    w = view === 'watch';
  $('wait').hidden = ready;
  put($('wtitle'), f ? (show() ? label(f) : pack.title) : 'Opening…');
  $('epbar').hidden = !show();
  const inv = invite();
  $('inv').hidden = !inv || w;
  if (inv) {
    put(
      $('inv').firstChild,
      them.label ? `${them.name} opened “${them.label}”` : `${them.name} is opening something to watch`,
    );
    put($('inv').lastChild, 'Watch together');
  }
  const alone = !conn?.open,
    waitFor = !alone && !(same() && them.file);
  const hold = !S.playing && S.hold;
  $('big').hidden = !(
    ready &&
    w &&
    !S.playing &&
    $('next').hidden &&
    $('epp').hidden &&
    $('ccp').hidden &&
    $('tap').hidden
  );
  const x = both(),
    left = x && x.known ? Math.min(LONGEST, x.wait <= LONGEST ? x.wait : x.soon) : 0;
  put(
    $('bigs'),
    hold
      ? `${left > 8 ? `${x.wait > LONGEST ? 'Up to' : 'About'} ${span(left)}, so it stops less. ` : ''}${tv ? 'Press OK' : 'Tap'} to play anyway.`
      : verdict(),
  );
  put(
    $('bigt'),
    hold
      ? S.by === me && !(x?.two && x.who !== 'Your')
        ? 'Loading more of the movie'
        : `Loading more for ${them.name}`
      : alone
        ? `${them.name} isn’t here. You can still watch.`
        : waitFor
          ? `${them.name} is still loading it`
          : here() > 1
            ? `${fmt(here())}, ${them.name} is ready`
            : `${them.name} is ready`,
  );
  paint();
}
$('big').onclick = () => toggle();
// Something your partner opened that you haven't.
const invite = () =>
  them.magnet && them.magnet.i >= 0 && !same() && !(busy && pack?.hash === hash(them.magnet.uri)) ? them.magnet : null;
$('inv').lastChild.onclick = () => {
  const g = invite();
  if (g) open(g.uri, g.i, g);
};

async function fetchLink(uri) {
  const x = await tellEngine('add', uri),
    d = await x.json();
  if (!x.ok) throw Error(d.error);
  const all = d.files.filter(f => f.video).map(f => ({ ...f, src: `${d.hash}-${f.i}` })),
    big = Math.max(...all.map(f => f.size));
  if (!all.length) throw Error('There’s no video in this torrent.');
  // Leave out samples and tiny extras, but keep short episodes.
  const vids = all.filter(f => f.size > big * 0.04 && !/(^|[\W_])sample([\W_]|$)/i.test(f.path)),
    p = {
      uri: d.uri,
      hash: d.hash,
      subs: d.files.filter(f => f.sub).map(f => ({ ...f, src: `${d.hash}-${f.i}` })),
      vids: order(vids.length ? vids : all),
    };
  const nm = tidy((p.vids.length > 1 ? d.title : p.vids[0].name.replace(/\.\w+$/, '')) || '');
  p.title = nm.replace(/[ (]*\bS\d{1,2}\b.*$/i, '').replace(/[ (]+$/, '') || nm || 'Movie';
  return p;
}
// ---- looking at a link before deciding
$('mform').onsubmit = e => {
  e.preventDefault();
  const x = $('magnet').value.trim();
  if (x) {
    $('magnet').value = '';
    $('magnet').blur();
    if (!/^magnet:/i.test(x)) search(x);
    else look(x);
  }
};
// from: the search it came from, with the file to start with. The other person only ever gets the link.
async function look(uri, from) {
  if (!from) steps = [];
  const n = ++looks;
  sheet = page = null;
  blank('Opening the link…', 'Looking for people sharing this…');
  setView('info');
  $('infov').scrollTop = 0;
  const tick = setInterval(async () => {
    if (n !== looks || view !== 'info') return;
    try {
      const x = await (await fetch('looking/' + hash(uri))).json();
      if (n === looks && !sheet && x.peers)
        $('iload').textContent =
          `Found ${x.peers} ${x.peers === 1 ? 'person' : 'people'} sharing this, getting the details…`;
    } catch {}
  }, 1500);
  try {
    const p = pack && pack.hash === hash(uri) ? pack : await fetchLink(uri);
    if (n === looks) {
      sheet = p;
      if (from?.tt) p.tt = from.tt; // so what's opened from here belongs to that title
      if (from?.want) p.wants = from.want;
      wanted = from || null;
      drawSheet();
    }
  } catch (e) {
    if (n === looks) {
      $('ititle').textContent = 'That didn’t open';
      $('iload').textContent = e.message || 'Check that the Movie Date program is still running.';
      $('ibtns').replaceChildren(make('button', { textContent: 'Try again', onclick: () => look(uri, from) }));
    }
  } finally {
    clearInterval(tick);
  }
}
let wanted = null;
function drawSheet() {
  const p = sheet;
  if (!p) return;
  $('ititle').textContent = p.title;
  $('iload').hidden = false;
  if (p.vids.length === 1) {
    const f = p.vids[0],
      at = mark(f),
      k = f.src,
      on = inPlan(k);
    $('iload').textContent =
      `${gb(f.size)}${+at > 30 ? `, you stopped at ${fmt(+at)}` : ''}${phoneData ? '. You’re on mobile data.' : ''}`;
    $('ibtns').replaceChildren(
      make('button', {
        className: 'main',
        textContent: +at > 30 ? 'Continue watching' : 'Watch now',
        onclick: () => open(p.uri, f.i),
      }),
      ...(on || !tv
        ? [
            make('button', {
              textContent: on ? 'Remove the download' : 'Download for later',
              onclick: () => {
                on ? planDrop(k) : planAdd(p, f);
                on ? drawSheet() : setView('home');
              },
            }),
          ]
        : []),
      make('button', {
        className: 'quiet',
        textContent: onWatch(p.hash) ? 'Saved for later ✓' : 'Save for later',
        onclick: () => {
          onWatch(p.hash) ? watchDrop(p.hash) : watchAdd(p);
          drawSheet();
        },
      }),
    );
    $('ieps').replaceChildren();
    return;
  }
  const hit =
    wanted &&
    (p.vids.find(f => f.i === wanted.i) ||
      (wanted.want && p.vids.find(f => f.s === wanted.want.s && f.e === wanted.want.e)));
  const next = mem.recent.find(r => r.hash === p.hash),
    to = !hit && next && (next.end ? next.next : { i: next.i, ep: next.ep });
  $('iload').textContent =
    `${p.vids.length} ${numbered(p) ? 'episodes' : 'videos'}. ${tv ? 'Choose one to watch it.' : 'Tap one to watch it, or the arrow to download it for later.'}${phoneData ? ' You’re on mobile data.' : ''}`;
  $('ibtns').replaceChildren(
    ...(hit
      ? [make('button', { className: 'main', textContent: `Watch ${label(hit)}`, onclick: () => open(p.uri, hit.i) })]
      : []),
    ...(to
      ? [
          make('button', {
            className: 'main',
            textContent: `${next.end ? 'Next' : 'Continue'}: ${to.ep}`,
            onclick: () => open(p.uri, to.i),
          }),
        ]
      : []),
    make('button', {
      className: 'quiet',
      textContent: onWatch(p.hash) ? 'Saved for later ✓' : 'Save for later',
      onclick: () => {
        onWatch(p.hash) ? watchDrop(p.hash) : watchAdd(p);
        drawSheet();
      },
    }),
  );
  episodes($('ieps'), p, f => open(p.uri, f.i), true);
}
const cross = (label, title, onclick) =>
  make('button', { className: 'quiet icon', ariaLabel: label, title, innerHTML: CROSS, onclick });
const CROSS = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  ARROW = '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>',
  TICK = '<svg viewBox="0 0 24 24"><path d="M5 13l5 5L19 7"/></svg>';
function episodes(box, p, pick, get) {
  box.replaceChildren();
  let last;
  for (const f of p.vids) {
    const head =
      f.e === null ? (numbered(p) ? 'Extras' : '') : f.s === null ? '' : f.s === 0 ? 'Specials' : `Season ${f.s}`;
    if (head !== last && head) box.append(make('h3', { textContent: head }));
    last = head;
    const now = p === pack && f.i === chosen,
      at = mark(f),
      b = make('button', { onclick: () => pick(f) }),
      got = local.get(f.src);
    if (f.e !== null) b.append(make('b', { textContent: f.e + (f.e2 ? '–' + f.e2 : '') }));
    b.append(
      make('span', { dir: 'auto', textContent: f.title || (f.e === null ? f.name : `Episode ${f.e}`) }),
      make('small', {
        textContent: now
          ? 'Now playing'
          : at === 'end'
            ? 'Watched'
            : +at > 30
              ? `Stopped at ${fmt(+at)}`
              : got
                ? got.got >= 1
                  ? 'Downloaded'
                  : `Downloading ${Math.floor(got.got * 100)}%`
                : gb(f.size),
      }),
    );
    if (now) b.setAttribute('aria-current', 'true');
    const row = make('div', { className: 'ep' }, b);
    if (get && (!tv || inPlan(f.src))) {
      const on = inPlan(f.src),
        g = make('button', {
          className: 'get',
          title: on ? 'Remove the download' : 'Download for later',
          innerHTML: on ? TICK : ARROW,
          onclick: () => {
            inPlan(f.src) ? planDrop(f.src) : planAdd(p, f);
            const y = $('infov').scrollTop;
            drawSheet();
            $('infov').scrollTop = y;
          },
        });
      g.ariaLabel = `${g.title}: ${label(f)}`;
      g.setAttribute('aria-pressed', on);
      row.append(g);
    }
    box.append(row);
  }
}
// ---- opening something to watch. With "theirs" we're joining the partner's choice; without it, it's ours and they follow.
async function open(uri, i, theirs) {
  page = null;
  if (/^movie-file:/.test(uri)) return watchFile(hash(uri), theirs);
  if (pack?.hash === hash(uri) && chosen === i && (ready || busy)) return setView('watch');
  if (S.playing && ready) commit(false, here());
  const keepPack = pack?.hash === hash(uri) ? pack : sheet?.hash === hash(uri) ? sheet : null;
  stopTorrent();
  if (!keepPack) {
    pack = null;
    chosen = -1;
  }
  ready = false;
  v.pause();
  const n = ++job;
  busy = true;
  loading('Looking for people sharing this…');
  setView('watch');
  try {
    const p = keepPack || (await fetchLink(uri));
    if (n !== job) return;
    pack = p;
    const now = them.magnet && hash(them.magnet.uri) === pack.hash && them.magnet.i === i ? them.magnet : theirs,
      f = pack.vids.find(f => f.i === i) || pack.vids[0];
    await episode(f, now);
  } catch (e) {
    if (n === job) fail(e);
  }
}
async function episode(f, theirs, auto) {
  autoplay = 0;
  track();
  $('epp').hidden = true;
  if (theirs) turn = { n: theirs.n || 0, by: theirs.by || '' };
  else {
    turn = { n: Math.max(turn.n, them.magnet?.n || 0) + 1, by: me };
    commit(false, 0, `opened ${show() ? label(f) : pack.title}`.slice(0, 60));
    if (auto) autoplay = S.rev;
  }
  chosen = f.i;
  stopTorrent();
  ready = false;
  v.pause();
  clearSubs();
  note('');
  sendInfo();
  if (view !== 'watch') setView('watch');
  tieLink(pack, f);
  delete pack.wants;
  const n = job;
  await openTorrent(f).catch(e => {
    if (n + 1 === job || n === job) fail(e);
  });
}
function follow() {
  const g = them.magnet;
  if (!g || g.i < 0 || !helper) return;
  const newer = g.n > turn.n || (g.n === turn.n && g.by > turn.by);
  if (!newer) return;
  if (pack && hash(g.uri) === pack.hash) {
    const f = pack.vids.find(f => f.i === g.i);
    if (!f) return;
    if (f.i === chosen && (ready || busy)) {
      turn = { n: g.n, by: g.by };
      return;
    }
    toast(`${them.name} opened ${show() ? label(f) : pack.title}`);
    return episode(f, g);
  }
  // Something you've already watched or downloaded opens by itself. Anything new waits for you to say yes.
  const h = hash(g.uri),
    b = /^movie-file:/.test(g.uri) && boxes.get(h);
  if (b ? b.mine || b.state === 'done' : mem.recent.some(r => r.hash === h) || inPlan(`${h}-${g.i}`)) {
    toast(`${them.name} opened something to watch`);
    open(g.uri, g.i, g);
  } else if (view !== 'home') toast(`${them.name} opened something new. It’s on your home screen.`);
}
const upNext = () => (show() ? pack.vids[pack.vids.findIndex(f => f.i === chosen) + 1] : null);
$('next').onclick = () => {
  const f = upNext();
  if (f) episode(f, null, true);
};
$('epbar').onclick = () => {
  const o = $('epp').hidden;
  $('ccp').hidden = true;
  $('epp').hidden = !o;
  if (o) {
    const l = make('div', { className: 'eps' });
    episodes(l, pack, f => {
      if (f.i === chosen && ready) {
        $('epp').hidden = true;
        showMode();
      } else episode(f);
    });
    $('epp').replaceChildren(head(numbered(pack) ? 'Episodes' : 'Videos', $('epp')), l);
    l.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
  }
  wake();
  showMode();
};
const head = (t, box) =>
  make(
    'div',
    { className: 'hd' },
    make('h2', { textContent: t }),
    make('button', {
      className: 'quiet',
      textContent: 'Close',
      onclick: () => {
        box.hidden = true;
        showMode();
      },
    }),
  );
setInterval(() => {
  if (!autoplay) return;
  if (S.rev !== autoplay) return void (autoplay = 0);
  if (ready && (!conn?.open || (same() && them.file?.name === file.name))) {
    autoplay = 0;
    commit(true, S.pos);
  }
}, 300);
const fail = e => {
  busy = false;
  loading(e.message || 'Something went wrong. Check that the Movie Date program is still running.');
  showMode();
};
function stopTorrent() {
  job++;
  busy = false;
  feed?.abort();
  feed = null;
  torrent = null;
  chip?.close();
  $('net').hidden = true;
}
async function openTorrent(f) {
  const n = ++job;
  busy = true;
  loading('Opening…');
  showMode();
  const info = await fetch('probe/' + f.src).then(async x => {
    const y = await x.json();
    if (!x.ok) throw Error(y.error);
    return y;
  });
  if (n !== job) return;
  file = { name: f.name, size: f.size };
  const ok = i =>
    /^(h264|vp8|vp9|av1)$/.test(i.video) &&
    !(i.video === 'h264' && i.ten) &&
    i.audio.length < 2 &&
    i.audio.every(a => /^(aac|mp3|opus|vorbis)$/.test(a.codec)) &&
    /mp4|webm/.test(i.box) &&
    !/\.mkv$/i.test(f.name);
  torrent = { uri: pack.uri, i: f.i, src: f.src, info, a: 0, s: null };
  torrent.easy = !info?.video || ok(info);
  // The audio and subtitle languages you chose last time are used again when this movie has them.
  const us = mem.us || {},
    a = info?.audio?.find(a => a.lang && a.lang === us.audio);
  if (a) torrent.a = a.n;
  const s = us.sub && info?.subs?.filter(s => s.text && s.lang === us.sub).sort((a, b) => a.forced - b.forced)[0];
  if (s) {
    torrent.s = s.n;
    sub = { kind: 'in', id: s.n };
  }
  // This exact movie reopens the way you last left it: audio, subtitles and volume.
  const pr = mem.prefs[pack.hash] || {};
  if (Number.isInteger(pr.audio) && info?.audio?.some(a => a.n === pr.audio)) torrent.a = pr.audio;
  if (pr.sub === 'off') {
    torrent.s = null;
    sub = { kind: 'off', id: 0 };
  } else if (Number.isInteger(pr.sub)) {
    const sm = info?.subs?.find(x => x.n === pr.sub && x.text);
    if (sm) {
      torrent.s = pr.sub;
      sub = { kind: 'in', id: pr.sub };
    }
  }
  const pv = pr.vol ?? mem.us?.vol;
  if (pv != null && isFinite(pv)) {
    $('vol').value = pv;
    vol();
  }
  // In a show, offer only this episode's subtitle files when they can be told apart.
  const stem = f.name.replace(/\.\w+$/, '').toLowerCase(),
    fits = pack.subs.filter(x => {
      const p = parse(x);
      return x.path.toLowerCase().includes(stem) || (f.e !== null && p.e === f.e && (p.s ?? f.s) === f.s);
    });
  torrent.files = fits.length ? fits : pack.subs;
  $('net').hidden = !/^magnet:/.test(pack.uri);
  load();
}
// Straight into the browser when it can, otherwise through the converter (which is also what hands us built-in subtitles).
function load() {
  if (chip && torrent.info?.video && torrent.how !== 'page') return chipLoad();
  torrent.direct = torrent.easy && !cfg.always && torrent.s === null;
  if (torrent.direct) {
    ready = false;
    ms = null;
    sb = null;
    v.src = 'raw/' + torrent.src;
    v.load();
  } else openMse();
}
stage.ondragover = e => e.preventDefault();
stage.ondrop = e => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f && /\.(srt|vtt)$/i.test(f.name)) loadSubs(f);
  else offer(e.dataTransfer.files);
};
v.onloadedmetadata = () => {
  ready = true;
  busy = false;
  loading('');
  clearTimeout(probe);
  probe = 0;
  const saved = +mark(file) || 0;
  if ((S.rev === 0 || (turn.by === me && !S.playing && S.pos === 0)) && saved > 30 && saved < v.duration - 60) {
    commit(false, saved);
    if (autoplay) autoplay = S.rev;
  }
  sendInfo();
  apply();
  showMode();
};
// From the same moment, and playing again if it was only waiting for more.
function reopen() {
  if (S.hold) commit(true, v.currentTime);
  load();
}
// When the browser can't play the file after all: repackaged first, then converted. False when there's nothing left to try.
function otherWay() {
  if (!torrent?.info?.video || (!torrent.direct && torrent.converting)) return false;
  if (!torrent.direct) torrent.must = true;
  torrent.easy = false;
  reopen();
  return true;
}
v.onerror = () => {
  if (!v.getAttribute('src')) return;
  if (otherWay()) return;
  ready = false;
  file = null;
  sendInfo();
  fail(Error('This browser can’t play that file. Look for an MP4 or H.264 version.'));
};
v.addEventListener('playing', () => {
  if (!probe)
    probe = setTimeout(() => {
      // Only now, because Safari knows the picture's size later than the length.
      if (!v.videoWidth && !v.paused && !document.hidden && !otherWay())
        note(
          'This browser can’t show the picture in this file. Try Chrome or Edge, or set “Convert the video” to Always in Settings.',
        );
      if (v.webkitAudioDecodedByteCount === 0 && !v.paused)
        note('No sound found in this file. If it should have sound, look for another version.');
    }, 4000);
});
