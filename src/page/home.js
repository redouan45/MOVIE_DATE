/* ---------- home ---------- */
const rows = new Map();
// Rows are updated in place, so a button never disappears from under your finger while numbers change.
function row(box, id, shape, build) {
  let r = rows.get(id);
  if (!r || r.shape !== shape) {
    const el = make('div', { className: 'item' }),
      set = build(el);
    r?.el.replaceWith(el);
    rows.set(id, (r = { el, set, shape }));
  }
  return r;
}
function lay(box, list) {
  const els = list.map(r => r.el);
  if (els.length !== box.childElementCount || els.some((e, i) => box.children[i] !== e)) box.replaceChildren(...els);
}
const line = (h, title, ep) => {
  h.textContent = ep ? `${title}: ${ep}` : title;
  h.dir = 'auto';
};
let homeTab = '', // empty until you pick one: then the first tab with something in it
  asking = ''; // the row whose x was pressed, or 'page' for everything on a title's page

// Everything you two have, from all the lists, with each movie and episode once. A group is one card: {key, type, title,
// at, es: what there is to play, links, keys: what ties it to a title (see tie), tt: that title's number, t: the title, added}.
function gather() {
  const all = new Map(), // "hash-number": one video
    links = []; // saved links with several videos
  const add = (hash, i, x, more) => {
    const k = `${hash}-${i}`,
      e = all.get(k) || { k, hash, i, uri: x.uri, title: x.title, ep: '', at: 0, tv: false };
    all.set(
      k,
      Object.assign(e, more, { at: Math.max(e.at, x.at || 0), ep: e.ep || epName(x), tv: e.tv || isSeries(x) }),
    );
  };
  for (const x of live()) add(x.hash, x.i, x, { plan: x });
  for (const x of shelf) {
    const name = tidy((x.many ? x.title : x.name.replace(/\.\w+$/, '')) || '') || x.name,
      title = name.replace(/[ (]*\bS\d{1,2}(E\d{1,3})?\b.*$/i, '') || name;
    add(x.k.slice(0, 40), x.i, { ...x, title, ep: x.many ? label(parse(x)) : '' }, { file: x });
  }
  for (const x of mem.recent) {
    if (!x.end) add(x.hash, x.i, x, { rec: x });
    else if (x.next) add(x.hash, x.next.i, { ...x, name: '', ep: x.next.ep }, { rec: x });
  }
  for (const x of liveWatch())
    if (x.single) add(x.k, x.i, x, { watch: x });
    else links.push({ ...x, hash: x.k, tv: watchIsSeries(x), watch: x });
  const tv = new Set([...all.values(), ...links].filter(x => x.tv).map(x => x.hash));
  for (const x of mem.ids) if (x.id && !x.gone) x.h.length === 40 ? tv.add(x.h) : tv.delete(x.h.slice(0, 40));
  const movies = new Map(),
    series = new Map();
  const group = (to, key, type, title, t) => {
    if (!to.has(key))
      to.set(key, { key, type, title, at: 0, es: [], links: [], keys: [], tt: '', t: null, added: null });
    const g = to.get(key);
    if (t && !g.tt) Object.assign(g, { tt: t.id, t: { id: t.id, type, name: t.name, year: t.year } });
    return g;
  };
  for (const e of [...all.values(), ...links]) {
    const flat = x => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    if (!tv.has(e.hash)) {
      const own = (e.ep || '').replace(/^Episode \d+(–\d+)?(: )?/, ''), // a film out of a pack goes by its own name
        t = tieOf(e.k),
        g = group(movies, t?.id || e.k, 'movie', own || e.title, t?.id && t);
      g.es.push({ ...e, title: own || e.title, ep: '' });
      if (e.k !== e.hash) g.keys.push(e.k);
      g.at = Math.max(g.at, e.at);
      continue;
    }
    const t = tieOf(e.hash),
      id = t?.id || flat(e.title.replace(/[ (]*\b(19|20)\d\d\)?$/, '')) || flat(e.title) || e.hash,
      g = group(series, id, 'series', e.title, t?.id && t);
    if (e.at >= g.at) Object.assign(g, { at: e.at, title: e.title });
    if (!g.keys.includes(e.hash)) {
      g.keys.push(e.hash);
      g.links.push({ hash: e.hash, uri: e.uri });
    }
    if (e.k === e.hash) g.links.find(l => l.hash === e.hash).watch = e;
    g.es.push(e);
  }
  for (const x of liveTitles()) {
    const g = group(x.type === 'series' ? series : movies, x.id, x.type, x.name, x);
    g.added = x;
    g.at = Math.max(g.at, x.at);
  }
  for (const g of [...movies.values(), ...series.values()])
    if (g.tt) g.title = detailsOf(g.tt)?.name || g.t.name || g.title;
  const place = e => (/^S(\d+)/.exec(e.ep)?.[1] || 0) * 1000 + +(/(?:E|Episode )(\d+)/.exec(e.ep)?.[1] || 0);
  for (const g of series.values()) g.es.sort((a, b) => place(a) - place(b));
  const latest = (a, b) => b.at - a.at;
  return { movies: [...movies.values()].sort(latest), series: [...series.values()].sort(latest) };
}
// How far a video's download is, here and at your partner's.
const share = e => {
  const m = local.get(e.k),
    t = theirs.get(e.k);
  return { m, t, pct: m ? Math.floor(m.got * 100) : e.file ? 100 : 0 };
};
const loadingHere = e => !!local.get(e.k) && local.get(e.k).got < 1;
function loadText(e) {
  const m = local.get(e.k),
    size = e.plan?.size || 0,
    n = `Downloading ${Math.floor(m.got * 100)}%`;
  if (m.looking) return 'Looking for people sharing it…';
  if (m.waiting)
    return `Download ${m.saver ? (phoneData ? 'waits for Wi-Fi' : 'waits while the data saver is on') : 'waits while you watch'}`;
  if (m.down > 2e4) return `${n}, ${speedOf(m.down)}${eta((size * (1 - m.got)) / m.down)}`;
  return m.peers ? n : `${n}, nobody is sharing it right now`;
}
function standing(e) {
  if (loadingHere(e)) return loadText(e);
  const { pct, t } = share(e),
    r = e.rec,
    left = r && !r.end ? `${fmt(r.dur - r.pos)} left` : '',
    where =
      pct === 100
        ? e.plan && t === 100
          ? 'Ready on both sides'
          : 'On this device'
        : e.plan
          ? `Not on this device yet, ${gb(e.plan.size)}`
          : e.watch
            ? 'Saved for later'
            : '',
    seen = !left && e.file && mark(e.file) === 'end' ? 'Watched' : '';
  const x = [left || seen, where].filter(Boolean);
  return x.length > 1 ? `${x[0]}, ${x[1][0].toLowerCase()}${x[1].slice(1)}` : x[0] || 'Saved for later';
}
const start = e => (e.k === e.hash ? step({ uri: e.uri }) : open(e.uri, e.i));
// Closes a movie that's about to be deleted.
function closeOpen(k) {
  if (pack?.vids.find(f => f.i === chosen)?.src !== k) return;
  track();
  if (going()) commit(false, here());
  stopTorrent();
  pack = null;
  chosen = -1;
  ready = false;
  sendInfo();
}
// On a TV a movie only takes space while it's open, so it's closed for good a while after you left it.
let leftAt = 0;
function tvClosed() {
  const f = pack?.vids.find(f => f.i === chosen);
  if (f) closeOpen(f.src);
  return tellEngine('done', '', { keepalive: true }).catch(() => {});
}
if (tv)
  setInterval(() => {
    if (view === 'watch' || !torrent) leftAt = 0;
    else if (!leftAt) leftAt = Date.now();
    else if (Date.now() - leftAt > 10 * 60e3) tvClosed();
  }, 5000);
const hasFile = e => !!e.file || local.has(e.k),
  isShared = e => !!(e.plan || e.watch);
function remove(list, fileToo, title) {
  if (title) titleDrop(title.id);
  for (const e of list) {
    if (fileToo && hasFile(e)) {
      closeOpen(e.k);
      shelf = shelf.filter(y => y.k !== e.k);
    }
    if (e.plan) planDrop(e.k, fileToo);
    else if (fileToo && hasFile(e)) dl(e, false);
    if (e.watch) watchDrop(e.hash);
    if (e.rec && (fileToo || !e.file)) mem.recent = mem.recent.filter(r => r.hash !== e.hash);
  }
  keep('recent');
  asking = '';
  drawHome();
}
// Removing never happens by itself: this opens first, and says what will happen.
function question(list, title) {
  const files = list.filter(hasFile).length,
    shared = !!title || list.some(isShared),
    listed = !!title || list.some(e => isShared(e) || (e.rec && !e.file)),
    both = shared ? ' for both of you' : '';
  const say = files
    ? `${files > 1 ? `${files} files are` : 'The file is'} on this device.${shared ? ' Taking it off the list is for both of you.' : ''}`
    : `This takes it off the list${both}.`;
  return make(
    'div',
    { className: 'ask' },
    make('p', { textContent: say }),
    make(
      'div',
      {},
      ...(listed
        ? [
            make('button', {
              textContent: files ? 'Remove, keep the file' : 'Remove',
              onclick: () => remove(list, false, title),
            }),
          ]
        : []),
      ...(files
        ? [
            make('button', {
              textContent: `${listed ? 'Remove and delete' : 'Delete'} the file${files > 1 ? 's' : ''}`,
              onclick: () => remove(list, true, title),
            }),
          ]
        : []),
      make('button', {
        className: 'quiet',
        textContent: 'Cancel',
        onclick: () => {
          asking = '';
          drawHome();
        },
      }),
    ),
  );
}
const ask = (id, title) =>
  cross(`Remove ${title}`, 'Remove…', () => {
    asking = asking === id ? '' : id;
    drawHome();
  });

// One thing to play, on the page of its movie or show. alone: the page itself already has the button to watch it.
function videoRow(box, e, alone) {
  const name = e.ep || e.title,
    id = 'v' + e.k,
    missing = !!e.plan && !hasFile(e),
    bars = !!e.plan && (loadingHere(e) || (hasFile(e) && theirs.get(e.k) < 100)),
    main = e.rec && !e.rec.end ? 'Continue' : e.k === e.hash ? 'Choose' : 'Watch';
  const r = row(box, id, [name, missing, bars, main, asking === id, isShared(e), hasFile(e), alone].join(), el => {
    const h = make('h3'),
      p = make('p'),
      two = make('div', { className: 'two' }),
      bar = () => [make('span'), make('progress', { max: 100 }), make('span')],
      a = bar(),
      b = bar();
    let now = e;
    if (bars) two.append(...a, ...b);
    line(h, name, '');
    if (!missing && !bars) el.classList.add('slim');
    el.append(
      h,
      p,
      ...(bars ? [two] : []),
      make(
        'div',
        { className: 'act' },
        ...(missing && !tv ? [make('button', { textContent: 'Download', onclick: () => dl(now.plan, true) })] : []),
        ...(alone ? [] : [make('button', { className: 'main', textContent: main, onclick: () => start(now) })]),
        ask(id, name),
      ),
      ...(asking === id ? [question([e])] : []),
    );
    return x => {
      now = x;
      p.textContent = standing(x);
      const { pct, t } = share(x);
      if (bars)
        for (const [q, who, n] of [
          [a, 'You', pct],
          [b, them.name, t ?? null],
        ]) {
          q[0].textContent = who;
          q[1].value = n || 0;
          q[1].className = n === 100 ? 'full' : '';
          q[2].textContent = n === null ? '–' : n === 100 ? 'Ready' : `${n}%`;
        }
    };
  });
  r.set(e);
  return r;
}
const newest = list => list.filter(e => e.rec).sort((a, b) => b.rec.at - a.rec.at)[0];
// A poster, with how it stands on top. Everything else is on its page.
function card(g) {
  const d = g.tt ? wantDetails(g.t) : null;
  return Object.assign(
    row($(g.type === 'series' ? 'series' : 'movies'), 'c' + g.key, [g.tt, g.title].join(), el => {
      const art = make('div', { className: 'poster' }),
        name = make('h3', { textContent: g.title, dir: 'auto' }),
        facts = make('p'),
        flag = make('span', { className: 'flag' }),
        bar = make('progress', { max: 1 }),
        b = make('button', {}, art, name, facts);
      if (g.tt) {
        const i = make('img', { alt: '', loading: 'lazy', src: poster(g.tt) });
        i.onerror = () => i.remove();
        art.append(make('span', { className: 'name', textContent: g.title, dir: 'auto' }), i);
      } else art.append(make('span', { className: 'name', textContent: g.title, dir: 'auto' }));
      art.append(flag, bar);
      el.className = 'card';
      el.append(b);
      return (g, d) => {
        const m = mainOf(g),
          loading = g.es.find(loadingHere),
          fresh = isNew(g),
          r = m?.e?.rec,
          part = r && !r.end ? r.pos / (r.dur || 1) : m?.part || 0,
          seen = g.type !== 'series' && g.es.some(e => e.file && mark(e.file) === 'end');
        b.onclick = () => openTitle(g.t || { id: '', type: g.type, name: g.title }, g.es[0]?.k);
        flag.textContent = loading
          ? `${Math.floor(local.get(loading.k).got * 100)}%`
          : fresh
            ? 'New'
            : seen || g.es.some(hasFile)
              ? '✓'
              : '';
        flag.className = 'flag' + (fresh && !loading ? ' new' : '');
        flag.hidden = !flag.textContent;
        bar.hidden = !(part > 0);
        bar.value = part;
        facts.textContent = [d?.year || g.t?.year, d?.rating && `★ ${d.rating}`].filter(Boolean).join(' · ');
        b.title = say2(g);
        b.setAttribute(
          'aria-label',
          [g.title, facts.textContent, fresh ? 'New episode' : '', say2(g)].filter(Boolean).join(', '),
        );
      };
    }),
    { g, d },
  );
}
function addArt(el, id) {
  const i = make('img', { className: 'art', alt: '', src: poster(id) });
  i.onerror = () => {
    i.remove();
    el.classList.remove('art');
  };
  el.classList.add('art');
  el.append(i);
}
// One card on top: the movie that's open, or the last thing you didn't finish.
function topCard(all, series) {
  if (pack && ready)
    return row($('nowbox'), 'now', pack.hash + chosen, el => {
      const h = make('h3'),
        p = make('p'),
        g = make('progress', { max: 1 }),
        back = make('button', { className: 'main', textContent: 'Back to movie', onclick: () => setView('watch') });
      el.append(h, p, g, make('div', { className: 'act' }, back));
      return () => {
        line(h, pack.title, show() ? label(pack.vids.find(f => f.i === chosen)) : '');
        p.textContent = `Open now, at ${fmt(here1())}`;
        g.value = here1() / (dur() || 1);
      };
    });
  const e = newest(all);
  // The next episode of a show whose episodes each came from a link of their own.
  const up = series.map(g => ({ g, n: nextEp(g) })).sort((a, b) => (b.n?.last || 0) - (a.n?.last || 0))[0];
  if (up?.n?.last > (e ? e.rec.at + 6e4 : 0))
    return row($('nowbox'), 'top', ['up', up.g.key, up.n.s, up.n.e].join(), el => {
      const m = mainOf(up.g);
      addArt(el, up.g.tt);
      const h = make('h3');
      line(h, up.g.title, `S${up.n.s} E${up.n.e}`);
      el.append(
        h,
        make('p', { textContent: m.part ? m.says.replace(/^.*?, /, '') : up.n.name || 'The next episode' }),
        make('progress', { max: 1, value: m.part || 0, hidden: !m.part }),
        make(
          'div',
          { className: 'act' },
          make('button', {
            className: 'main',
            textContent: m.part ? 'Continue' : 'Next episode',
            onclick: () => mainOf(up.g).go(),
          }),
        ),
      );
      return () => {};
    });
  if (!e) return null;
  const x = e.rec;
  return row($('nowbox'), 'top', [e.k, x.end, e.title, e.tt].join(), el => {
    const h = make('h3'),
      p = make('p'),
      g = make('progress', { max: 1, hidden: x.end });
    line(h, e.title, e.ep);
    if (e.tt) addArt(el, e.tt);
    const go = make('button', {
      className: 'main',
      textContent: x.end ? 'Next episode' : 'Continue',
      onclick: () => open(e.uri, e.i),
    });
    el.append(h, p, g, make('div', { className: 'act' }, go));
    return e => {
      p.textContent = e.rec.end ? `You finished ${e.rec.ep}` : `${fmt(e.rec.dur - e.rec.pos)} left`;
      g.value = e.rec.pos / (e.rec.dur || 1);
    };
  });
}
function historyRows() {
  return mem.history
    .filter(h => !h.gone)
    .sort((a, b) => b.at - a.at)
    .slice(0, 40)
    .map(x => {
      const r = row($('hist'), 'h' + x.k, 'hist', el => {
        const h = make('h3'),
          p = make('p', { className: 'whose' }),
          mine = make('button', { className: 'heart', textContent: '\u2665' }),
          them2 = make('span', { className: 'heart them', textContent: '\u2665', hidden: true }),
          note = make('input', { className: 'note', maxLength: 16, placeholder: 'add a note' });
        mine.setAttribute('aria-label', 'I liked this');
        note.setAttribute('aria-label', 'Your one-word note');
        mine.onclick = () => histMark(x.k, 'heart', !mem.history.find(h => h.k === x.k)?.heart[mySeat()]);
        note.oninput = () => {
          clearTimeout(note._t);
          note._t = setTimeout(() => histMark(x.k, 'note', note.value.trim()), 600);
        };
        note.onblur = () => histMark(x.k, 'note', note.value.trim());
        el.append(
          h,
          make('div', { className: 'hist-r' }, mine, them2, note),
          p,
          make(
            'div',
            { className: 'act' },
            make('button', { className: 'main', textContent: 'Watch again', onclick: () => open(x.uri, x.i) }),
            cross(`Remove ${x.title}`, 'Remove from history', () => histForget(x.k)),
          ),
        );
        return y => {
          line(h, y.title, y.ep);
          const si = mySeat(),
            o = 1 - si;
          mine.classList.toggle('on', y.heart?.[si] === true);
          them2.hidden = y.heart?.[o] !== true;
          if (document.activeElement !== note) note.value = y.note?.[si] || '';
          const tn = y.note?.[o];
          p.textContent = tn
            ? `${them.name}: \u201c${tn}\u201d`
            : y.heart?.[o] === true
              ? `${them.name} liked this`
              : '';
          p.hidden = !p.textContent;
        };
      });
      r.set(x);
      return r;
    });
}
const EMPTY = {
  movies: 'No movies yet. Type a title above to find one, or paste a magnet link.',
  series: 'No series yet. Type a title above to add a whole show, or paste a magnet link.',
  hist: 'What you two watch together shows up here.',
};
function drawHome() {
  if (view !== 'home') return drawTitle();
  const here = !!conn?.open;
  const seat = mem.us?.seat ? 2 : 1,
    other = 3 - seat;
  $('w' + seat).classList.add('here');
  $('w' + other).classList.toggle('here', here);
  $('n' + seat).textContent = myName.slice(0, 9);
  $('n' + other).textContent = them.known ? them.name.slice(0, 9) : '';
  $('hi').textContent = here ? `${them.name} is here` : them.known ? `Waiting for ${them.name}` : 'Your room is ready';
  $('hisub').textContent = here
    ? 'Pick something to watch together.'
    : them.known
      ? 'Get a movie ready meanwhile.'
      : `Your partner joins with the code ${pretty(room)}`;
  const { movies, series } = gather(),
    all = [...movies, ...series].flatMap(g => g.es.map(e => ({ ...e, title: g.title, tt: g.tt }))),
    top = topCard(all, series);
  lay($('nowbox'), top ? [top] : []);
  top?.set(newest(all));
  const hist = historyRows(),
    tab = homeTab || (movies.length || !series.length ? 'movies' : 'series');
  for (const [id, groups] of [
    ['movies', movies],
    ['series', series],
  ]) {
    const cards = groups.map(card);
    for (const c of cards) c.set(c.g, c.d);
    lay($(id), cards);
  }
  match([...movies, ...series]);
  lay($('hist'), hist);
  const tabs = [
    ['movies', 'Movies', movies.length],
    ['series', 'Series', series.length],
    ['hist', 'History', 0],
  ];
  const buttons = tabs.map(([id, name]) =>
    row($('tabs'), 't' + id, 'tab', el => {
      const b = make('button', {
        type: 'button',
        onclick: () => {
          homeTab = id;
          asking = '';
          drawHome();
        },
      });
      b.setAttribute('role', 'tab');
      el.className = 'tab';
      el.append(b);
      return (n, on) => {
        b.textContent = n ? `${name} \u00b7 ${n}` : name;
        b.setAttribute('aria-selected', on);
      };
    }),
  );
  lay($('tabs'), buttons);
  buttons.forEach((b, i) => b.set(tabs[i][2], tabs[i][0] === tab));
  for (const [id] of tabs) $('p-' + id).hidden = id !== tab;
  $('empty').textContent = EMPTY[tab];
  $('empty').hidden = $(tab).childElementCount > 0;
}
const here1 = () => here(),
  speedOf = n => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB/s` : `${Math.round(n / 1e3)} KB/s`),
  eta = s =>
    s < 90
      ? ', almost done'
      : s < 5400
        ? `, about ${Math.round(s / 60)} min left`
        : s < 2e5
          ? `, about ${Math.round(s / 3600)} hours left`
          : '';
