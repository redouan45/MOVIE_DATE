/* ---------- settings: kept by the program on this device, so each of you can have your own ---------- */
const speed = n => (n >= 1000 ? `${n / 1000} MB/s` : `${n} KB/s`);
let route = ''; // how the two devices are connected
const how = async c => {
  const relay = await relayed(c);
  if (relay === null) return `Connected to ${them.name}.`;
  return relay ? `Connected to ${them.name} through a relay.` : `Connected directly to ${them.name}.`;
};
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
    'stay',
    'Unfinished movies',
    'Stay on this device, so you can carry on without downloading them again. The oldest go first if space runs low.',
    [0, 7, 30],
    n => (n ? `Keep ${n} days` : 'Delete on closing'),
  ],
  [
    'save',
    'Finished movies',
    'Keep movies you watched as normal files. Downloads for later are always kept.',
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
    'saver',
    'Data saver',
    'Loads about 5 minutes ahead instead of the whole movie, shares back very little, and makes downloads for later wait.',
    [0, 1, 2],
    n => ['Off', 'On mobile data', 'Always'][n],
  ],
  [
    'conns',
    'Connections',
    'More can find the movie faster. Fewer is easier on weak routers, phones and TVs.',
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
const preset = k => {
  const { stay, save, saver, always } = cfg; // your own choices, whatever the preset
  return { ...cfg.defaults, ...PRE[k], stay, save, saver, always };
};
// A computer can't tell when it's using a phone's hotspot, so there the data saver is only on or off.
const choices = (k, list) => (k === 'saver' && !cfg.phone ? [0, 2] : list);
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
          make('span', { textContent: name }),
          make('small', { textContent: hint }),
          make(
            'select',
            { id: 'set-' + k, onchange: e => save({ [k]: choices(k, list)[e.target.selectedIndex] }) },
            ...choices(k, list).map(n => new Option(show(n), n, false, cfg[k] === n)),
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
          make('small', { textContent: cfg.movable ? folderName(cfg.library) : cfg.library }),
          tv
            ? ''
            : cfg.movable
              ? make('button', { type: 'button', textContent: 'Change folder', onclick: () => phone?.pickFolder() })
              : make('button', {
                  type: 'button',
                  textContent: 'Open folder',
                  onclick: () => tellEngine('library').catch(() => {}),
                }),
        ),
        ...(cfg.movable && cfg.moved
          ? [
              make(
                'div',
                { className: 'us' },
                make('span', { textContent: 'Use the usual folder again' }),
                make('small', { textContent: cfg.missing ? NOFOLDER() : 'Your saved movies move back to it.' }),
                make('button', { type: 'button', textContent: 'Use it', onclick: () => moveTo('') }),
              ),
            ]
          : []),
      ]
    : [];
  const disk = make(
    'div',
    { id: 'disk' },
    make('p', {
      textContent: `Movies in use: ${cfg.used ? gb(cfg.used) : 'none'}.${cfg.free ? ` Free space: ${gb(cfg.free)}.` : ''}`,
    }),
    make('button', {
      type: 'button',
      id: 'wipe',
      textContent: tv ? 'Clear storage' : 'Clear cache',
      onclick: () => post('clear'),
    }),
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
        sit(e.target.selectedIndex, Date.now());
        send({ t: 'seat', x: 1 - e.target.selectedIndex, at: Date.now() });
        drawHome();
      },
    },
    new Option('Left'),
    new Option('Right'),
  );
  seat.selectedIndex = mem.us?.seat ? 1 : 0;
  const us = [
    make('h3', { textContent: 'The two of you' }),
    make('p', { textContent: route }),
    make(
      'label',
      {},
      make('span', { textContent: 'Your name' }),
      make('small', { textContent: 'What your partner sees. Use the same name on all your devices.' }),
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
      make('small', { textContent: 'For setting up another device, like your phone and your laptop.' }),
      make('button', { type: 'button', textContent: 'Copy', onclick: copyCode }),
    ),
    make(
      'label',
      {},
      make('span', { textContent: 'Your seat' }),
      make('small', { textContent: 'Where you sit in the picture on the home screen.' }),
      seat,
    ),
    tv
      ? ''
      : make(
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
          e.target.textContent = `${tv ? 'Press' : 'Tap'} again to leave`;
        },
      }),
    ),
  ];
  const ended = tv && window.MovieDatePhone?.ended?.(); // apps on a TV just disappear, so say why
  const about = [
    make('h3', { textContent: 'This app' }),
    make(
      'div',
      { className: 'us' },
      make('span', { textContent: `Movie Date ${upd.version || ''}` }),
      make('small', { textContent: 'It looks for new versions once a day.' }),
      make('button', { type: 'button', textContent: 'Check now', onclick: checkUpdate }),
    ),
    ...(chip?.last
      ? [
          make(
            'div',
            { className: 'us' },
            make('span', { textContent: 'The last movie' }),
            make('small', { id: 'set-last', textContent: chip.last }),
          ),
        ]
      : []),
    ...(ended
      ? [
          make(
            'div',
            { className: 'us' },
            make('span', { textContent: 'The last time it closed by itself' }),
            make('small', { id: 'set-ended', textContent: ended }),
          ),
        ]
      : []),
  ];
  $('setl').replaceChildren(
    ...(room ? us : []),
    ...addonRows(),
    addonBox(drawSettings),
    // A TV chooses everything about playing by itself.
    ...(tv
      ? [
          make('h3', { textContent: 'Storage' }),
          make('p', {
            textContent: `A movie uses up to ${gb(cfg.cache * 1e6)} while you watch it, and is deleted when you close it.`,
          }),
          disk,
        ]
      : [make('h3', { textContent: 'Playback on this device' }), pre, ...rows]),
    ...about,
  );
  $('setl').scrollTop = top;
}
// ---- phone: the folder for finished movies
const folderName = dir => dir.replace(/^\/storage\/emulated\/0\//, '').replace(/\//g, ' > ');
const NOFOLDER = () =>
  `“${folderName(cfg.missing)}” can’t be used right now, so new movies go to ${folderName(cfg.library)}.`;
async function moveTo(dir) {
  toast('Moving your movies…');
  try {
    const r = await tellEngine('place', JSON.stringify({ dir })),
      x = await r.json();
    if (!r.ok) throw Error(x.error);
    cfg = x;
    drawSettings();
    toast(`Movies are now kept in ${folderName(cfg.library)}`);
    took(await (await fetch('ready')).json());
  } catch (e) {
    toast(e.message || 'That didn’t work.');
  }
}
// The phone answers with the folder you picked, or with nothing if it can't be used.
window.phoneFolder = dir => (dir ? moveTo(dir) : toast('Choose a folder in the phone’s own storage.'));
async function post(where, x = {}) {
  try {
    cfg = await (await tellEngine(where, JSON.stringify(x))).json();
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
  route = conn?.open ? await how(conn) : '';
  drawSettings();
  $('set').showModal();
  $('setl').scrollTop = 0;
};
$('set').onclick = e => {
  if (e.target === $('set')) $('set').close();
};
