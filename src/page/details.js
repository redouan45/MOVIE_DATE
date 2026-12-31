/* ---------- movies and shows by their IMDb number: names, posters and episodes from Stremio's public list ---------- */
const TITLES = window.TITLE_SEARCH || 'https://v3-cinemeta.strem.io',
  POSTERS = window.POSTERS || 'https://images.metahub.space/poster/small',
  isTitle = x => /^tt\d{1,12}$/.test(x),
  many = x => (Array.isArray(x) ? x : []),
  poster = id => `${POSTERS}/${id}/img`;
async function getJson(url, seconds = 25) {
  const stop = new AbortController(),
    timer = setTimeout(() => stop.abort(), seconds * 1000);
  try {
    const r = await fetch(url, { signal: stop.signal, credentials: 'omit' });
    if (!r.ok) throw Object.assign(Error('It didn’t answer.'), { status: r.status });
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

/* lists the two of you share: the newest change to each thing counts, and removals are remembered */
function putShared(what, key, news) {
  const ids = new Set(news.map(x => x[key]));
  mem[what] = [...mem[what].filter(x => !ids.has(x[key])), ...news];
  const gone = mem[what].filter(x => x.gone).sort((a, b) => b.at - a.at);
  if (gone.length > 200) mem[what] = mem[what].filter(x => !x.gone || gone.indexOf(x) < 200);
  keep(what);
}
function gotShared(what, key, list, clean) {
  const news = [];
  for (const x of list.slice(0, 400)) {
    const y = x && typeof x === 'object' && clean(x);
    if (!y) continue;
    Object.assign(y, { by: str(x.by, 10), at: Math.min(num(x.at), Date.now() + 6e4), gone: !!x.gone });
    const mine = mem[what].find(z => z[key] === y[key]);
    if (!mine || mine.at < y.at) news.push(y);
  }
  if (news.length) putShared(what, key, news);
  return news;
}
const kind = x => (x.type === 'series' ? 'series' : 'movie');

/* titles you added, with or without anything to play yet */
const liveTitles = () => mem.titles.filter(x => !x.gone);
const added = id => liveTitles().find(x => x.id === id);
function titleAdd(t, quiet) {
  if (added(t.id)) return;
  const x = { id: t.id, type: t.type, name: t.name, year: t.year || '', by: me, at: Date.now(), gone: false };
  putShared('titles', 'id', [x]);
  send({ t: 'ttl', list: [x] });
  if (!quiet) {
    homeTab = t.type === 'series' ? 'series' : 'movies';
    toast(
      !conn?.open
        ? `${them.name} will see it next time`
        : them.titles
          ? 'Added for both of you'
          : `Added. ${them.name} needs the newest Movie Date to see it`,
    );
  }
  drawHome();
}
function titleDrop(id) {
  const x = added(id);
  if (!x) return;
  const y = { ...x, by: me, at: Math.max(Date.now(), x.at + 1), gone: true };
  putShared('titles', 'id', [y]);
  send({ t: 'ttl', list: [y] });
}
function titlesGot(list) {
  const was = new Set(liveTitles().map(x => x.id)),
    news = gotShared('titles', 'id', list, x =>
      isTitle(x.id) ? { id: x.id, type: kind(x), name: str(x.name, 150) || 'Movie', year: str(x.year, 12) } : null,
    ),
    fresh = news.filter(x => !x.gone && !was.has(x.id)).pop();
  if (fresh) {
    homeTab = fresh.type === 'series' ? 'series' : 'movies';
    toast(`${them.name} added ${fresh.name}`);
  }
  if (news.length) drawHome();
}

/* which title a link is. A show goes by its link, a movie by the one video, because a link can hold several movies.
   In mem.ids: {h, id, type, name, year, uri, eps}; eps says which video of the link is which episode: {"1:4": 3}.
   at: 1 means this device worked it out from the name. Those aren't shared, and anything one of you chose goes first. */
const tieOf = h => mem.ids.find(x => x.h === h && !x.gone);
function tie(h, t, more = {}) {
  const old = tieOf(h) || {};
  if (old.id === t.id && old.at > 1 && !more.eps) return;
  const x = { h, id: t.id, type: t.type, name: t.name, year: t.year || '', uri: '', eps: {}, by: me, at: Date.now() };
  Object.assign(x, old.id === t.id ? { uri: old.uri, eps: old.eps } : {}, more, { gone: false });
  if (old.id === x.id && old.at > 1 && JSON.stringify(old.eps) === JSON.stringify(x.eps)) return;
  putShared('ids', 'h', [x]);
  if (x.at > 1) send({ t: 'ids', list: [x] });
  if (mem.ids.length > 500) mem.ids = [...mem.ids].sort((a, b) => b.at - a.at).slice(0, 400);
}
function tiesGot(list) {
  const news = gotShared('ids', 'h', list, x => {
    if (!/^[a-f0-9]{40}(-\d{1,5})?$/.test(x.h) || !(x.id === '' || isTitle(x.id)) || !(num(x.at) > 1)) return null;
    const uri = str(x.uri, 2e3),
      eps = Object.entries(x.eps && typeof x.eps === 'object' ? x.eps : {})
        .filter(([k, i]) => /^\d{1,3}:\d{1,4}$/.test(k) && Number.isInteger(i) && i >= 0 && i < 1e5)
        .slice(0, 400);
    return {
      ...{ h: x.h, id: x.id, type: kind(x), name: str(x.name, 150), year: str(x.year, 12) },
      uri: /^magnet:\?/.test(uri) && uri.toLowerCase().includes(x.h.slice(0, 40)) ? uri : '',
      eps: Object.fromEntries(eps),
    };
  });
  if (news.length) drawHome();
}
const shortLink = uri =>
  uri.length < 1500 ? uri : `magnet:?xt=urn:btih:${hash(uri)}&dn=${encodeURIComponent(linkName(uri).slice(0, 150))}`;
// Called when something is opened, downloaded or saved: from then on its link belongs to that title.
function tieLink(p, f) {
  const old = tieOf(p.hash),
    t = p.tt || (old?.id && old.type === 'series' ? old : null);
  if (!t) return;
  const sure = p.tt ? {} : { at: old.at === 1 ? 1 : Date.now() }; // opening a link doesn't make a guess any surer
  if (t.type !== 'series') return f && tie(`${p.hash}-${f.i}`, t);
  const eps = {};
  for (const x of p.vids) if (x.e !== null) eps[`${x.s ?? 1}:${x.e}`] ??= x.i;
  const want = p.wants;
  if (want && f) eps[`${want.s}:${want.e}`] = f.i;
  tie(p.hash, t, { ...sure, uri: shortLink(p.uri), eps: { ...(old?.id === t.id ? old.eps : {}), ...eps } });
  if (p.tt) titleAdd(t, true);
}

/* details, kept on this device and looked up again once a day */
const details = new Map(),
  looking = new Map(),
  missedAt = new Map();
function detailsOf(id) {
  if (!details.has(id)) {
    let x = null;
    try {
      x = JSON.parse(store.get('moviedate:title:' + id));
    } catch {}
    details.set(id, x);
  }
  return details.get(id);
}
// When the browser has no room left, the ones saved before go first.
function saveDetails(id, text) {
  const k = 'moviedate:title:' + id;
  store.set(k, text);
  if (store.get(k) === text) return;
  try {
    for (const x of Object.keys(localStorage)) if (x.startsWith('moviedate:title:')) localStorage.removeItem(x);
  } catch {}
  store.set(k, text);
}
function getDetails(t) {
  const old = detailsOf(t.id);
  if (old && Date.now() - old.on < 864e5) return Promise.resolve(old);
  if (looking.has(t.id)) return looking.get(t.id);
  const job = getJson(`${TITLES}/meta/${t.type}/${t.id}.json`)
    .then(({ meta: m }) => {
      if (!m || !m.name) throw Error('Nothing is known about this one.');
      const x = {
        on: Date.now(),
        name: str(m.name, 150),
        year: str(m.releaseInfo || m.year, 12),
        rating: /^\d(\.\d)?$|^10(\.0)?$/.test(m.imdbRating) ? m.imdbRating : '',
        genres: many(m.genres || m.genre)
          .slice(0, 3)
          .map(g => str(g, 20)),
        runtime: str(m.runtime, 12),
        about: str(m.description, 700),
        eps: many(m.videos)
          .map(y => [
            num(y.season),
            num(y.episode ?? y.number),
            str(y.name || y.title, 120),
            Date.parse(y.released) || 0,
          ])
          .filter(y => y[1] > 0)
          .sort((a, b) => a[0] - b[0] || a[1] - b[1])
          .slice(0, 3000),
      };
      details.set(t.id, x);
      saveDetails(t.id, JSON.stringify(x));
      return x;
    })
    .finally(() => looking.delete(t.id));
  looking.set(t.id, job);
  return job;
}
// For the home screen: a few at a time, and not again for a while when it didn't work.
let drawT = 0;
const redraw = () => {
  clearTimeout(drawT);
  drawT = setTimeout(drawHome, 120);
};
function wantDetails(t) {
  const x = detailsOf(t.id);
  if (
    (!x || Date.now() - x.on > 864e5) &&
    !looking.has(t.id) &&
    looking.size < 4 &&
    !(Date.now() - missedAt.get(t.id) < 3e5)
  )
    getDetails(t).then(redraw, () => {
      missedAt.set(t.id, Date.now());
      redraw();
    });
  return x;
}
const aired = d => (d ? d.eps.filter(y => !(y[3] > Date.now())) : []);

/* finding out which title a pasted link is, only when the name and the year leave no doubt */
const plain = x =>
  String(x)
    .normalize('NFKD')
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .toLowerCase();
function nameAndYear(title, others) {
  const now = new Date().getFullYear() + 1,
    m = /^(.+?)[ (]+((?:19|20)\d\d)\)?$/.exec(title);
  if (m && +m[2] <= now) return [m[1], +m[2]];
  for (const x of others) {
    const y = [...String(x || '').matchAll(/[^\p{L}\p{N}]((?:19|20)\d\d)(?![\p{L}\p{N}])/gu)].map(y => +y[1]).pop();
    if (y && y <= now) return [title, y];
  }
  return [title, 0];
}
const findTitles = async (type, words) =>
  many((await getJson(`${TITLES}/catalog/${type}/top/search=${encodeURIComponent(words)}.json`)).metas)
    .filter(m => m && isTitle(m.id))
    .slice(0, 25)
    .map(m => ({ type, id: m.id, name: str(m.name, 150), year: str(m.releaseInfo, 12) }));
let matching = false,
  noMatch = 0;
const guesses = new Set();
async function match(groups) {
  // A link to a show you've already added needs no looking up.
  const titles = liveTitles().filter(t => t.type === 'series');
  let joined = false;
  for (const g of titles.length ? groups : []) {
    if (g.tt || g.type !== 'series' || g.keys.some(tieOf)) continue;
    const [name, year] = nameAndYear(g.title, []),
      hits = year ? [] : titles.filter(t => plain(t.name) === plain(name));
    if (hits.length !== 1) continue;
    for (const h of g.keys) tie(h, hits[0], { at: 1 });
    joined = true;
  }
  if (joined) return drawHome();
  if (matching || Date.now() < noMatch) return;
  const g = groups.find(g => !g.tt && g.keys.length && !g.keys.some(h => guesses.has(h) || tieOf(h)));
  if (!g) return;
  matching = true;
  for (const h of g.keys) guesses.add(h);
  const [name, year] = nameAndYear(
    g.title,
    g.es.flatMap(e => [e.file?.name, linkName(e.uri)]),
  );
  try {
    const same = (await findTitles(g.type, name)).filter(t => plain(t.name) === plain(name)),
      fits = same.filter(t => {
        const [from, to] = t.year.split(/[–-]/).map(Number);
        return (
          !year || !from || (g.type === 'series' ? year >= from - 1 && year <= (to || 9999) : Math.abs(from - year) < 2)
        );
      }),
      exact = fits.filter(t => parseInt(t.year) === year),
      hit = fits.find(t => added(t.id)) || (fits.length === 1 ? fits[0] : exact.length === 1 ? exact[0] : null);
    if (hit) for (const h of g.keys) tie(h, hit, { at: 1 });
  } catch {
    for (const h of g.keys) guesses.delete(h);
    noMatch = Date.now() + 12e4;
  }
  matching = false;
  redraw();
}

/* how far you are in each episode: {"tt123:1:4": {p: seconds, d: length, end, at}} */
function trackEpisode(d, end) {
  const t = tieOf(pack.hash);
  if (!t?.id || t.type !== 'series') return;
  const f = pack.vids.find(f => f.i === chosen),
    ep = Object.keys(t.eps).find(k => t.eps[k] === chosen) || (f && f.e !== null ? `${f.s ?? 1}:${f.e}` : '');
  if (!ep) return;
  const k = `${t.id}:${ep}`,
    was = mem.eps[k];
  delete mem.eps[k];
  mem.eps[k] = { p: Math.round(v.currentTime), d: Math.round(d), end: end || !!was?.end, at: Date.now() };
  const all = Object.keys(mem.eps);
  if (all.length > 3000) delete mem.eps[all[0]];
  keep('eps');
}
