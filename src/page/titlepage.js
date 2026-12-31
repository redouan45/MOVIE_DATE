/* ---------- the page of one movie or show ---------- */
let page = null; // the step that's showing one: {page, t: {id, type, name, year}, k: one of its videos, season, open}
function openTitle(t, k) {
  step({ page: true, t, k });
}
const groupOf = s => {
  const { movies, series } = gather();
  return [...movies, ...series].find(g => (s.t.id ? g.tt === s.t.id : g.es.some(e => e.k === s.k)));
};
const epOf = e => {
  const m = /^S(\d+) E(\d+)/.exec(e.ep) || /^()Episode (\d+)/.exec(e.ep);
  return m ? { s: m[1] === '' ? 1 : +m[1], e: +m[2] } : null;
};
const seenEp = (id, s, e) => (id && mem.eps[`${id}:${s}:${e}`]) || null;
// What you already have for an episode: on your lists, or in a link you used before.
function haveEp(g, s, e) {
  const own = g.es.filter(x => {
    const p = epOf(x);
    return p && p.s === s && p.e === e;
  });
  const best = own.find(x => hasFile(x)) || own.find(x => x.rec) || own[0];
  if (best || !g.tt) return best;
  for (const x of [...mem.ids].filter(x => x.id === g.tt && !x.gone && x.uri).sort((a, b) => b.at - a.at)) {
    const i = x.eps[`${s}:${e}`];
    if (i !== undefined)
      return {
        k: `${x.h}-${i}`,
        hash: x.h,
        i,
        uri: x.uri,
        title: g.title,
        ep: `S${s} E${e}`,
        at: 0,
        tv: true,
        linked: true,
      };
  }
}
// The one to watch now: the episode you stopped in, or the one after the last you finished.
function nextEp(g) {
  const list = aired(g.tt && detailsOf(g.tt)).filter(y => y[0] > 0);
  if (!list.length) return null;
  let at = -1,
    last = 0;
  list.forEach((y, i) => {
    const x = seenEp(g.tt, y[0], y[1]);
    if (x && x.at > last) ((last = x.at), (at = i));
  });
  const cur = at >= 0 && seenEp(g.tt, list[at][0], list[at][1]);
  const y = cur && !cur.end ? list[at] : list.slice(at + 1).find(y => !seenEp(g.tt, y[0], y[1])?.end);
  return y ? { s: y[0], e: y[1], name: y[2], on: y[3], last } : null;
}
// Something came out after you added the show or last watched it.
function isNew(g) {
  const n = g.type === 'series' && nextEp(g),
    from = Math.max(n ? n.last : 0, g.added ? g.added.at : 0);
  return !!n && !!from && n.on > from && Date.now() - n.on < 30 * 864e5;
}
const unfinished = (id, y) => {
  const x = seenEp(id, y.s, y.e);
  return x && !x.end && x.p > 30 ? x : null;
};
// What the big button does: {text, go, says}
function mainOf(g) {
  if (g.type !== 'series') {
    const e = g.es.find(e => e.rec) || g.es.find(hasFile) || g.es[0];
    if (!e) return null;
    return { text: e.rec ? 'Continue' : e.k === e.hash ? 'Choose' : 'Watch', go: () => start(e), says: standing(e), e };
  }
  const last = newest(g.es),
    next = nextEp(g);
  if (last && !(next && next.last > last.rec.at + 6e4)) {
    const left = last.rec.end ? '' : `, ${fmt(last.rec.dur - last.rec.pos)} left`;
    return { text: last.rec.end ? 'Next episode' : 'Continue', go: () => start(last), says: last.ep + left, e: last };
  }
  if (next) {
    const name = `S${next.s} E${next.e}`,
      e = haveEp(g, next.s, next.e),
      x = unfinished(g.tt, next);
    return {
      text: `${x ? 'Continue' : 'Watch'} ${name}`,
      go: () => (e ? start(e) : sources(g.t, next)),
      says: x ? `${name}, ${fmt(x.d - x.p)} left` : `Next: ${name}${next.name ? `: ${next.name}` : ''}`,
      part: x ? x.p / x.d : 0,
      e,
    };
  }
  const e =
    g.es.find(e => e.k !== e.hash && hasFile(e) && !loadingHere(e) && !(e.file && mark(e.file) === 'end')) ||
    g.es.find(hasFile) ||
    g.es.find(e => e.k !== e.hash) ||
    g.es[0];
  if (!e) return null;
  return { text: e.k === e.hash ? 'Choose' : 'Watch', go: () => start(e), says: standing(e), e };
}
function sayShow(g) {
  const eps = g.es.filter(e => e.k !== e.hash),
    loading = eps.filter(loadingHere),
    here = eps.filter(e => hasFile(e) && !loadingHere(e)).length;
  if (loading.length) return `${loading[0].ep.replace(/:.*/, '')}: ${loadText(loading[0]).replace(/^D/, 'd')}`;
  const m = mainOf(g);
  return [m?.says, here ? `${here} ${here > 1 ? 'episodes' : 'episode'} on this device` : '']
    .filter(Boolean)
    .filter((x, i, a) => a.indexOf(x) === i)
    .join('. ');
}
const say2 = g =>
  g.type === 'series' ? sayShow(g) : g.es.length ? mainOf(g).says : 'On your list, nothing chosen yet';

let drawn = '',
  pressed = false;
addEventListener('pointerdown', () => (pressed = true), true);
for (const x of ['pointerup', 'pointercancel'])
  addEventListener(
    x,
    () =>
      setTimeout(() => {
        pressed = false;
      }, 50),
    true,
  );
// Draws again only when something changed, and never while a finger is on the screen.
function drawTitle(force) {
  if (!page || view !== 'info') return;
  if (pressed && !force) return void setTimeout(drawTitle, 80);
  const s = page,
    g =
      groupOf(s) ||
      (s.t.id
        ? { key: s.t.id, tt: s.t.id, type: s.t.type, title: s.t.name, es: [], links: [], keys: [], t: s.t }
        : null);
  if (!g) return setView('home');
  if (g.tt && !s.t.id) s.t = g.t;
  const d = g.tt ? wantDetails(g.t) : null,
    m = mainOf(g);
  const now = JSON.stringify([
    ...[g.tt, g.title, !!g.added, asking, s.season, s.open, d?.on, looking.has(g.tt), m?.text, say2(g), them.name],
    ...g.es.map(e => [e.k, standing(e), theirs.get(e.k), hasFile(e), isShared(e)]),
    g.tt && Object.entries(mem.eps).filter(([k]) => k.startsWith(g.tt + ':')),
    g.tt && mem.ids.filter(x => x.id === g.tt).map(x => x.at),
  ]);
  if (now === drawn && !force) return;
  drawn = now;
  const focus = document.activeElement?.dataset?.f;
  if (asking && !asking.startsWith('v') && asking !== 'page') asking = '';
  $('ititle').textContent = d?.name || g.title;
  $('ititle').dir = 'auto';
  $('iart').hidden = !g.tt;
  $('infow').classList.toggle('art', !!g.tt);
  if (g.tt && $('iart').dataset.id !== g.tt) {
    $('iart').style.opacity = 1;
    $('iart').src = poster(g.tt);
    $('iart').dataset.id = g.tt;
  }
  const facts = d ? [d.year, d.rating && `★ ${d.rating}`, d.genres.join(', '), d.runtime] : [g.t?.year];
  $('ifacts').textContent = facts.filter(Boolean).join(' · ');
  $('ifacts').hidden = !$('ifacts').textContent;
  $('iabout').textContent = d?.about || '';
  $('iabout').hidden = !d?.about;
  const bare = g.type !== 'series' && !g.es.length;
  if (!bare) {
    $('iload').textContent = say2(g);
    $('iload').hidden = !$('iload').textContent;
  }
  const series = g.type === 'series',
    b = (f, textContent, onclick, className = '') => {
      const x = make('button', { textContent, onclick, className });
      x.dataset.f = f;
      return x;
    };
  const listed = g.added || g.es.length;
  $('ibtns').replaceChildren(
    ...(m ? [b('main', m.text, m.go, 'main')] : []),
    ...(!series && m && g.tt ? [b('other', 'Other versions', () => sources(g.t))] : []),
    ...(g.tt && !g.added && series ? [b('add', 'Add to Series', () => titleAdd(g.t))] : []),
    ...(g.tt && !g.added && bare ? [b('add', 'Add to Movies', () => titleAdd(g.t))] : []),
    ...(listed
      ? [
          b(
            'remove',
            'Remove',
            () => {
              asking = asking === 'page' ? '' : 'page';
              drawTitle(true);
            },
            'quiet',
          ),
        ]
      : []),
    ...(g.es.length
      ? [b('wrong', g.tt ? `Wrong ${series ? 'show' : 'movie'}?` : 'Find its poster', () => rightOne(g), 'quiet')]
      : []),
  );
  $('iask').replaceChildren(...(asking === 'page' && listed ? [question(g.es, g.added)] : []));
  if (series) drawEpisodes(g, d, s);
  else if (!bare) {
    // One thing without a download says everything above already.
    const rows = g.es.filter(
      e => g.es.length > 1 || (e.plan && (!hasFile(e) || loadingHere(e) || theirs.get(e.k) < 100)),
    );
    $('ichips').replaceChildren();
    $('ieps').replaceChildren(
      make('div', { className: 'items' }, ...rows.map(e => videoRow($('ieps'), e, g.es.length < 2).el)),
    );
  } else drawBare(g, s);
  if (focus) document.querySelector(`#infov [data-f="${focus}"]`)?.focus({ preventScroll: true });
}
// A movie you have nothing for yet: its versions right there.
async function drawBare(g, s) {
  const show = () => page === s && view === 'info' && drawVersions(g.t, null, s.found.x, (s.filter ||= {}));
  if (s.found) return show();
  if (s.busy) return;
  s.busy = true;
  $('iload').textContent = 'Searching…';
  $('iload').hidden = false;
  try {
    s.found = { x: await versionsOf(g.t) };
    if (page === s && !groupOf(s)?.es.length) show();
  } catch (e) {
    if (page === s && view === 'info') {
      $('iload').textContent = (e && e.plain) || 'That didn’t work. Check your internet connection.';
      $('ieps').replaceChildren(
        make('div', {}, make('button', { textContent: 'Try again', onclick: () => drawTitle(true) })),
      );
    }
  }
  s.busy = false;
}
function drawEpisodes(g, d, s) {
  const rowsOf = new Map(), // "season:episode"
    odd = [];
  for (const y of aired(d)) rowsOf.set(`${y[0]}:${y[1]}`, { s: y[0], e: y[1], name: y[2] });
  for (const e of g.es) {
    const p = epOf(e);
    if (!p) {
      if (e.k !== e.hash) odd.push(e);
      continue;
    }
    const k = `${p.s}:${p.e}`;
    if (!rowsOf.has(k)) rowsOf.set(k, { ...p, name: e.ep.replace(/^[^:]*:? ?/, '') });
  }
  const all = [...rowsOf.values()].sort((a, b) => (a.s || 1e6) - (b.s || 1e6) || a.e - b.e),
    seasons = [...new Set(all.map(y => y.s))],
    m = mainOf(g),
    now = (m?.e && epOf(m.e)) || nextEp(g);
  if (!seasons.includes(s.season)) s.season = now && seasons.includes(now.s) ? now.s : seasons[0];
  if (seasons.length > 1)
    chips(
      seasons.map(n => [n, n ? `Season ${n}` : 'Specials']),
      s.season,
      n => {
        s.season = n;
        s.open = '';
        drawTitle(true);
      },
    );
  else $('ichips').replaceChildren();
  const line = y => {
    const e = haveEp(g, y.s, y.e),
      k = `${y.s}:${y.e}`,
      x = seenEp(g.tt, y.s, y.e),
      state =
        e && loadingHere(e)
          ? loadText(e)
          : x && !x.end && x.p > 30
            ? `${fmt(x.d - x.p)} left`
            : e?.rec && !e.rec.end
              ? `${fmt(e.rec.dur - e.rec.pos)} left`
              : x?.end || (e?.file && mark(e.file) === 'end')
                ? 'Watched'
                : e && hasFile(e)
                  ? 'On this device'
                  : e?.plan
                    ? gb(e.plan.size)
                    : '';
    const go = make(
      'button',
      { onclick: () => (e ? start(e) : g.tt ? sources(g.t, y) : null) },
      make('b', { textContent: y.e }),
      make('span', { dir: 'auto', textContent: y.name || `Episode ${y.e}` }),
      make('small', { textContent: state }),
    );
    go.dataset.f = k;
    if (state === 'Watched') go.classList.add('seen');
    const row = make('div', { className: 'ep' }, go),
      wide = s.open === k;
    if (e) {
      const more = make('button', {
        className: 'get',
        innerHTML: MORE,
        title: 'More',
        ariaLabel: `More for episode ${y.e}`,
        onclick: () => {
          s.open = wide ? '' : k;
          drawTitle(true);
        },
      });
      more.setAttribute('aria-expanded', wide);
      more.dataset.f = 'more' + k;
      row.append(more);
    }
    if (!e || !wide) return [row];
    const box = make('div', { className: 'items sub' }, ...(e.linked ? [] : [videoRow(row, e, true).el]));
    const act = make('div', { className: 'more' });
    if (g.tt) act.append(make('button', { textContent: 'Other versions', onclick: () => sources(g.t, y) }));
    act.append(
      make('button', {
        className: 'quiet',
        textContent: 'All episodes in this link',
        onclick: () => step({ uri: e.uri }),
      }),
    );
    box.append(act);
    return [row, box];
  };
  const links = g.links.filter(l => l.watch || !g.tt);
  $('ieps').replaceChildren(
    ...all.filter(y => y.s === s.season).flatMap(line),
    ...(odd.length ? [make('div', { className: 'items' }, ...odd.map(e => videoRow($('ieps'), e).el))] : []),
    ...(links.length
      ? [
          make(
            'div',
            { className: 'more' },
            ...links.map((l, i) =>
              make('button', {
                className: 'quiet',
                textContent: links.length > 1 ? `Everything in link ${i + 1}` : 'All episodes in this link',
                onclick: () => step({ uri: l.uri }),
              }),
            ),
          ),
        ]
      : []),
  );
  if (!all.length && g.tt && !d)
    $('iload').textContent = looking.has(g.tt) ? 'Getting the episodes…' : 'The episodes can’t be loaded right now.';
  $('iload').hidden = !$('iload').textContent;
}
const MORE = '<svg viewBox="0 0 24 24"><path d="M5 12h.1M12 12h.1M19 12h.1"/></svg>';
// You say which one it is, for both of you.
function rightOne(g) {
  search(
    nameAndYear(g.title, [])[0],
    t => {
      for (const h of g.keys) {
        const old = tieOf(h);
        tie(
          h,
          t || { id: '', type: g.type, name: '' },
          t && g.type === 'series' ? { uri: old?.uri || '', eps: old?.eps || {} } : {},
        );
      }
      steps = [];
      setView('home');
      if (t) openTitle(t, g.es[0].k);
    },
    g.type,
  );
}
