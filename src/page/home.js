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
  asking = '', // the row whose x was pressed
  unfolded = ''; // the show whose episodes are open

// Everything you two have, from all the lists, with each movie and episode once.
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
    else links.push({ ...x, hash: x.k, tv: watchIsSeries(x) });
  const tv = new Set([...all.values(), ...links].filter(x => x.tv).map(x => x.hash)),
    movies = [],
    series = new Map();
  for (const e of [...all.values(), ...links]) {
    if (!tv.has(e.hash)) {
      const own = (e.ep || '').replace(/^Episode \d+(–\d+)?(: )?/, ''); // a film out of a pack goes by its own name
      movies.push({ ...e, title: own || e.title, ep: '' });
      continue;
    }
    const flat = x => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''),
      id = flat(e.title.replace(/[ (]*\b(19|20)\d\d\)?$/, '')) || flat(e.title) || e.hash,
      s = series.get(id) || { k: id, title: e.title, at: 0, eps: [], links: new Map() };
    series.set(id, s);
    if (e.at >= s.at) Object.assign(s, { at: e.at, title: e.title });
    s.links.set(e.hash, s.links.get(e.hash) || { uri: e.uri });
    if (e.k === e.hash) s.links.get(e.hash).watch = e;
    else s.eps.push(e);
  }
  const place = e => (/^S(\d+)/.exec(e.ep)?.[1] || 0) * 1000 + +(/(?:E|Episode )(\d+)/.exec(e.ep)?.[1] || 0);
  for (const s of series.values()) s.eps.sort((a, b) => place(a) - place(b));
  const latest = (a, b) => b.at - a.at;
  return { movies: movies.sort(latest), series: [...series.values()].sort(latest) };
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
const start = e => (e.k === e.hash ? look(e.uri) : open(e.uri, e.i));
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
const hasFile = e => !!e.file || local.has(e.k),
  isShared = e => !!(e.plan || e.watch);
function remove(list, fileToo) {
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
// The x never acts by itself: it opens this under the row, which says what will happen.
function question(list) {
  const files = list.filter(hasFile).length,
    shared = list.some(isShared),
    listed = list.some(e => isShared(e) || (e.rec && !e.file)),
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
              onclick: () => remove(list, false),
            }),
          ]
        : []),
      ...(files
        ? [
            make('button', {
              textContent: `${listed ? 'Remove and delete' : 'Delete'} the file${files > 1 ? 's' : ''}`,
              onclick: () => remove(list, true),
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

// A movie, or one episode inside a show.
function videoRow(box, e) {
  const name = e.ep || e.title,
    id = 'v' + e.k,
    missing = !!e.plan && !hasFile(e),
    bars = !!e.plan && (loadingHere(e) || (hasFile(e) && theirs.get(e.k) < 100)),
    main = e.rec && !e.rec.end ? 'Continue' : e.k === e.hash ? 'Choose' : 'Watch';
  const r = row(box, id, [name, missing, bars, main, asking === id, isShared(e), hasFile(e)].join(), el => {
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
        ...(missing ? [make('button', { textContent: 'Download', onclick: () => dl(now.plan, true) })] : []),
        make('button', { className: 'main', textContent: main, onclick: () => start(now) }),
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
function showRow(s) {
  const id = 's' + s.k,
    links = [...s.links.values()],
    saved = links.filter(l => l.watch).map(l => l.watch),
    last = newest(s.eps),
    next =
      last ||
      s.eps.find(e => hasFile(e) && !loadingHere(e) && !(e.file && mark(e.file) === 'end')) ||
      s.eps.find(hasFile) ||
      s.eps[0] ||
      saved[0],
    main = last ? (last.rec.end ? 'Next episode' : 'Continue') : next.k === next.hash ? 'Choose' : 'Watch',
    wide = unfolded === s.k && s.eps.length > 0;
  const shape = [
    s.title,
    main,
    wide,
    asking === id,
    s.eps.map(e => e.k + hasFile(e) + isShared(e)),
    links.map(l => l.uri),
  ];
  const r = row($('series'), id, shape.join(), el => {
    const h = make('h3'),
      p = make('p'),
      box = make('div', { className: 'items sub' });
    let go = next;
    line(h, s.title, '');
    const eps = make('button', {
      textContent: 'Episodes',
      onclick: () => {
        if (!s.eps.length && links.length === 1) return look(links[0].uri);
        unfolded = unfolded === s.k ? '' : s.k;
        drawHome();
      },
    });
    eps.setAttribute('aria-expanded', wide);
    el.append(
      h,
      p,
      make(
        'div',
        { className: 'act' },
        ...(s.eps.length ? [eps] : []),
        make('button', { className: 'main', textContent: main, onclick: () => start(go) }),
        ask(id, s.title),
      ),
      ...(asking === id ? [question([...s.eps, ...saved])] : []),
      ...(wide
        ? [
            box,
            make(
              'div',
              { className: 'more' },
              ...links.map((l, i) =>
                make('button', {
                  className: 'quiet',
                  textContent: links.length > 1 ? `Everything in link ${i + 1}` : 'All episodes in this link',
                  onclick: () => look(l.uri),
                }),
              ),
            ),
          ]
        : []),
    );
    return (x, now) => {
      go = now;
      const loading = x.eps.filter(loadingHere),
        here = x.eps.filter(e => hasFile(e) && !loadingHere(e)).length;
      p.textContent = last
        ? `${now.ep}${now.rec.end ? '' : `, ${fmt(now.rec.dur - now.rec.pos)} left`}`
        : loading.length
          ? `${loading[0].ep.replace(/:.*/, '')}: ${loadText(loading[0]).replace(/^D/, 'd')}`
          : here
            ? `${here} ${here > 1 ? 'episodes' : 'episode'} on this device`
            : standing(now);
      if (wide)
        lay(
          box,
          x.eps.map(e => videoRow(box, e)),
        );
    };
  });
  r.set(s, next);
  return r;
}
// One card on top: the movie that's open, or the last thing you didn't finish.
function topCard(all) {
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
  if (!e) return null;
  const x = e.rec;
  return row($('nowbox'), 'top', [e.k, x.end, e.title].join(), el => {
    const h = make('h3'),
      p = make('p'),
      g = make('progress', { max: 1, hidden: x.end });
    line(h, e.title, e.ep);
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
  movies: 'No movies yet. Paste a magnet link above to watch one now, or save it for tonight.',
  series: 'No series yet. Paste a magnet link above to add one.',
  hist: 'What you two watch together shows up here.',
};
function drawHome() {
  if (view !== 'home') return;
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
    all = [...movies, ...series.flatMap(s => s.eps)],
    top = topCard(all);
  lay($('nowbox'), top ? [top] : []);
  top?.set(newest(all));
  const hist = historyRows(),
    tab = homeTab || (movies.length || !series.length ? 'movies' : 'series');
  lay(
    $('movies'),
    movies.map(e => videoRow($('movies'), e)),
  );
  lay($('series'), series.map(showRow));
  lay($('hist'), hist);
  const tabs = [
    ['movies', 'Movies', movies.length],
    ['series', 'Series', series.length],
    ['hist', 'History', 0],
  ];
  const buttons = tabs.map(([id, name, n]) =>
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
