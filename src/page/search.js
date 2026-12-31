/* ---------- searching by title, on the phone for now. Titles come from Stremio's public list. Where to get them comes from
   addons you add yourself: any address that speaks Stremio's addon language. Addresses can hold a personal key, so they stay
   on this device and are never sent to the other person. ---------- */
const TITLES = window.TITLE_SEARCH || 'https://v3-cinemeta.strem.io',
  canSearch = !!phone;
async function getJson(url, seconds = 25) {
  const stop = new AbortController(),
    timer = setTimeout(() => stop.abort(), seconds * 1000);
  try {
    const r = await fetch(url, { signal: stop.signal, credentials: 'omit' });
    if (!r.ok) throw 0;
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

/* one screen after the other, and the phone's back button goes back through them */
let steps = [];
function step(s) {
  if (view !== 'info') steps = [];
  if (steps.length) steps[steps.length - 1].top = $('infov').scrollTop;
  steps.push(s);
  showStep();
}
function searchBack() {
  if (view !== 'info' || steps.length < 2) return false;
  steps.pop();
  showStep();
  return true;
}
async function showStep() {
  const s = steps[steps.length - 1];
  if (s.uri) return look(s.uri, s);
  const n = ++looks;
  sheet = null;
  $('ititle').textContent = s.title;
  $('iload').textContent = s.data ? '' : 'Searching…';
  $('iload').hidden = false;
  $('ibtns').replaceChildren();
  $('ieps').replaceChildren();
  if (view !== 'info') setView('info');
  $('infov').scrollTop = 0;
  try {
    s.data = s.data || (await s.load());
    if (n !== looks || view !== 'info') return;
    s.draw(s.data);
    $('infov').scrollTop = s.top || 0;
  } catch (e) {
    if (n !== looks || view !== 'info') return;
    $('iload').textContent = (e && e.plain) || 'That didn’t work. Check your internet connection.';
    $('ibtns').replaceChildren(make('button', { textContent: 'Try again', onclick: showStep }));
  }
}

/* titles, then episodes */
const list = x => (Array.isArray(x) ? x : []);
function search(words) {
  const load = async () => {
    const of = type =>
      getJson(`${TITLES}/catalog/${type}/top/search=${encodeURIComponent(words)}.json`).then(x =>
        list(x.metas)
          .filter(m => m && /^tt\d+$/.test(m.id))
          .slice(0, 20)
          .map(m => ({
            type,
            id: m.id,
            name: str(m.name, 150),
            year: str(m.releaseInfo, 12),
            art: str(m.poster, 300),
          })),
      );
    const [movies, shows] = await Promise.allSettled([of('movie'), of('series')]);
    if (movies.status !== 'fulfilled' && shows.status !== 'fulfilled') throw 0;
    const [a, b] = [movies.value || [], shows.value || []];
    return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]])
      .flat()
      .filter(Boolean);
  };
  const draw = found => {
    $('iload').textContent = found.length ? '' : 'Nothing found. Check the spelling, or try fewer words.';
    $('iload').hidden = !!found.length;
    $('ieps').replaceChildren(
      ...found.map(m => {
        const art = make('img', { className: 'art', alt: '', loading: 'lazy', onerror: () => (art.style.opacity = 0) });
        if (/^https:/.test(m.art)) art.src = m.art;
        const b = make(
          'button',
          { onclick: () => (m.type === 'movie' ? sources(m, m.id, m.name) : chapters(m)) },
          art,
          make('span', { dir: 'auto', textContent: m.name }),
          make('small', { textContent: `${m.type === 'movie' ? 'Movie' : 'Series'}\n${m.year}` }),
        );
        return make('div', { className: 'ep' }, b);
      }),
    );
  };
  step({ title: `“${words}”`, load, draw });
}
function chapters(m) {
  let season;
  const load = async () => {
    const x = await getJson(`${TITLES}/meta/series/${m.id}.json`);
    return list(x.meta && x.meta.videos)
      .map(y => ({
        s: num(y.season),
        e: num(y.episode ?? y.number),
        name: str(y.name || y.title, 150),
        on: Date.parse(y.released),
      }))
      .filter(y => y.e > 0 && !(y.on > Date.now()))
      .sort((a, b) => a.s - b.s || a.e - b.e);
  };
  const draw = all => {
    const seasons = [...new Set(all.map(y => y.s))].sort((a, b) => (a || 1e6) - (b || 1e6)); // specials last
    if (!seasons.includes(season)) season = seasons[0];
    $('iload').textContent = all.length ? 'Pick an episode.' : 'No episodes are listed for this one.';
    chips(
      seasons.map(s => [s, s ? `Season ${s}` : 'Specials']),
      season,
      s => {
        season = s;
        draw(all);
      },
    );
    $('ieps').replaceChildren(
      ...all
        .filter(y => y.s === season)
        .map(y =>
          make(
            'div',
            { className: 'ep' },
            make(
              'button',
              { onclick: () => sources(m, `${m.id}:${y.s}:${y.e}`, `${m.name}, S${y.s} E${y.e}`, y) },
              make('b', { textContent: y.e }),
              make('span', { dir: 'auto', textContent: y.name || `Episode ${y.e}` }),
            ),
          ),
        ),
    );
  };
  step({ title: m.name, load, draw });
}
function chips(of, now, pick) {
  $('ibtns').replaceChildren(
    ...of.map(([k, text]) => {
      const b = make('button', { className: 'chip', textContent: text, onclick: () => pick(k) });
      b.setAttribute('aria-pressed', k === now);
      return b;
    }),
  );
}

/* the versions the addons know, best for a phone first */
const addons = () => list(mem.addons).filter(a => a && /^https?:\/\//.test(a.url));
const SIZES = { KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 };
function version(x) {
  const words = `${str(x.name, 200)}\n${str(x.title || x.description, 600)}`,
    first = str(x.title || x.description || x.name, 600).split('\n')[0],
    file = str(x.behaviorHints && x.behaviorHints.filename, 200),
    q = /\b(2160|1440|1080|720|576|480|360)[pi]\b/i.exec(words),
    size = /(\d+(?:[.,]\d+)?)\s*([KMGT]B)\b/i.exec(words),
    seeds = /(?:👤|👥|🌱|seeders?:?)\s*(\d+)/iu.exec(words);
  const trackers = list(x.sources)
    .filter(t => /^tracker:(udp|https?):\/\//.test(t))
    .slice(0, 8)
    .map(t => '&tr=' + encodeURIComponent(t.slice(8)));
  return {
    uri: `magnet:?xt=urn:btih:${x.infoHash.toLowerCase()}&dn=${encodeURIComponent((file || first).slice(0, 150))}${trackers.join('')}`,
    i: Number.isInteger(x.fileIdx) ? x.fileIdx : null,
    name: first || file || 'No name',
    quality: q ? +q[1] : /\b(4k|uhd)\b/i.test(words) ? 2160 : 0,
    size:
      num(x.behaviorHints && x.behaviorHints.videoSize) ||
      (size ? parseFloat(size[1].replace(',', '.')) * SIZES[size[2].toUpperCase()] : 0),
    seeds: seeds ? +seeds[1] : null,
  };
}
const QUALITY = [
  [1080, '1080p', q => q === 1080],
  [720, '720p', q => q === 720],
  [480, 'Smaller', q => q > 0 && q < 720],
  [2160, '4K', q => q > 1080],
  [0, 'Other', q => !q],
];
function sources(m, id, title, episode) {
  let shown;
  const load = async () => {
    const from = addons();
    if (!from.length) return null;
    const got = await Promise.allSettled(
      from.map(a => getJson(`${a.url}/stream/${m.type}/${id}.json${a.query || ''}`)),
    );
    const bad = from.filter((_, i) => got[i].status !== 'fulfilled').map(a => a.name);
    if (bad.length === from.length)
      throw { plain: `${bad.join(' and ')} didn’t answer. It may be down or blocking this app.` };
    const all = got.flatMap(g => list(g.value && g.value.streams)).filter(x => x && typeof x === 'object'),
      seen = new Set();
    const items = all
      .filter(x => /^[a-f0-9]{40}$/i.test(x.infoHash))
      .map(version)
      .filter(x => !seen.has(x.uri.slice(20, 60) + x.i) && seen.add(x.uri.slice(20, 60) + x.i));
    return { items, bad, links: all.filter(x => !x.infoHash && x.url).length };
  };
  const draw = data => {
    if (!data) return needAddon();
    const { items, bad, links } = data,
      groups = QUALITY.filter(g => items.some(x => g[2](x.quality)));
    // Starts with the first kind that someone is sharing.
    if (shown === undefined)
      shown = (groups.find(g => items.some(x => g[2](x.quality) && x.seeds !== 0)) || groups[0] || [])[0];
    const notes = [];
    if (!items.length)
      notes.push(
        links
          ? 'This addon only gave direct links. Movie Date needs torrents, so that you can both watch.'
          : 'Your addons don’t have this one.',
      );
    if (bad.length) notes.push(`${bad.join(' and ')} didn’t answer.`);
    if (phoneData && items.length) notes.push('You’re on mobile data, so mind the size.');
    $('iload').textContent = notes.join(' ');
    $('iload').hidden = !notes.length;
    chips(groups, shown, k => {
      shown = k;
      draw(data);
    });
    const test = (QUALITY.find(g => g[0] === shown) || [])[2];
    const here = items.filter(x => test && test(x.quality)).sort((a, b) => (a.seeds === 0) - (b.seeds === 0));
    $('ieps').replaceChildren(
      ...here.slice(0, 60).map(x => {
        const facts = [
          x.size ? gb(x.size) : '',
          x.seeds === null ? '' : x.seeds ? `${x.seeds} sharing` : 'Nobody sharing',
        ];
        const b = make(
          'button',
          { onclick: () => step({ uri: x.uri, i: x.i, episode }) },
          make('span', { dir: 'auto', textContent: x.name }),
          make('small', { textContent: facts.filter(Boolean).join('\n') }),
        );
        return make('div', { className: 'ep' }, b);
      }),
    );
  };
  step({ title, load, draw });
}
function needAddon() {
  $('iload').textContent =
    'Where should Movie Date look? Paste the address of a Stremio addon that finds torrents. You only do this once.';
  $('ieps').replaceChildren(addonBox(showStep));
}

/* adding and removing addons, also in Settings */
function addonBox(done) {
  const input = make('input', {
    type: 'text',
    placeholder: 'https://…/manifest.json',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: false,
    ariaLabel: 'Addon address',
  });
  input.setAttribute('inputmode', 'url');
  const b = make('button', { className: 'main', textContent: 'Add' }),
    says = make('p', { textContent: '' }),
    form = make('div', { className: 'addon' }, make('div', {}, input, b), says);
  says.setAttribute('role', 'status');
  b.type = 'button'; // not a form, because Settings already is one
  input.onkeydown = e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    b.click();
  };
  b.onclick = async () => {
    if (b.disabled || !input.value.trim()) return;
    b.disabled = true;
    says.textContent = 'Checking…';
    try {
      const a = await addAddon(input.value);
      toast(`${a.name} added`);
      done();
    } catch (e) {
      says.textContent = (e && e.plain) || 'No addon answered there. Check the address.';
    }
    b.disabled = false;
  };
  return form;
}
async function addAddon(text) {
  let u;
  try {
    u = new URL(
      text
        .trim()
        .replace(/^stremio:\/\//i, 'https://')
        .replace(/^(?!https?:\/\/)/i, 'https://'),
    );
  } catch {
    throw { plain: 'That isn’t a web address.' };
  }
  const url = u.origin + u.pathname.replace(/\/(manifest\.json|configure)?\/*$/, ''),
    x = await getJson(`${url}/manifest.json${u.search}`);
  if (!x || !x.id || !list(x.resources).some(r => r === 'stream' || (r && r.name === 'stream')))
    throw { plain: 'That addon doesn’t find movies to play.' };
  const a = { url, query: u.search, name: str(x.name, 60) || u.host };
  if (addons().length >= 5 && !addons().some(o => o.url === url))
    throw { plain: 'Five addons is the most. Remove one first.' };
  mem.addons = [...addons().filter(o => o.url !== url), a];
  keep('addons');
  return a;
}
const addonRows = () => [
  make('h3', { textContent: 'Search' }),
  make('p', {
    textContent: 'Stremio addons that Movie Date asks when you search for a title. They stay on this device.',
  }),
  ...addons().map(a =>
    make(
      'div',
      { className: 'us' },
      make('span', { textContent: a.name }),
      make('small', { textContent: new URL(a.url).host }),
      make('button', {
        type: 'button',
        textContent: 'Remove',
        onclick: () => {
          mem.addons = addons().filter(o => o.url !== a.url);
          keep('addons');
          drawSettings();
        },
      }),
    ),
  ),
];
if (canSearch) {
  $('mform').firstElementChild.textContent = 'Find a movie or show';
  $('magnet').placeholder = 'Type a title, or paste a link';
  $('mform').querySelector('button').textContent = 'Go';
  $('magnet').setAttribute('enterkeyhint', 'search');
}
