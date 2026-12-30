// ---------- your own stickers: turns a GIF or video into small frames for the page, and keeps the finished ones as PNG files
const zlib = require('zlib');
const STICKERS = path.join(path.dirname(HOME), 'stickers'),
  SOURCE = path.join(SHARED, 'sticker'),
  SIDE = 216, // the longest side, in pixels
  RATE = 12, // pictures per second
  LONGEST = 3, // seconds
  STICKER = /^[a-f0-9]{32}$/,
  HEAVIEST = 520e3;
const stickerFile = id => path.join(STICKERS, id + '.png');
const stickerId = data => crypto.createHash('sha256').update(data).digest('hex').slice(0, 32);

function ffmpeg(args, most) {
  return new Promise((ok, no) => {
    if (!FF) return no(Error('ffmpeg is missing on this device.'));
    const p = spawn(FF, ['-hide_banner', '-protocol_whitelist', 'file,pipe', ...args], { windowsHide: true });
    const out = [];
    let n = 0,
      said = '';
    const timer = setTimeout(() => p.kill(), 40e3);
    p.stdout.on('data', d => ((n += d.length) > most ? p.kill() : out.push(d)));
    p.stderr.on('data', d => (said = (said + d).slice(-2e4)));
    p.on('error', no);
    p.on('close', () => {
      clearTimeout(timer);
      ok({ data: Buffer.concat(out), said });
    });
  });
}
// Keeps the chosen file until the next one is chosen, and says how long it is.
async function readSource(req) {
  fs.mkdirSync(SHARED, { recursive: true });
  const to = fs.createWriteStream(SOURCE);
  let n = 0;
  try {
    for await (const c of req) {
      if ((n += c.length) > 60e6) throw Object.assign(Error('That file is over 60 MB.'), { status: 413 });
      if (!to.write(c)) await new Promise((ok, no) => to.once('drain', ok).once('error', no));
    }
  } finally {
    await new Promise(ok => to.on('error', ok).end(ok));
  }
  const { said } = await ffmpeg(['-i', SOURCE], 0),
    d = /Duration: (\d+):(\d+):([\d.]+)/.exec(said);
  if (!/Stream #0.*: Video: /.test(said)) throw Error('This file can’t be read as a picture or video.');
  return { dur: d ? d[1] * 3600 + d[2] * 60 + +d[3] : 0, gif: /Input #0, (gif|apng)/.test(said) };
}
// The pictures of one part, one after the other as plain pixels, each in the middle of a see-through square.
async function framesOf(at, len, gif) {
  const from = ['-ss', String(at)],
    box = `${SIDE}:${SIDE}`;
  const { data } = await ffmpeg(
    [
      ...(gif ? ['-i', SOURCE, ...from] : [...from, '-i', SOURCE]), // a GIF has to be read from its beginning
      ...[
        '-t',
        String(len),
        '-map',
        '0:v:0',
        '-frames:v',
        String(RATE * LONGEST),
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
      ],
      '-vf',
      `fps=${RATE},scale=${box}:force_original_aspect_ratio=decrease:flags=area,format=rgba,pad=${box}:-1:-1:color=black@0`,
      '-',
    ],
    SIDE * SIDE * 4 * RATE * LONGEST,
  );
  if (!data.length) throw Error('There’s no picture in this part.');
  return data;
}

// Plain pixels to a PNG with at most 256 colours, which is a quarter of the size of an ordinary one.
function paletted(px, w, h) {
  const key = i => ((px[i] >> 3) << 13) | ((px[i + 1] >> 3) << 8) | ((px[i + 2] >> 3) << 3) | (px[i + 3] >> 5),
    slot = new Int32Array(1 << 18).fill(-1),
    all = []; // [red, green, blue, alpha, how many]
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 12) px[i] = px[i + 1] = px[i + 2] = px[i + 3] = 0;
    const k = key(i);
    if (slot[k] < 0) slot[k] = all.push([0, 0, 0, 0, 0, k]) - 1;
    const e = all[slot[k]];
    for (let c = 0; c < 4; c++) e[c] += px[i + c];
    e[4]++;
  }
  for (const e of all) for (let c = 0; c < 4; c++) e[c] /= e[4];
  const measure = list => {
    const n = list.reduce((s, e) => s + e[4], 0),
      mid = [0, 1, 2, 3].map(c => list.reduce((s, e) => s + e[c] * e[4], 0) / n),
      off = mid.map((m, c) => list.reduce((s, e) => s + (e[c] - m) ** 2 * e[4], 0)),
      by = off.indexOf(Math.max(...off));
    return { list, mid, by, off: list.length > 1 ? off[by] : 0 };
  };
  // The group of colours that differs the most is split at its average, until there are 255. See-through stays exact.
  const clear = all.filter(e => e[3] < 1),
    groups = [measure(all.filter(e => e[3] >= 1))];
  while (groups.length < 255) {
    const g = groups.reduce((a, b) => (b.off > a.off ? b : a));
    if (!(g.off > 0)) break;
    const low = g.list.filter(e => e[g.by] <= g.mid[g.by]),
      high = g.list.filter(e => e[g.by] > g.mid[g.by]);
    if (!low.length || !high.length) {
      g.off = 0;
      continue;
    }
    groups.splice(groups.indexOf(g), 1, measure(low), measure(high));
  }
  const colours = Buffer.alloc((groups.length + 1) * 3),
    alphas = Buffer.alloc(groups.length + 1);
  for (const e of clear) slot[e[5]] = 0;
  groups.forEach((g, n) => {
    if (!g.list.length) return;
    for (let c = 0; c < 3; c++) colours[(n + 1) * 3 + c] = Math.round(g.mid[c]);
    alphas[n + 1] = g.mid[3] > 250 ? 255 : Math.round(g.mid[3]);
    for (const e of g.list) slot[e[5]] = n + 1;
  });
  const lines = Buffer.alloc((w + 1) * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) lines[y * (w + 1) + 1 + x] = slot[key(i)];
  const chunk = (name, data) => {
    const b = Buffer.alloc(data.length + 12);
    b.writeUInt32BE(data.length);
    b.write(name, 4, 'latin1');
    data.copy(b, 8);
    b.writeUInt32BE(crc(b.subarray(4, -4)), data.length + 8);
    return b;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  head.set([8, 3], 8);
  return Buffer.concat([
    PNG,
    chunk('IHDR', head),
    chunk('PLTE', colours),
    chunk('tRNS', alphas),
    chunk('IDAT', zlib.deflateSync(lines, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const PNG = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1');
const CRCS = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crc(data) {
  let c = -1;
  for (const x of data) c = CRCS[(c ^ x) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

function saveSticker(data) {
  const id = stickerId(data);
  fs.mkdirSync(STICKERS, { recursive: true });
  fs.writeFileSync(stickerFile(id) + '.new', data);
  fs.renameSync(stickerFile(id) + '.new', stickerFile(id));
  return id;
}
// From the page: all pictures in one, as plain pixels. Too heavy ones aren't kept; the page then tries a smaller size.
function makeSticker(px, w, h) {
  if (!(w > 0 && h > 0 && w * h * 4 === px.length)) throw Error('Bad picture.');
  const data = paletted(px, w, h);
  return data.length > HEAVIEST ? { size: data.length } : { size: data.length, id: saveSticker(data) };
}
// From the other person: only what it claims to be.
function takeSticker(id, data) {
  const good =
    data.length <= HEAVIEST &&
    stickerId(data) === id &&
    data.length > 60 &&
    data.subarray(0, 8).equals(PNG) &&
    data.readUInt32BE(16) <= 1600 &&
    data.readUInt32BE(20) <= 1600;
  if (!good) throw Error('This sticker arrived damaged.');
  saveSticker(data);
}
const haveStickers = () => {
  try {
    return fs
      .readdirSync(STICKERS)
      .filter(n => /^[a-f0-9]{32}\.png$/.test(n))
      .map(n => n.slice(0, 32));
  } catch {
    return [];
  }
};
const dropStickers = list => {
  for (const x of list) if (x && x.gone && STICKER.test(x.id)) fs.rm(stickerFile(x.id), { force: true }, () => {});
};
async function stickers(req, res, what, q, fromPage) {
  if (!what) return end(res, 200, { have: haveStickers() });
  if (STICKER.test(what) && req.method === 'GET') {
    if (!fs.existsSync(stickerFile(what))) return end(res, 404);
    const same = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'max-age=31536000, immutable' };
    res.writeHead(200, { 'Content-Type': 'image/png', ...same });
    return fs
      .createReadStream(stickerFile(what))
      .on('error', () => res.destroy())
      .pipe(res);
  }
  if (!fromPage) return end(res, 404);
  if (STICKER.test(what)) {
    takeSticker(what, await readBody(req, HEAVIEST));
    return end(res, 200);
  }
  if (what === 'read') return end(res, 200, await readSource(req));
  if (what === 'frames') {
    const at = Math.max(0, +q.get('at') || 0),
      len = Math.min(LONGEST, Math.max(0.1, +q.get('len') || LONGEST));
    const data = await framesOf(at, len, q.get('gif') === 'true');
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
    return res.end(data);
  }
  if (what === 'make') return end(res, 200, makeSticker(await readBody(req, 8e6), +q.get('w'), +q.get('h')));
  end(res, 404);
}
