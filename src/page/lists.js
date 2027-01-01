/* ---------- downloads for later: the list is shared, each device downloads its own copy ---------- */
let shelf = [],
  local = new Map(),
  theirs = new Map(),
  sent = ''; // progress here, and on the other side
const known = new Set(); // saved movies the phone has been told about
// It can also be from your own other device.
const wasAdded = (x, name, where = '', did = 'added') =>
  x.by === mem.us?.pdev ? `${them.name} ${did} ${name}${where}` : `${name} was ${did}${where}`;
const inPlan = k => local.has(k);
const live = () => mem.plan.filter(x => !x.gone);
async function dl(x, on, keepIt) {
  if (on) local.set(x.k, local.get(x.k) || { got: 0, looking: true });
  else local.delete(x.k);
  drawnWith = '';
  drawHome();
  try {
    const r = await tellEngine('plan', JSON.stringify({ uri: x.uri, i: x.i, on, keep: !!keepIt })),
      d = await r.json();
    if (!r.ok) throw Error(d.error);
    took(d);
  } catch (e) {
    if (on) local.delete(x.k);
    toast(e.message || 'That didn’t work.');
    drawHome();
  }
}
function planAdd(p, f) {
  const x = {
    k: f.src,
    uri: p.uri,
    i: f.i,
    hash: p.hash,
    title: p.title,
    ep: show(p) ? label(f) : '',
    size: f.size,
    by: dev,
    at: Date.now(),
  };
  mem.plan = [...mem.plan.filter(y => y.k !== x.k), x];
  tieLink(p, f);
  keep('plan');
  send({ t: 'plan', list: [x] });
  dl(x, true);
  homeTab = isSeries({ ...x, name: f.name }) ? 'series' : 'movies';
  toast(conn?.open ? `Added for both of you` : `${them.name} will see it next time`);
}
function planDrop(k, fileToo) {
  const x = mem.plan.find(y => y.k === k),
    y = { ...x, k, gone: true, at: Date.now() };
  mem.plan = [...mem.plan.filter(z => z.k !== k), y].slice(-80);
  keep('plan');
  if (x) send({ t: 'plan', list: [y] });
  const m = /^(\w+)-(\d+)$/.exec(k);
  dl({ k, uri: x?.uri || `magnet:?xt=urn:btih:${m[1]}`, i: +m[2] }, false, !fileToo);
  if (!fileToo && shelf.some(y => y.k === k)) toast('Off the list. The movie is still saved on this device.');
}
function planGot(list) {
  let fresh = null;
  for (const x of list.slice(0, 80)) {
    if (
      !x ||
      !/^[a-f0-9]{40}-\d{1,5}$/.test(x.k) ||
      !/^magnet:\?/.test(x.uri) ||
      !x.uri.toLowerCase().includes(x.k.slice(0, 40))
    )
      continue;
    const y = {
        k: x.k,
        uri: str(x.uri, 8e3),
        i: +x.k.slice(41),
        hash: x.k.slice(0, 40),
        title: str(x.title, 120),
        ep: str(x.ep, 120),
        size: num(x.size),
        by: str(x.by, 10),
        at: Math.min(num(x.at), Date.now() + 6e4),
        gone: !!x.gone,
      },
      mine = mem.plan.find(z => z.k === y.k);
    if (mine && mine.at >= y.at) continue;
    mem.plan = [...mem.plan.filter(z => z.k !== y.k), y];
    if (y.gone) {
      if (local.has(y.k) && pack?.vids.find(f => f.i === chosen)?.src !== y.k) dl(y, false, true);
    } else if (!mine || mine.gone) {
      fresh = y;
      if (mem.us?.auto && !tv) dl(y, true);
    }
  }
  keep('plan');
  if (fresh) {
    homeTab = isSeries(fresh) ? 'series' : 'movies';
    toast(wasAdded(fresh, fresh.title));
  }
  drawHome();
}

/* ---------- saved for later (a shared list of magnets) and what you've watched together ---------- */
const mySeat = () => (mem.us?.seat ? 1 : 0);
const liveWatch = () => mem.watch.filter(x => !x.gone);
const watchIsSeries = x => x.tv ?? (!x.single || isSeries(x)); // version 2.9 didn’t say
const onWatch = h => mem.watch.some(x => !x.gone && x.k === h);
function watchAdd(p) {
  const single = p.vids.length === 1,
    k = p.hash,
    x = {
      k,
      uri: p.uri,
      title: p.title,
      single,
      i: single ? p.vids[0].i : -1,
      tv: packIsSeries(p),
      by: dev,
      at: Date.now(),
    };
  mem.watch = [x, ...mem.watch.filter(y => y.k !== k)].slice(0, 80);
  tieLink(p, single ? p.vids[0] : null);
  keep('watch');
  send({ t: 'watch', list: [x] });
  homeTab = x.tv ? 'series' : 'movies';
  toast(conn?.open ? 'Saved for both of you' : `${them.name} will see it next time`);
  drawHome();
}
function watchDrop(k) {
  const x = mem.watch.find(y => y.k === k);
  if (!x) return;
  const y = { ...x, gone: true, at: Date.now() };
  mem.watch = [y, ...mem.watch.filter(z => z.k !== k)].slice(0, 80);
  keep('watch');
  send({ t: 'watch', list: [y] });
  drawHome();
}
function watchGot(list) {
  let fresh = null;
  for (const x of list.slice(0, 80)) {
    if (
      !x ||
      !/^[a-f0-9]{40}$/.test(x.k || '') ||
      !/^magnet:\?/.test(x.uri || '') ||
      !x.uri.toLowerCase().includes(x.k)
    )
      continue;
    const y = {
      k: x.k,
      uri: str(x.uri, 8e3),
      title: str(x.title, 120) || 'Movie',
      single: !!x.single,
      i: Number.isInteger(x.i) ? x.i : -1,
      tv: typeof x.tv === 'boolean' ? x.tv : undefined,
      by: str(x.by, 10),
      at: Math.min(num(x.at), Date.now() + 6e4),
      gone: !!x.gone,
    };
    const mine = mem.watch.find(z => z.k === y.k);
    if (mine && mine.at >= y.at) continue;
    mem.watch = [y, ...mem.watch.filter(z => z.k !== y.k)].slice(0, 80);
    if (!y.gone && (!mine || mine.gone)) fresh = y;
  }
  keep('watch');
  if (fresh) {
    homeTab = watchIsSeries(fresh) ? 'series' : 'movies';
    toast(wasAdded(fresh, fresh.title, ' for later', 'saved'));
  }
  drawHome();
}
const outHist = x => ({
  k: x.k,
  uri: x.uri,
  title: x.title,
  ep: x.ep,
  at: x.at,
  gone: x.gone,
  heart: x.heart,
  note: x.note,
});
function histTouch() {
  if (!pack || !/^magnet:\?/.test(pack.uri)) return;
  const f = pack.vids.find(x => x.i === chosen);
  if (!f) return;
  const k = pack.hash + '-' + chosen,
    ex = mem.history.find(h => h.k === k),
    ep = pack.vids.length > 1 ? label(f) : '';
  if (ex) {
    if (ex.gone) return;
    ex.at = Date.now();
  } else {
    const y = {
      k,
      uri: pack.uri,
      i: chosen,
      hash: pack.hash,
      title: pack.title,
      ep,
      at: Date.now(),
      heart: {},
      note: {},
    };
    mem.history = [y, ...mem.history].slice(0, 100);
    send({ t: 'seen', list: [outHist(y)] });
  }
  keep('history');
}
function histMark(k, kind, val) {
  const s = mySeat(),
    x = mem.history.find(h => h.k === k);
  if (!x) return;
  x[kind] = { ...x[kind], [s]: val };
  keep('history');
  send({ t: 'seen', list: [outHist(x)] });
  drawHome();
}
function histForget(k) {
  const x = mem.history.find(h => h.k === k);
  if (!x) return;
  x.gone = true;
  x.at = Date.now();
  keep('history');
  send({ t: 'seen', list: [outHist(x)] });
  drawHome();
}
function histGot(list) {
  const o = 1 - mySeat();
  for (const x of list.slice(0, 100)) {
    if (!x || !/^[a-f0-9]{40}-\d{1,5}$/.test(x.k || '') || !/^magnet:\?/.test(x.uri || '')) continue;
    const field = (src, w, s = o) =>
      src && (w === 'heart' ? src[s] === true : typeof src[s] === 'string')
        ? { [s]: w === 'heart' ? true : str(src[s], 24) }
        : {};
    const own = (src, w) => field(src, w, 1 - o); // what you marked on your other device
    const y = {
      k: x.k,
      uri: str(x.uri, 8e3),
      i: +x.k.slice(41),
      hash: x.k.slice(0, 40),
      title: str(x.title, 120) || 'Movie',
      ep: str(x.ep, 120),
      at: Math.min(num(x.at), Date.now() + 6e4),
      gone: !!x.gone,
      heart: field(x.heart, 'heart'),
      note: field(x.note, 'note'),
    };
    const mine = mem.history.find(h => h.k === y.k);
    if (!mine) {
      y.heart = { ...own(x.heart, 'heart'), ...y.heart };
      y.note = { ...own(x.note, 'note'), ...y.note };
      mem.history = [y, ...mem.history].slice(0, 100);
    } else {
      mine.gone = mine.gone || y.gone;
      mine.at = Math.max(mine.at, y.at);
      mine.title = mine.title || y.title;
      mine.ep = mine.ep || y.ep;
      mine.heart = { ...own(x.heart, 'heart'), ...mine.heart, ...y.heart };
      mine.note = { ...own(x.note, 'note'), ...mine.note, ...y.note };
    }
  }
  keep('history');
  drawHome();
}
function savePref(k, val) {
  if (!pack) return;
  const h = pack.hash;
  mem.prefs = { ...mem.prefs, [h]: { ...mem.prefs[h], [k]: val } };
  const ks = Object.keys(mem.prefs);
  if (ks.length > 400) delete mem.prefs[ks[0]];
  if (k === 'vol') mem.us = { ...mem.us, vol: val };
  keep('prefs', ...(k === 'vol' ? ['us'] : []));
}
let drawnWith = ''; // what the home screen was last drawn with
function took(d) {
  // Tell the phone about new movies, so its gallery and video apps find them.
  if (phone?.found)
    for (const x of d.saved || []) if (x.file && !known.has(x.file)) (phone.found(x.file), known.add(x.file));
  shelf = d.saved || [];
  local = new Map(d.list.map(x => [x.k, x]));
  const p = Object.fromEntries(d.list.map(x => [x.k, Math.floor(x.got * 100)])),
    s = JSON.stringify(p);
  if (s !== sent && conn?.open) {
    sent = s;
    send({ t: 'prog', p });
  }
  const left = d.list.filter(x => x.got < 1);
  try {
    phone?.busy(left.length > 0 || !!d.copying);
  } catch {}
  if (d.trouble && left.length) note(d.trouble);
  const now = JSON.stringify([d.list, d.saved]);
  if (now !== drawnWith) drawHome();
  drawnWith = now;
}
setInterval(async () => {
  if (!helper || (!local.size && !live().length && !(cfg.library && view === 'home'))) return;
  try {
    took(await (await fetch('ready')).json());
  } catch {}
}, 2500);
