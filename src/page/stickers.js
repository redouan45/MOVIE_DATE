/* ---------- your own stickers: one collection for the two of you, made from GIFs, short videos and pictures ---------- */
// In mem.stickers: {id, n pictures, cols next to each other, w and h of each, ms per picture, full (background kept), by, at, gone}.
// The pictures themselves are one PNG, kept by the program under its fingerprint (id).
const SIDE = 216,
  MOST = 60,
  WEIGHT = 520e3,
  isId = x => /^[a-f0-9]{32}$/.test(x);
const liveStickers = () => mem.stickers.filter(x => !x.gone).sort((a, b) => b.at - a.at);
let here2 = new Set(), // the ones whose pictures are on this device
  removing = '',
  editing = false;

/* showing them */
function sticker(x) {
  const e = make('i', { className: 'stk' + (x.full ? ' full' : '') }),
    rows = Math.ceil(x.n / x.cols),
    at = (k, of) => (of > 1 ? (k / (of - 1)) * 100 : 0) + '%';
  Object.assign(e.style, {
    width: x.w / SIDE + 'em',
    height: x.h / SIDE + 'em',
    backgroundImage: `url(stickers/${x.id})`,
    backgroundSize: `${x.cols * 100}% ${rows * 100}%`,
  });
  const looks = Array.from({ length: x.n + 1 }, (_, k) => {
    k = Math.min(k, x.n - 1);
    const place = `${at(k % x.cols, x.cols)} ${at(Math.floor(k / x.cols), rows)}`;
    return { backgroundPosition: place, easing: 'step-end' };
  });
  if (x.n > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    e.animate(looks, { duration: x.n * x.ms, iterations: Infinity });
  return e;
}
// In the panel only the first picture, small, so a full collection doesn't fill the memory. It moves under the mouse.
const thumbs = new Map();
function thumb(x) {
  if (thumbs.has(x.id)) return thumbs.get(x.id);
  const c = make('canvas', { width: x.w, height: x.h }),
    i = new Image();
  i.onload = () => c.getContext('2d').drawImage(i, 0, 0, x.w, x.h, 0, 0, x.w, x.h);
  i.src = 'stickers/' + x.id;
  thumbs.set(x.id, c);
  return c;
}
function drawStickers() {
  const box = $('stks');
  if (box.hidden) return;
  const list = liveStickers();
  if (!list.length) editing = false;
  if (removing) {
    const x = list.find(x => x.id === removing);
    if (x)
      return box.replaceChildren(
        make(
          'div',
          { className: 'ask' },
          make('p', { textContent: 'Remove this sticker for both of you?' }),
          make('button', { type: 'button', className: 'main', textContent: 'Remove', onclick: () => removeSticker(x) }),
          make('button', { type: 'button', textContent: 'Keep it', onclick: () => askRemove('') }),
        ),
      );
    removing = '';
  }
  const plus = make('button', { type: 'button', className: 'add', textContent: '+ Add', onclick: pickSticker });
  const edit = make('button', { type: 'button', className: 'add', textContent: editing ? 'Done' : 'Edit' });
  edit.onclick = () => {
    editing = !editing;
    drawStickers();
  };
  const items = list.map((x, i) => {
    const b = make('button', { type: 'button', title: editing ? 'Remove' : 'Tap to send. Hold for a big one.' });
    b.setAttribute('aria-label', `${editing ? 'Remove sticker' : 'Sticker'} ${i + 1}`);
    b.dataset.id = x.id;
    if (x.full) b.className = 'full';
    if (here2.has(x.id)) b.append(thumb(x));
    else b.append(make('small', { textContent: 'Coming…' }));
    if (editing) b.append(make('b', { textContent: '×' }));
    b.onpointerenter = e => {
      if (e.pointerType === 'mouse' && !editing && here2.has(x.id) && x.n > 1) b.replaceChildren(sticker(x));
    };
    b.onpointerleave = e => {
      if (e.pointerType === 'mouse' && !editing && here2.has(x.id)) b.replaceChildren(thumb(x));
    };
    return b;
  });
  const none = `No stickers yet. Make one ${tv ? 'on your phone or computer.' : 'from a GIF, a short video or a picture.'}`;
  // making one needs a file, and a TV has nowhere to choose it
  box.replaceChildren(
    ...(tv ? [] : [plus, ...(list.length ? [edit] : [])]),
    ...(list.length ? items : [make('p', { textContent: none })]),
  );
}
function askRemove(id) {
  removing = id;
  drawStickers();
}
function showStickers(on) {
  $('stks').hidden = !on;
  $('stkb')?.setAttribute('aria-expanded', on);
  removing = '';
  editing = false;
  drawStickers();
}
let late = null; // one that was sent to us before its pictures were here
function reactSticker(id, big) {
  const x = liveStickers().find(x => x.id === id);
  if (editing) return askRemove(id);
  if (!x || !here2.has(id)) return;
  react(x, big);
  if (conn?.open && !them.stickers) toast(`${them.name} needs the newest Movie Date to see your stickers`);
}
function stickerSent(id, big) {
  const x = liveStickers().find(x => x.id === id);
  if (x && here2.has(id)) return fly(x, big, them.name);
  late = { id, big, at: Date.now() };
  fetchStickers();
}

/* one collection for both: the newest change to each sticker counts, and what's missing is asked for */
function changeStickers(...list) {
  const ids = new Set(list.map(x => x.id));
  mem.stickers = [...mem.stickers.filter(x => !ids.has(x.id)), ...list];
  const gone = mem.stickers.filter(x => x.gone).sort((a, b) => b.at - a.at);
  if (gone.length > 200) mem.stickers = mem.stickers.filter(x => !x.gone || gone.indexOf(x) < 200);
  for (const x of list)
    if (x.gone) {
      here2.delete(x.id);
      thumbs.delete(x.id);
    }
  keep('stickers');
  drawStickers();
}
function removeSticker(x) {
  removing = '';
  const y = { ...x, by: me, at: Math.max(Date.now(), x.at + 1), gone: true };
  changeStickers(y);
  send({ t: 'stk', list: [y] });
}
function stickersGot(list) {
  const within = (n, a, b) => Number.isInteger(n) && n >= a && n <= b,
    news = [];
  for (const x of list.slice(0, 400)) {
    if (!x || !isId(x.id) || !within(x.n, 1, 36) || !within(x.cols, 1, 6)) continue;
    if (!within(x.w, 1, SIDE) || !within(x.h, 1, SIDE) || !within(x.ms, 20, 2000)) continue;
    const { id, n, cols, w, h, ms } = x,
      at = Math.min(num(x.at), Date.now() + 6e4),
      mine = mem.stickers.find(y => y.id === id);
    if (mine && mine.at >= at) continue;
    news.push({ id, n, cols, w, h, ms, full: !!x.full, by: str(x.by, 10), at, gone: !!x.gone });
  }
  if (news.length) changeStickers(...news);
  fetchStickers();
}
// One at a time and in small pieces, slower while a movie is playing.
let fetching = null,
  fetchT = 0;
const skipped = new Set();
function fetchStickers(again) {
  if (again) skipped.clear();
  if (!conn?.open || !them.stickers || !helper) return;
  if (fetching && mem.stickers.some(x => x.id === fetching.id && !x.gone)) return again && askPiece();
  const wanted = liveStickers().filter(x => !here2.has(x.id) && !skipped.has(x.id)),
    x = wanted.find(x => x.id === late?.id) || wanted[0];
  fetching = x ? { id: x.id, parts: [], at: 0, tries: 0 } : null;
  if (x) askPiece();
}
function askPiece() {
  clearTimeout(fetchT);
  if (!fetching) return;
  if (fetching.tries++ > 4) return nextSticker(true);
  send({ t: 'sget', id: fetching.id, at: fetching.at });
  fetchT = setTimeout(askPiece, 8000);
}
function nextSticker(skip) {
  clearTimeout(fetchT);
  if (skip) skipped.add(fetching.id);
  fetching = null;
  fetchStickers();
}
let lent = { id: '', data: null };
async function givePiece(m) {
  if (!isId(m.id)) return;
  if (lent.id !== m.id) {
    const r = here2.has(m.id) && (await fetch('stickers/' + m.id).catch(() => null));
    lent = { id: m.id, data: r && r.ok ? new Uint8Array(await r.arrayBuffer()) : new Uint8Array() };
  }
  const at = Math.max(0, num(m.at)),
    data = lent.id === m.id ? lent.data : new Uint8Array();
  send({ t: 'sbit', id: m.id, at, size: data.length, data: data.slice(at, at + 16384) });
}
async function gotPiece(m) {
  const f = fetching;
  if (!f || m.id !== f.id || num(m.at) !== f.at) return;
  const data = m.data instanceof ArrayBuffer ? new Uint8Array(m.data) : m.data;
  if (!(data instanceof Uint8Array) || !data.length || !(m.size <= WEIGHT) || f.at + data.length > m.size)
    return nextSticker(true);
  f.parts.push(data);
  f.at += data.length;
  f.tries = 0;
  clearTimeout(fetchT);
  if (f.at < m.size) {
    fetchT = setTimeout(askPiece, S.playing ? 150 : 0);
    return;
  }
  const ok = await tellEngine('stickers/' + f.id, new Blob(f.parts)).then(
    r => r.ok,
    () => false,
  );
  if (fetching !== f) return;
  if (ok) {
    here2.add(f.id);
    drawStickers();
    if (late?.id === f.id && Date.now() - late.at < 6e4) stickerSent(late.id, late.big);
  }
  nextSticker(!ok);
}
const loadStickers = async () => {
  try {
    here2 = new Set((await (await fetch('stickers')).json()).have);
  } catch {}
  fetchStickers(true);
};

/* making one */
// The cutting out happens beside the page, so a movie carries on smoothly meanwhile.
const cutter = () => {
  const code = `const apart2=${apart2};const wayFor=${wayFor};${[backdrop, behind, unleak, cutOut, trimmed].join('\n')}
  let all,back;onmessage=({data:x})=>{
    if(x.all){all=trimmed(x.all);back=backdrop(all);postMessage({way:wayFor(back),clear:back.clear,still:!!back.still});}
    else{const c=x.way?cutOut(all,back,x.strength,x.way):all;postMessage({cut:trimmed(c),left:c.left,job:x.job});}}`;
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })),
    w = new Worker(url);
  URL.revokeObjectURL(url);
  return w;
};
let mk = null; // the sticker being made
const mkSay = (x, bad) => {
  $('mksay').textContent = x;
  $('mksay').className = bad ? 'bad' : '';
};
function pickSticker() {
  if (liveStickers().length >= MOST) return toast(`That’s ${MOST} stickers. Remove one first.`);
  $('stfile').click();
}
$('stfile').onchange = e => {
  const f = e.target.files[0];
  if (f) makeFrom(f);
  e.target.value = '';
};
async function makeFrom(f) {
  closeMaker();
  const job = (mk = { worker: cutter(), job: 0, cut: null, way: '', timer: 0, k: 0 });
  $('mkbody').hidden = true;
  $('mksave').disabled = true;
  $('mk').showModal();
  mkSay('Reading the file…');
  try {
    if (f.size > 60e6) throw Error('That file is over 60 MB. Pick a shorter one.');
    job.src = await opened(f);
    if (mk !== job) return;
    const long = job.src.dur > 0.7;
    $('mkpart').hidden = !long;
    if (long) {
      $('mklen').max = Math.min(3, job.src.dur).toFixed(1);
      $('mklen').value = $('mklen').max;
      $('mkat').value = 0;
    }
    $('mkway').dataset.set = '';
    $('mkhow').value = 0.4;
    await loadPart(job);
  } catch (e) {
    if (mk === job) mkSay(e.message || 'This file can’t be read.', true);
  }
}
async function opened(f) {
  const head = new Uint8Array(await f.slice(0, 200).arrayBuffer()),
    text = String.fromCharCode(...head),
    ours = /^RIFF.{4}WEBP/s.test(text) || /^\xff\xd8\xff/.test(text) || (/^\x89PNG/.test(text) && !/acTL/.test(text));
  if (ours) return ownPicture(f);
  const r = await tellEngine('stickers/read', f),
    x = await r.json();
  if (!r.ok) return ownPicture(f).catch(() => Promise.reject(Error(x.error)));
  const part = async (at, len) => {
    const r = await tellEngine(`stickers/frames?at=${at}&len=${len}&gif=${!!x.gif}`, '');
    if (!r.ok) throw Error((await r.json()).error);
    const all = new Uint8ClampedArray(await r.arrayBuffer()),
      one = SIDE * SIDE * 4;
    return { ms: 83, list: Array.from({ length: all.length / one }, (_, k) => all.slice(k * one, (k + 1) * one)) };
  };
  return { dur: x.dur, part };
}
const decoded = async blob => {
  const i = new Image();
  i.src = URL.createObjectURL(blob);
  try {
    await i.decode();
  } catch {
    throw Error('This file can’t be read as a picture or video.');
  } finally {
    URL.revokeObjectURL(i.src);
  }
  return i;
};
// Pictures, and moving WebP stickers, which ffmpeg can't read: those hold ordinary WebP pictures one after the other.
async function ownPicture(f) {
  const square = make('canvas', { width: SIDE, height: SIDE }).getContext('2d', { willReadFrequently: true });
  const small = (i, w, h) => {
    const z = Math.min(SIDE / w, SIDE / h);
    square.clearRect(0, 0, SIDE, SIDE);
    square.imageSmoothingQuality = 'high';
    square.drawImage(i, (SIDE - w * z) / 2, (SIDE - h * z) / 2, w * z, h * z);
    return square.getImageData(0, 0, SIDE, SIDE).data;
  };
  const b = new Uint8Array(await f.arrayBuffer()),
    d = new DataView(b.buffer),
    three = p => b[p] | (b[p + 1] << 8) | (b[p + 2] << 16),
    name = p => String.fromCharCode(...b.subarray(p, p + 4)),
    moves = [];
  let W = 0,
    H = 0;
  if (name(0) === 'RIFF')
    for (let p = 12; p + 8 <= b.length;) {
      const size = d.getUint32(p + 4, true),
        q = p + 8;
      if (name(p) === 'VP8X') ((W = three(q + 4) + 1), (H = three(q + 7) + 1));
      if (name(p) === 'ANMF' && moves.length < 600)
        moves.push({
          x: three(q) * 2,
          y: three(q + 3) * 2,
          w: three(q + 6) + 1,
          h: three(q + 9) + 1,
          ms: Math.max(20, three(q + 12) || 100),
          over: !(b[q + 15] & 2),
          wipe: !!(b[q + 15] & 1),
          data: b.subarray(q + 16, q + size),
        });
      p = q + size + (size & 1);
    }
  if (moves.length < 2) {
    const i = await decoded(f),
      list = [small(i, i.naturalWidth, i.naturalHeight)];
    return { dur: 0, part: async () => ({ ms: 1000, list }) };
  }
  if (W * H > 5e6) throw Error('This picture is too large.');
  const alone = m => {
    const h = new Uint8Array(30),
      v = new DataView(h.buffer);
    h.set([...'RIFF    WEBPVP8X'].map(c => c.charCodeAt()));
    v.setUint32(4, 22 + m.data.length, true);
    v.setUint32(16, 10, true);
    h[20] = 16;
    for (let k = 0; k < 3; k++) ((h[24 + k] = (m.w - 1) >> (8 * k)), (h[27 + k] = (m.h - 1) >> (8 * k)));
    return new Blob([h, m.data], { type: 'image/webp' });
  };
  const dur = moves.reduce((s, m) => s + m.ms, 0) / 1000;
  const part = async (at, len) => {
    const c = make('canvas', { width: W, height: H }).getContext('2d'),
      list = [],
      step = 1000 / 12;
    let t = 0,
      due = at * 1000;
    const end = Math.min(due + len * 1000, dur * 1000) - 1;
    for (const m of moves) {
      if (due > end) break;
      const i = await decoded(alone(m));
      if (!m.over) c.clearRect(m.x, m.y, m.w, m.h);
      c.drawImage(i, m.x, m.y);
      t += m.ms;
      if (due < t && due <= end) {
        const px = small(c.canvas, W, H);
        for (; due < t && due <= end && list.length < 36; due += step) list.push(px);
      }
      if (m.wipe) c.clearRect(m.x, m.y, m.w, m.h);
    }
    return { ms: 83, list };
  };
  return { dur, part };
}
const tell2 = (job, x) =>
  new Promise((ok, no) => {
    job.worker.onmessage = e => ok(e.data);
    job.worker.onerror = () => no(Error('This file can’t be read.'));
    job.worker.postMessage(x);
  });
async function loadPart(job) {
  const turn = ++job.job;
  mkSay('Reading the file…');
  $('mksave').disabled = true;
  const at = $('mkpart').hidden ? 0 : +$('mkat').value,
    len = $('mkpart').hidden ? 3 : +$('mklen').value;
  if (!$('mkpart').hidden) {
    $('mkat').max = Math.max(0, job.src.dur - len).toFixed(1);
    $('mkatn').textContent = `${(+$('mkat').value).toFixed(1)} s`;
    $('mklenn').textContent = `${len.toFixed(1)} s`;
  }
  const got = await job.src.part(Math.min(at, +$('mkat').max || 0), len);
  if (mk !== job || turn !== job.job) return;
  if (!got.list.length) throw Error('There’s no picture in this part.');
  job.ms = got.ms;
  while (job.busy) await job.busy;
  if (mk !== job || turn !== job.job) return;
  const look = await (job.busy = tell2(job, { all: { w: SIDE, h: SIDE, list: got.list } }));
  job.busy = null;
  if (mk !== job || turn !== job.job) return;
  $('mkbg').hidden = look.clear;
  $('mkway').hidden = !look.still;
  const first = !$('mkway').dataset.set;
  if (first) {
    // The first look decides; after that it's what you chose.
    $('mkon').checked = !!look.way && !look.clear;
    $('mkway').dataset.set = look.way || (look.still ? 'still' : 'colour');
  }
  await cutNow(job);
  if (first && mk === job && $('mkon').checked && job.left < 0.03) {
    $('mkon').checked = false; // it took everything, so start with the whole picture
    await cutNow(job);
  }
}
// Always works towards the newest choice, and skips the ones in between.
async function cutNow(job) {
  job.wants = true;
  if (job.busy) return;
  while (job.wants && mk === job) {
    job.wants = false;
    const on = $('mkon').checked && !$('mkbg').hidden,
      way = $('mkway').dataset.set;
    for (const b of $('mkway').children) b.setAttribute('aria-pressed', b.dataset.way === way);
    $('mkcut').hidden = !on;
    if (!job.cut) mkSay('Working on it…');
    const x = await (job.busy = tell2(job, { way: on ? way : '', strength: +$('mkhow').value }));
    job.busy = null;
    if (mk !== job) return;
    job.cut = x.cut;
    job.left = x.left;
    job.full = !on && !$('mkbg').hidden;
    $('mkbody').hidden = false;
    $('mksave').disabled = on && x.left < 0.01;
    mkSay(
      !on
        ? ''
        : x.left < 0.03
          ? 'Almost everything is gone. Try a lower strength, or keep the background.'
          : x.left > 0.93
            ? 'This background is hard to remove. Try a higher strength, or keep it.'
            : '',
    );
    clearInterval(job.timer);
    job.timer = setInterval(drawMaker, job.ms);
    drawMaker();
  }
}
function drawMaker() {
  const { w, h, list } = mk.cut,
    px = new ImageData(list[mk.k++ % list.length], w, h);
  for (const c of document.querySelectorAll('#mk canvas')) {
    if (c.width !== w || c.height !== h) ((c.width = w), (c.height = h));
    c.className = mk.full ? 'full' : '';
    c.getContext('2d').putImageData(px, 0, 0);
  }
}
const failed = e => mk && mkSay(e.message || 'Something went wrong.', true);
let partT = 0;
$('mkat').oninput = $('mklen').oninput = () => {
  const job = mk;
  $('mkatn').textContent = `${(+$('mkat').value).toFixed(1)} s`;
  $('mklenn').textContent = `${(+$('mklen').value).toFixed(1)} s`;
  $('mksave').disabled = true;
  clearTimeout(partT);
  partT = setTimeout(() => mk === job && job && loadPart(job).catch(failed), 300);
};
$('mkon').onchange = $('mkhow').oninput = () => mk?.cut && cutNow(mk).catch(failed);
$('mkway').onclick = e => {
  if (!e.target.dataset.way) return;
  $('mkway').dataset.set = e.target.dataset.way;
  if (mk?.cut) cutNow(mk).catch(failed);
};
function closeMaker() {
  if (mk) {
    clearInterval(mk.timer);
    mk.worker.terminate();
    mk = null;
  }
  if ($('mk').open) $('mk').close();
}
$('mk').onclose = () => $('mk').open || closeMaker(); // the news of closing can come after the next one has opened
$('mkno').onclick = closeMaker;
$('mksave').onclick = async () => {
  const job = mk;
  $('mksave').disabled = true;
  mkSay('Saving…');
  try {
    const x = await packed(job);
    if (mk !== job) return;
    here2.add(x.id);
    changeStickers(x);
    send({ t: 'stk', list: [x] });
    closeMaker();
    toast(conn?.open && them.stickers ? 'Added for both of you' : `Added. ${them.name} gets it when you’re both here`);
  } catch (e) {
    if (mk === job) {
      failed(e);
      $('mksave').disabled = false;
    }
  }
};
// All pictures in one, smaller and then with fewer of them until it's light enough to share.
async function packed(job) {
  const { cut, full } = job;
  let { list } = cut,
    { ms } = job,
    zoom = 1;
  const one = make('canvas', { width: cut.w, height: cut.h });
  for (let round = 0; round < 8; round++) {
    const w = Math.max(1, Math.round(cut.w * zoom)),
      h = Math.max(1, Math.round(cut.h * zoom)),
      n = list.length,
      cols = Math.ceil(Math.sqrt(n)),
      all = make('canvas', { width: cols * w, height: Math.ceil(n / cols) * h }),
      c = all.getContext('2d');
    c.imageSmoothingQuality = 'high';
    list.forEach((px, k) => {
      one.getContext('2d').putImageData(new ImageData(px, cut.w, cut.h), 0, 0);
      c.drawImage(one, (k % cols) * w, Math.floor(k / cols) * h, w, h);
    });
    const px = c.getImageData(0, 0, all.width, all.height).data,
      r = await tellEngine(`stickers/make?w=${all.width}&h=${all.height}`, px),
      x = await r.json();
    if (!r.ok) throw Error(x.error);
    if (x.id) return { id: x.id, n, cols, w, h, ms, full, by: me, at: Date.now(), gone: false };
    zoom *= Math.sqrt(WEIGHT / x.size) * 0.95;
    if (zoom < 0.7 && n > 20) {
      list = list.filter((_, k) => k % 2 === 0);
      ms *= 2;
      zoom = 1;
    }
  }
  throw Error('This one is too detailed. Try a shorter part.');
}
