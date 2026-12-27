/* ---------- settings: kept by the program on this device, so each of you can have your own ---------- */
const speed = n => (n >= 1000 ? `${n / 1000} MB/s` : `${n} KB/s`);
const PRE = {
  Balanced: {},
  'Slow internet': { buffer: 120, cushion: 20, conns: 100, up: 50 },
  'Save space': { cache: 1000, buffer: 30, conns: 35, up: 50, size: 720, speed: 'ultrafast' },
  'Fast internet': { buffer: 60, cushion: 3, conns: 150, up: 1000 },
};
const FIELDS = [
  ['Storage'],
  [
    'cache',
    'Cache size',
    'How much of what you’re watching stays on this device. Movies downloaded for later are always kept whole.',
    [0, 500, 1000, 2000, 4000, 8000],
    n => (n ? gb(n * 1e6) : 'Whole movie'),
  ],
  [
    'keep',
    'After closing the app',
    'Keeping it means the same movie opens faster next time.',
    [0, 1],
    n => (n ? 'Keep movie' : 'Delete it'),
  ],
  [
    'save',
    'Finished movies',
    'Keep movies you watched in the cashed_movies folder, as normal files. Downloads for later are always kept.',
    [1, 0],
    n => (n ? 'Keep them' : 'Don’t keep'),
  ],
  ['Playback'],
  [
    'buffer',
    'Buffer size',
    'How far ahead to load into the player. More helps on unsteady internet and uses more memory.',
    [15, 30, 45, 60, 90, 120],
    n => `${n} seconds`,
  ],
  [
    'cushion',
    'Wait after buffering',
    'How much to load before playing again. More means fewer stops, but each one is longer.',
    [3, 6, 10, 20, 30],
    n => `${n} seconds`,
  ],
  ['Download'],
  [
    'conns',
    'Connections',
    'More can find the movie faster. Fewer is easier on weak routers and phones.',
    [20, 35, 55, 100, 150, 200],
    n => `Up to ${n}`,
  ],
  [
    'down',
    'Download limit',
    'Leave some internet for other people at home.',
    [0, 500, 1000, 2000, 5000, 10000],
    n => (n ? speed(n) : 'No limit'),
  ],
  [
    'up',
    'Upload limit',
    'What you share back. Too low can slow your own download.',
    [20, 50, 250, 1000, 5000, 0],
    n => (n ? speed(n) : 'No limit'),
  ],
  ['Video conversion'],
  [
    'always',
    'Convert the video',
    'Only needed for formats this device can’t show. Try Always if the picture is black or broken.',
    [0, 1],
    n => (n ? 'Always' : 'When needed'),
  ],
  [
    'size',
    'Largest picture',
    'Used only while converting. Smaller stutters less.',
    [480, 720, 1080, 2160],
    n => (n === 2160 ? '4K' : `${n}p`),
  ],
  [
    'speed',
    'Conversion quality',
    'Used only while converting. Lower is easier on the device.',
    ['ultrafast', 'superfast', 'veryfast', 'fast'],
    n => ({ ultrafast: 'Lowest', superfast: 'Low', veryfast: 'Medium', fast: 'High' })[n],
  ],
];
const preset = k => ({ ...cfg.defaults, ...PRE[k], keep: cfg.keep, save: cfg.save, always: cfg.always });
function drawSettings() {
  const top = $('setl').scrollTop,
    hit = Object.keys(PRE).find(k => Object.entries(preset(k)).every(([a, b]) => cfg[a] === b));
  const pre = make(
    'div',
    { id: 'pre' },
    ...Object.keys(PRE).map(k => {
      const b = make('button', { type: 'button', textContent: k, onclick: () => save(preset(k)) });
      b.setAttribute('aria-pressed', k === hit);
      return b;
    }),
  );
  const rows = FIELDS.filter(f => f[0] !== 'save' || cfg.library).map(([k, name, hint, list, show]) =>
    name
      ? make(
          'label',
          {},
          make('span', { textContent: k === 'keep' && cfg.library ? 'Unfinished movies, after closing' : name }),
          make('small', { textContent: hint }),
          make(
            'select',
            { id: 'set-' + k, onchange: e => save({ [k]: list[e.target.selectedIndex] }) },
            ...list.map(n => new Option(show(n), n, false, cfg[k] === n)),
          ),
        )
      : make('h3', { textContent: k }),
  );
  const lib = cfg.library
    ? [
        make(
          'div',
          { className: 'us' },
          make('span', { textContent: `Saved movies: ${cfg.kept ? gb(cfg.kept) : 'none yet'}` }),
          make('small', { textContent: cfg.library }),
          make('button', {
            type: 'button',
            textContent: 'Open folder',
            onclick: () => fetch('library', { method: 'POST', headers: { 'x-movie-date': '1' } }).catch(() => {}),
          }),
        ),
      ]
    : [];
  const disk = make(
    'div',
    { id: 'disk' },
    make('p', {
      textContent: `Movies in use: ${cfg.used ? gb(cfg.used) : 'none'}.${cfg.free ? ` Free space: ${gb(cfg.free)}.` : ''}`,
    }),
    make('button', { type: 'button', id: 'wipe', textContent: 'Clear cache', onclick: () => post('clear') }),
  );
  rows.splice(
    FIELDS.filter(f => f[0] !== 'save' || cfg.library).findIndex(f => f[0] === 'Playback'),
    0,
    disk,
    ...lib,
  );
  const auto = make(
    'select',
    {
      id: 'set-auto',
      onchange: e => {
        remind('auto', e.target.selectedIndex);
        if (mem.us.auto) for (const x of live()) if (!local.has(x.k)) dl(x, true);
      },
    },
    new Option('Ask me first'),
    new Option('Download it too'),
  );
  auto.selectedIndex = mem.us?.auto ? 1 : 0;
  const seat = make(
    'select',
    {
      id: 'set-seat',
      onchange: e => {
        remind('seat', e.target.selectedIndex);
        send({ t: 'seat', x: 1 - e.target.selectedIndex });
        drawHome();
      },
    },
    new Option('Left'),
    new Option('Right'),
  );
  seat.selectedIndex = mem.us?.seat ? 1 : 0;
  const us = [
    make('h3', { textContent: 'The two of you' }),
    make(
      'label',
      {},
      make('span', { textContent: 'Your name' }),
      make('small', { textContent: 'What your partner sees.' }),
      make('input', {
        type: 'text',
        id: 'set-name',
        maxLength: 20,
        value: myName,
        onchange: e => {
          const x = e.target.value.trim();
          if (x) {
            myName = x;
            remind('name', x);
            sendInfo();
            drawHome();
          }
        },
      }),
    ),
    make(
      'div',
      { className: 'us' },
      make('span', { textContent: `Room code: ${pretty(room)}` }),
      make('small', { textContent: 'Needed only when one of you sets up a new device.' }),
      make('button', { type: 'button', textContent: 'Copy', onclick: copyCode }),
    ),
    make(
      'label',
      {},
      make('span', { textContent: 'Your seat' }),
      make('small', { textContent: 'Where you sit in the picture on the home screen.' }),
      seat,
    ),
    make(
      'label',
      {},
      make('span', { textContent: `When ${them.name} adds a movie` }),
      make('small', { textContent: '“Ask me first” is safer on mobile data.' }),
      auto,
    ),
    make(
      'div',
      { className: 'us' },
      make('span', { textContent: 'Leave this room' }),
      make('small', { textContent: 'To start over with a new code. Your movies and history stay.' }),
      make('button', {
        type: 'button',
        textContent: 'Leave',
        onclick: e => {
          if (e.target.dataset.sure) return leave();
          e.target.dataset.sure = 1;
          e.target.textContent = 'Tap again to leave';
        },
      }),
    ),
  ];
  $('setl').replaceChildren(...(room ? us : []), make('h3', { textContent: 'Playback on this device' }), pre, ...rows);
  $('setl').scrollTop = top;
}
async function post(where, x = {}) {
  try {
    cfg = await (
      await fetch(where, { method: 'POST', body: JSON.stringify(x), headers: { 'x-movie-date': '1' } })
    ).json();
    drawSettings();
  } catch {
    toast('Couldn’t save. Check that the Movie Date program is still running.');
  }
}
async function save(x) {
  const was = cfg,
    id = document.activeElement?.id;
  await post('settings', x);
  if (id) $(id)?.focus();
  // Conversion changes need the movie reopened at the same spot.
  if (
    torrent?.info &&
    ready &&
    (was.always !== cfg.always ||
      (!torrent.direct && torrent.converting && (was.size !== cfg.size || was.speed !== cfg.speed)))
  ) {
    feed?.abort();
    loading('Applying settings…');
    load();
  }
}
$('setb').onclick = async () => {
  try {
    cfg = await (await fetch('settings')).json();
  } catch {}
  drawSettings();
  $('set').showModal();
  $('setl').scrollTop = 0;
};
$('set').onclick = e => {
  if (e.target === $('set')) $('set').close();
};
