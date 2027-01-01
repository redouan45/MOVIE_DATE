/* ---------- searching by title, and the versions the addons know ---------- */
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
// Empties the screen for whatever comes next.
function blank(title, says) {
  $('ititle').textContent = title;
  $('iload').textContent = says;
  $('iload').hidden = !says;
  $('iart').hidden = $('ifacts').hidden = $('iabout').hidden = true;
  $('infow').classList.remove('art');
  for (const id of ['ibtns', 'iask', 'ichips', 'ieps']) $(id).replaceChildren();
}
async function showStep() {
  const s = steps[steps.length - 1];
  if (s.uri) return look(s.uri, s);
  const n = ++looks;
  sheet = null;
  page = null;
  if (view !== 'info') setView('info');
  $('infov').scrollTop = 0;
  if (s.page) {
    page = s;
    blank(s.t.name || '', '');
    drawTitle(true);
    $('infov').scrollTop = s.top || 0;
    return;
  }
  blank(s.title, s.data ? '' : 'Searching…');
  try {
    s.data = s.data || (await s.load());
    if (n !== looks || view !== 'info') return;
    s.draw(s.data);
    $('infov').scrollTop = s.top || 0;
  } catch (e) {
    if (n !== looks || view !== 'info') return;
    $('iload').textContent = (e && e.plain) || 'That didn’t work. Check your internet connection.';
    $('iload').hidden = false;
    $('ibtns').replaceChildren(make('button', { textContent: 'Try again', onclick: showStep }));
  }
}

/* titles. pick: instead of opening one, for saying which movie a link is */
function search(words, pick, only) {
  const load = async () => {
    const kinds = only ? [only] : ['movie', 'series'],
      got = await Promise.allSettled(kinds.map(type => findTitles(type, words)));
    if (got.every(g => g.status !== 'fulfilled')) throw 0;
    const [a, b = []] = got.map(g => g.value || []);
    return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]])
      .flat()
      .filter(Boolean);
  };
  const draw = found => {
    $('iload').textContent = found.length ? '' : 'Nothing found. Check the spelling, or try fewer words.';
    $('iload').hidden = !!found.length;
    if (pick) {
      const again = make('input', { type: 'text', value: words, ariaLabel: 'Title' }),
        form = make(
          'form',
          { className: 'again' },
          again,
          make('button', { className: 'main', textContent: 'Search' }),
        );
      form.onsubmit = e => {
        e.preventDefault();
        if (!again.value.trim()) return;
        steps.pop();
        search(again.value.trim(), pick, only);
      };
      $('ibtns').replaceChildren(
        form,
        make('button', { className: 'quiet', textContent: 'None of these', onclick: () => pick(null) }),
      );
    }
    $('ieps').replaceChildren(
      ...found.map(t => {
        const art = make('img', { className: 'art', alt: '', loading: 'lazy', src: poster(t.id) });
        art.onerror = () => (art.style.opacity = 0);
        const row = make(
          'div',
          { className: 'ep' },
          make(
            'button',
            { onclick: () => (pick ? pick(t) : openTitle(t)) },
            art,
            make('span', { dir: 'auto', textContent: t.name }),
            make('small', { textContent: `${t.type === 'movie' ? 'Movie' : 'Series'}\n${t.year}` }),
          ),
        );
        if (!pick) {
          const plus = make('button', { className: 'get' }),
            tick = () => {
              const on = !!added(t.id);
              plus.innerHTML = on ? TICK : PLUS;
              plus.title = plus.ariaLabel = on ? 'On your list' : `Add to ${t.type === 'series' ? 'Series' : 'Movies'}`;
              plus.setAttribute('aria-pressed', on);
            };
          plus.onclick = () => {
            titleAdd(t);
            tick();
          };
          tick();
          row.append(plus);
        }
        return row;
      }),
    );
  };
  step({ title: pick ? 'Which one is it?' : `“${words}”`, load, draw });
}
const PLUS = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
function chips(of, now, pick) {
  $('ichips').replaceChildren(
    ...of.map(([k, text]) => {
      const b = make('button', { className: 'chip', textContent: text, onclick: () => pick(k) });
      b.setAttribute('aria-pressed', k === now);
      return b;
    }),
  );
}

/* the versions the addons know, the most shared first */
const SIZES = { KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 };
function version(x) {
  const words = `${str(x.name, 200)}\n${str(x.title || x.description, 600)}`,
    first = str(x.title || x.description || x.name, 600).split('\n')[0],
    file = str(x.behaviorHints && x.behaviorHints.filename, 200),
    q = /\b(2160|1440|1080|720|576|480|360)[pi]\b/i.exec(words),
    size = /(\d+(?:[.,]\d+)?)\s*([KMGT]B)\b/i.exec(words),
    seeds = /(?:👤|👥|🌱|seeders?:?)\s*(\d+)/iu.exec(words);
  const trackers = many(x.sources)
    .filter(t => /^tracker:(udp|https?):\/\//.test(t))
    .slice(0, 8)
    .map(t => '&tr=' + encodeURIComponent(t.slice(8)));
  const quality = q ? +q[1] : /\b(4k|uhd)\b/i.test(words) ? 2160 : 0;
  return {
    heavy: tooHeavy(`${words} ${file}`, quality || 1),
    hash: x.infoHash.toLowerCase(),
    uri: `magnet:?xt=urn:btih:${x.infoHash.toLowerCase()}&dn=${encodeURIComponent((file || first).slice(0, 150))}${trackers.join('')}`,
    i: Number.isInteger(x.fileIdx) ? x.fileIdx : null,
    name: first || file || 'No name',
    quality,
    size:
      num(x.behaviorHints && x.behaviorHints.videoSize) ||
      (size ? parseFloat(size[1].replace(',', '.')) * SIZES[size[2].toUpperCase()] : 0),
    seeds: seeds ? +seeds[1] : null,
  };
}
const QUALITY = [
  ['all', 'All', () => true],
  [2160, '4K', q => q > 1080],
  [1080, '1080p', q => q === 1080],
  [720, '720p', q => q === 720],
  [480, 'Smaller', q => q > 0 && q < 720],
  [0, 'Other', q => !q],
];
// On a TV: what its video chip can't play goes last. Names don't always tell, and then it isn't marked.
const chipsOf = chip ? JSON.parse(phone.chips()) : {},
  strong = Math.max(0, ...Object.values(chipsOf).filter(n => n > 1));
function tooHeavy(words, lines) {
  if (!strong) return false;
  const kind = /\b(x265|h\.?265|hevc)\b/i.test(words)
      ? 'hevc'
      : /\bav1\b/i.test(words)
        ? 'av1'
        : /\bvp9\b/i.test(words)
          ? 'vp9'
          : /\b(x264|h\.?264|avc)\b/i.test(words)
            ? 'h264'
            : '',
    ten = /\b(10.?bits?|hi10p?|hdr(10)?\+?|dolby.?vision)\b/i.test(words);
  return lines > (kind ? chipsOf[kind] : strong) || (ten && (kind === 'h264' || (kind === 'hevc' && !chipsOf.ten)));
}
const rank = x => (x.seeds === null ? 0.5 : x.seeds); // unknown comes after everything shared, and before what nobody shares
const asked2 = new Map(); // answers, kept for ten minutes
async function versionsOf(t, want) {
  await checkAddons();
  const from = usable();
  if (!addons().length) return null;
  if (!from.length) throw { plain: 'Your addons don’t answer right now.' };
  const id = want ? `${t.id}:${want.s}:${want.e}` : t.id,
    key = id + from.map(a => a.url);
  const had = asked2.get(key);
  if (had && Date.now() - had.on < 6e5) return had;
  const got = await Promise.allSettled(from.map(a => getJson(`${a.url}/stream/${t.type}/${id}.json${a.query || ''}`))),
    bad = from.filter((_, i) => got[i].status !== 'fulfilled').map(a => a.name);
  if (bad.length === from.length)
    throw { plain: `${bad.join(' and ')} didn’t answer. It may be down or blocking this app.` };
  const all = got.flatMap(g => many(g.value && g.value.streams)).filter(x => x && typeof x === 'object'),
    seen = new Set();
  const items = all
    .filter(x => /^[a-f0-9]{40}$/i.test(x.infoHash))
    .map(version)
    .filter(x => !seen.has(x.hash + x.i) && seen.add(x.hash + x.i))
    .sort((a, b) => a.heavy - b.heavy || rank(b) - rank(a));
  const x = { on: Date.now(), items, bad, links: all.filter(x => !x.infoHash && x.url).length };
  if (!bad.length) asked2.set(key, x);
  return x;
}
// state.shown is the kind you filtered on.
function drawVersions(t, want, data, state) {
  if (!data) return needAddon();
  const { items, bad, links } = data,
    groups = QUALITY.filter(g => items.some(x => g[2](x.quality)));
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
  if (!groups.some(g => g[0] === state.shown)) state.shown = 'all';
  if (groups.length > 2)
    chips(groups, state.shown, k => {
      state.shown = k;
      drawVersions(t, want, data, state);
    });
  const test = QUALITY.find(g => g[0] === state.shown)[2],
    last = want && +store.get('moviedate:quality:' + t.id);
  $('ieps').replaceChildren(
    ...items
      .filter(x => test(x.quality))
      .slice(0, tv ? 30 : 80) // drawing them all takes a TV too long
      .map(x => {
        const facts = [
          x.size ? gb(x.size) : '',
          x.seeds === null ? '' : x.seeds ? `${x.seeds} sharing` : 'Nobody sharing',
        ];
        if (x.heavy) facts.push('Too heavy for this TV');
        if (last && x.quality === last) facts.push('Like last time');
        const go = () => {
          if (want && x.quality) store.set('moviedate:quality:' + t.id, x.quality);
          step({ uri: x.uri, i: x.i, want, tt: t });
        };
        return make(
          'div',
          { className: 'ep' },
          make(
            'button',
            { onclick: go },
            make('span', { dir: 'auto', textContent: x.name }),
            make('small', { textContent: facts.filter(Boolean).join('\n') }),
          ),
        );
      }),
  );
}
function sources(t, want) {
  const state = {};
  step({
    title: want ? `${t.name}, S${want.s} E${want.e}` : t.name,
    load: async () => ({ x: await versionsOf(t, want) }),
    draw: ({ x }) => drawVersions(t, want, x, state),
  });
}
function needAddon() {
  $('iload').textContent =
    'Where should Movie Date look? Paste the address of a Stremio addon that finds torrents. One of you does this once.';
  $('iload').hidden = false;
  $('ieps').replaceChildren(
    addonBox(() => {
      const s = steps[steps.length - 1];
      if (s) s.data = null;
      showStep();
    }),
  );
}
