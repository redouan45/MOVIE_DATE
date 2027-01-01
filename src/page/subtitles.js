/* ---------- subtitles and audio ---------- */
let cues = [],
  subOff = 0,
  subText = '',
  ownSubs = false,
  sub = { kind: 'off', id: 0 },
  seenCue = new Set();
const sendSubs = () => {
  if (subText) send({ t: 'subs', x: subText });
};
function clearSubs() {
  cues = [];
  seenCue = new Set();
  subText = '';
  ownSubs = false;
  subOff = 0;
  sub = { kind: 'off', id: 0 };
}
const LANGS = Intl.DisplayNames && new Intl.DisplayNames(['en'], { type: 'language' }), // without it, languages show as their code
  lang = x => {
    try {
      return x && x !== 'und' ? LANGS.of(x) : '';
    } catch {
      return x;
    }
  };
$('cc').onclick = () => {
  const o = $('ccp').hidden;
  $('epp').hidden = true;
  $('ccp').hidden = !o;
  if (o) drawTracks();
  wake();
  showMode();
};
function drawTracks() {
  const box = $('ccp'),
    t = torrent,
    i = t?.info,
    opts = list =>
      make(
        'div',
        { className: 'opts' },
        ...list.map(([x, on, f, off]) => {
          const b = make('button', { textContent: x, onclick: f, disabled: !!off, dir: 'auto' });
          b.setAttribute('aria-pressed', on);
          return b;
        }),
      ),
    top = box.scrollTop;
  const inside = (i?.subs || []).filter(s => s.text),
    pics = (i?.subs || []).length - inside.length,
    is = (k, id) => sub.kind === k && sub.id === id;
  box.replaceChildren(
    head('Subtitles', box),
    opts([
      [
        'Off',
        sub.kind === 'off',
        () => {
          clearSubs();
          if (t) {
            t.s = null;
          }
          remind('sub', '');
          savePref('sub', 'off');
          drawTracks();
        },
      ],
      ...(sub.kind === 'them' ? [[`Shared by ${them.name}`, true, () => {}]] : []),
      ...inside.map(s => [
        [
          lang(s.lang) || `Subtitles ${s.n + 1}`,
          s.title && s.title.toLowerCase() !== lang(s.lang).toLowerCase() ? s.title : '',
          s.forced ? 'only foreign parts' : '',
        ]
          .filter(Boolean)
          .join(', '),
        is('in', s.n),
        () => inner(s),
      ]),
      ...(t?.files || []).map(s => [s.name, is('tor', s.i), () => fromTorrent(s)]),
      ...(sub.kind === 'file' ? [[sub.id, true, () => {}]] : []),
      ...(tv ? [] : [['Choose a subtitle file…', false, () => $('sfile').click()]]),
    ]),
    ...(pics && !inside.length
      ? [make('p', { textContent: 'The subtitles inside this movie are pictures, which can’t be shown here.' })]
      : []),
    ...(sub.kind !== 'off'
      ? [
          make(
            'div',
            { className: 'step' },
            make('span', { textContent: `Timing: ${subOff > 0 ? '+' : ''}${subOff.toFixed(1)}s` }),
            make('button', { textContent: 'Earlier', onclick: () => shift(-0.5) }),
            make('button', { textContent: 'Later', onclick: () => shift(0.5) }),
          ),
        ]
      : []),
    make(
      'div',
      { className: 'step' },
      make('span', { textContent: 'Size' }),
      ...[
        ['Small', 0.8],
        ['Medium', 1],
        ['Large', 1.35],
      ].map(([x, n]) => {
        const b = make('button', {
          textContent: x,
          onclick: () => {
            remind('big', n);
            size1();
            drawTracks();
          },
        });
        if ((mem.us?.big || 1) === n) b.className = 'main';
        return b;
      }),
    ),
    ...(i?.audio?.length > 1
      ? [
          make('h3', { textContent: 'Audio' }),
          opts(
            i.audio.map(a => [
              lang(a.lang) || `Audio ${a.n + 1}`,
              t.a === a.n,
              () => {
                t.a = a.n;
                remind('audio', a.lang);
                savePref('audio', a.n);
                drawTracks();
                if (chip?.on) chipSound();
                else run(v.currentTime, true);
              },
            ]),
          ),
        ]
      : []),
  );
  box.scrollTop = top;
}
const remind = (k, x) => {
    mem.us = { ...mem.us, [k]: x };
    keep('us');
  },
  size1 = () => stage.style.setProperty('--sub', mem.us?.big || 1);
function shift(d) {
  subOff += d;
  if (!$('ccp').hidden) drawTracks();
}
// Built-in subtitles arrive with the video as it's loaded, so nothing extra has to be downloaded.
function inner(s) {
  clearSubs();
  sub = { kind: 'in', id: s.n };
  ownSubs = true;
  torrent.s = s.n;
  if (s.lang) remind('sub', s.lang);
  savePref('sub', s.n);
  if (chip?.on) {
    if (chip.live) chip.start(chip.currentTime);
    else cues = insideSubs.get(s.n) || [];
  } else if (torrent.direct) {
    loading('Turning on subtitles…');
    torrent.direct = false;
    openMse();
  } else run(v.currentTime);
  drawTracks();
}
async function listen(k, signal, mine) {
  try {
    const rd = (await fetch('cues/' + k, { signal })).body.getReader(),
      dec = new TextDecoder();
    let left = '';
    for (;;) {
      const { done, value } = await rd.read();
      if (torrent !== mine || sub.kind !== 'in') return;
      left += dec.decode(value || new Uint8Array(), { stream: !done }).replace(/\r/g, '');
      const at = done ? left.length : left.lastIndexOf('\n\n') + 2;
      if (at > 1) {
        for (const c of parseSubs(left.slice(0, at))) {
          const id = c.a + c.x;
          if (!seenCue.has(id)) {
            seenCue.add(id);
            cues.push(c);
          }
        }
        left = left.slice(at);
      }
      if (done) return;
    }
  } catch {}
}
async function fromTorrent(s) {
  toast('Getting the subtitles…');
  const at = chosen;
  try {
    const b = await (await fetch('raw/' + s.src)).blob();
    if (at !== chosen) return;
    await loadSubs(new File([b], s.name));
    if (ownSubs && subText) sub = { kind: 'tor', id: s.i };
    drawTracks();
  } catch {
    note('Those subtitles couldn’t be loaded.');
  }
}
$('sfile').onchange = e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) loadSubs(f);
};
async function loadSubs(f) {
  if (f.size > 2e6) return toast('That subtitle file is too large.');
  const b = new Uint8Array(await f.arrayBuffer());
  let t;
  if (b[0] === 0xff && b[1] === 0xfe) t = new TextDecoder('utf-16le').decode(b);
  else
    try {
      t = new TextDecoder('utf-8', { fatal: true }).decode(b);
    } catch {
      // Older files: mostly high bytes means Arabic, a few accents means Western European.
      let hi = 0,
        lo = 0;
      for (const x of b) x >= 0xc0 ? hi++ : (x | 32) > 96 && (x | 32) < 123 && lo++;
      t = new TextDecoder(hi > lo ? 'windows-1256' : 'windows-1252').decode(b);
    }
  const c = parseSubs(t);
  if (!c.length) return toast('No subtitles found in that file. Use an .srt or .vtt file.');
  const kind = sub.kind === 'tor' ? sub : { kind: 'file', id: f.name };
  clearSubs();
  if (torrent) torrent.s = null;
  cues = c;
  subText = t;
  ownSubs = true;
  sub = kind;
  toast('Subtitles on');
  sendSubs();
  if (!$('ccp').hidden) drawTracks();
}
function parseSubs(t) {
  const sec = x => {
      const p = x.replace(',', '.').split(':').map(Number);
      return p.reduce((a, b) => a * 60 + b, 0);
    },
    out = [];
  for (const b of t.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const m = b.match(/((?:\d+:)?\d+:\d+[.,]\d+)\s*-->\s*((?:\d+:)?\d+:\d+[.,]\d+)[^\n]*\n([\s\S]+)/);
    if (m) out.push({ a: sec(m[1]), b: sec(m[2]), x: m[3].replace(/<[^>]*>|\{\\[^}]*\}/g, '').trim() });
  }
  return out;
}
