/* ---------- where search looks: Stremio addons, one list for the two of you ---------- */
// {url, query, name, by, at, gone}. own: only on this device, for addresses with a personal key. fine: this device has checked it.
const FEW = 5;
const addons = () =>
  mem.addons.filter(a => !a.gone && /^https?:\/\//.test(a.url)).sort((a, b) => a.at - b.at || (a.url < b.url ? -1 : 1));
const usable = () =>
  addons()
    .filter(a => a.fine)
    .slice(0, FEW);
const outAddons = () =>
  mem.addons.filter(a => !a.own).map(({ url, query, name, by, at, gone }) => ({ url, query, name, by, at, gone }));
// Settings like "providers=yts|sort=size" are harmless. A long jumble, or something named after a debrid service, isn't.
const hasKey = (url, query) => {
  const x = new URL(url).pathname + query;
  return (
    /(debrid|premiumize|offcloud|torbox|put\.?io|highway|key|token|pass|auth|user)[^/&|=]*(=|%3D)/i.test(x) ||
    (x.match(/[\w-]{20,}/g) || []).some(y => y.length >= 40 || (/\d/.test(y) && /[a-z]/i.test(y)))
  );
};
// From the other side, only proper public web addresses: never something in your own home.
const isPublic = u =>
  !!window.ANY_ADDON ||
  (u.protocol === 'https:' &&
    !u.username &&
    /\.[a-z][a-z0-9-]*$/i.test(u.hostname) &&
    !/\.(local|localhost|internal|lan|home|arpa)$/i.test(u.hostname));
async function manifest(url, query) {
  const x = await getJson(`${url}/manifest.json${query || ''}`, 15);
  if (!x || !x.id || !many(x.resources).some(r => r === 'stream' || (r && r.name === 'stream')))
    throw { plain: 'That addon doesn’t find movies to play.' };
  return str(x.name, 60) || new URL(url).host;
}
async function readAddon(text) {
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
  const url = u.origin + u.pathname.replace(/\/(manifest\.json|configure)?\/*$/, '');
  if (addons().length >= FEW && !addons().some(o => o.url === url))
    throw { plain: 'Five addons is the most. Remove one first.' };
  return { url, query: u.search, name: await manifest(url, u.search) };
}
function putAddon(a) {
  const x = { ...a, by: dev, at: Math.max(Date.now(), (mem.addons.find(o => o.url === a.url)?.at || 0) + 1) };
  putShared('addons', 'url', [x]);
  if (!x.own) send({ t: 'adds', list: outAddons().filter(o => o.url === x.url) });
}
function addonsGot(list) {
  const news = gotShared('addons', 'url', list, x => {
    try {
      const u = new URL(str(x.url, 1500));
      if (!isPublic(u) || u.search || u.hash || mem.addons.some(o => o.own && !o.gone && o.url === x.url)) return null;
      const query = /^\?/.test(x.query) ? str(x.query, 1500) : '';
      return { url: u.origin + u.pathname.replace(/\/+$/, ''), query, name: str(x.name, 60) || u.host, fine: false };
    } catch {
      return null;
    }
  });
  const fresh = news.filter(x => !x.gone);
  if (fresh.length) toast(wasAdded(fresh[0], fresh.map(x => x.name).join(' and '), ' to search'));
  if (news.length) showAddons();
  checkAddons();
}
// Each device asks a new addon itself before using it.
let checking = null;
// Not while you're typing an address there.
const showAddons = () => $('set').open && !$('setl').querySelector('.addon input')?.value && drawSettings();
async function askAddons() {
  const tried = new Set();
  let done = 0;
  for (let a; (a = addons().find(a => !a.fine && !tried.has(a.url)));) {
    // one may arrive meanwhile
    tried.add(a.url);
    try {
      const name = await manifest(a.url, a.query),
        now = mem.addons.find(o => o.url === a.url && !o.gone);
      if (!now) continue;
      Object.assign(now, { name, fine: true });
      done++;
    } catch {}
  }
  if (!done) return;
  keep('addons');
  showAddons();
}
function checkAddons() {
  checking ||= askAddons();
  return checking.finally(() => (checking = null));
}
// Version 2.13 kept them for this device only.
function oldAddons() {
  let old = false;
  for (const a of mem.addons)
    if (!a.at) {
      Object.assign(a, { by: dev, at: 2, gone: false, fine: true, own: hasKey(a.url, a.query || '') });
      old = true;
    }
  if (old) keep('addons');
}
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
  const b = make('button', { type: 'button', className: 'main', textContent: 'Add' }), // not a form: Settings already is one
    says = make('p', { textContent: '' }),
    more = make('div', { hidden: true }),
    box = make('div', { className: 'addon' }, make('div', {}, input, b), says, more);
  says.setAttribute('role', 'status');
  input.onkeydown = e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    b.click();
  };
  const finish = (a, own) => {
    putAddon({ ...a, own, gone: false, fine: true });
    toast(own ? `${a.name} added on this device` : conn?.open ? `${a.name} added for both of you` : `${a.name} added`);
    done();
  };
  b.onclick = async () => {
    if (b.disabled || !input.value.trim()) return;
    b.disabled = true;
    more.hidden = true;
    says.textContent = 'Checking…';
    try {
      const a = await readAddon(input.value);
      if (hasKey(a.url, a.query)) {
        says.textContent = `This address seems to hold a personal key. If you share it, ${them.name} gets the key too.`;
        more.replaceChildren(
          make('button', { type: 'button', textContent: 'Only on this device', onclick: () => finish(a, true) }),
          make('button', { type: 'button', textContent: 'Share it anyway', onclick: () => finish(a, false) }),
        );
        more.hidden = false;
      } else finish(a, false);
    } catch (e) {
      says.textContent = (e && e.plain) || 'No addon answered there. Check the address.';
    }
    b.disabled = false;
  };
  return box;
}
const addonRows = () => [
  make('h3', { textContent: 'Search' }),
  make('p', {
    textContent: 'Stremio addons that Movie Date asks when you pick something to watch. You both use the same ones.',
  }),
  ...addons().flatMap(a => {
    const who = a.own
        ? 'Only on this device'
        : `${a.by === mem.us?.pdev ? them.name : 'You'} added it, for both of you`,
      host = new URL(a.url).host;
    const row = make(
      'div',
      { className: 'us' },
      make('span', { textContent: a.name }),
      make('small', { textContent: `${host}. ${who}${a.fine ? '' : '. Doesn’t answer right now'}` }),
      make('button', {
        type: 'button',
        textContent: 'Remove',
        onclick: () => {
          putAddon({ ...a, gone: true });
          drawSettings();
        },
      }),
    );
    if (!a.own) return [row];
    return [
      row,
      make(
        'div',
        { className: 'us' },
        make('span', { textContent: `Share ${a.name} with ${them.name}?` }),
        make('small', {
          textContent: `Its address seems to hold a personal key, and ${them.name} would get that too.`,
        }),
        make('button', {
          type: 'button',
          textContent: 'Share',
          onclick: () => {
            putAddon({ ...a, own: false });
            drawSettings();
          },
        }),
      ),
    ];
  }),
];
