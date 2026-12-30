/* ---------- taking the background off a sticker: plain colours, green screens, and backgrounds that stand still ---------- */
// Pictures are {w, h, list}, where list holds the plain pixels (red, green, blue, alpha) of each one.
// Brightness counts less than colour, so soft shadows go with the background.
const apart2 = (r, g, b, R, G, B) => {
  const y = 0.3 * (r - R) + 0.59 * (g - G) + 0.11 * (b - B),
    u = b - B - y,
    w = r - R - y;
  return y * y * 0.6 + (u * u + w * w) * 1.1;
};
function backdrop({ w, h, list }) {
  // The colours along the edges. The bottom one doesn't count, because that's where someone usually stands.
  const bins = new Map();
  let all = 0;
  const look = (px, x, y) => {
    const i = (y * w + x) * 4;
    if (px[i + 3] < 128) return;
    all++;
    const k = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4);
    const b = bins.get(k) || [0, 0, 0, 0];
    for (let c = 0; c < 3; c++) b[c] += px[i + c];
    b[3]++;
    bins.set(k, b);
  };
  const top = Math.round(h * 0.8);
  for (const px of list) {
    for (let x = 0; x < w; x++) for (const y of [1, 3]) if (y < h) look(px, x, y);
    for (let y = 0; y < top; y++) for (const x of [1, 3, w - 2, w - 4]) if (x >= 0 && x < w) look(px, x, y);
  }
  const found = [...bins.values()].map(b => [b[0] / b[3], b[1] / b[3], b[2] / b[3], b[3]]).sort((a, b) => b[3] - a[3]);
  const colours = [];
  let covered = 0;
  for (const f of found) {
    const near = colours.find(c => apart2(...f.slice(0, 3), ...c.slice(0, 3)) < 500);
    if (near) near[3] += f[3];
    else if (colours.length < 4) colours.push([...f]);
  }
  const kept = colours.filter(c => c[3] > all * 0.08);
  for (const c of kept) covered += c[3];
  const opaque = all / (list.length * 2 * w + list.length * 4 * top);
  // Several flat colours next to each other are fine, but not a pattern: neighbours along the edge must look alike.
  let rough = 0,
    pairs = 0;
  for (const px of list)
    for (let y = 1; y < top; y++)
      for (const x of [1, w - 2]) {
        const i = (y * w + x) * 4,
          j = i - w * 4;
        rough += Math.sqrt(apart2(px[i], px[i + 1], px[i + 2], px[j], px[j + 1], px[j + 2]));
        pairs++;
      }
  const still = list.length > 5 ? behind({ w, h, list }) : null;
  return {
    colours: kept,
    plain: all ? covered / all : 0,
    one: all ? (colours[0]?.[3] || 0) / all : 0, // how much the first colour covers by itself
    rough: rough / (pairs || 1),
    clear: opaque < 0.6,
    still,
  };
}
// The picture behind someone who moves in front of it. Where nothing ever changes near the edges, that's the background.
// From there inwards, each spot takes the look it has had at some moment that fits its neighbours best. Spots where
// nothing fits were never uncovered. Only moments when a neighbour is uncovered too count. calm: how much of the edge stands still.
function behind({ w, h, list }) {
  const n = w * h,
    pick = list.filter((_, i) => i % Math.ceil(list.length / 18) === 0),
    plate = new Float32Array(n * 3),
    known = new Uint8Array(n),
    row = new Uint8Array(pick.length);
  let edge = 0;
  const quiet = new Uint8Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const mid = [0, 1, 2].map(c => {
      for (let k = 0; k < pick.length; k++) row[k] = pick[k][i + c];
      return row.slice().sort()[pick.length >> 1];
    });
    const off = pick.map(px => apart2(px[i], px[i + 1], px[i + 2], ...mid)).sort((a, b) => a - b);
    if (off[off.length - 2] < 150) quiet[p] = 1;
    plate.set(mid, p * 3);
  }
  let line = [];
  const learn = p => {
    known[p] = 1;
    line.push(p);
  };
  for (let x = 0; x < w; x++) for (const p of [x, (h - 1) * w + x]) if (quiet[p] && !known[p]) (learn(p), edge++);
  for (let y = 1; y < h - 1; y++) for (const p of [y * w, y * w + w - 1]) if (quiet[p] && !known[p]) (learn(p), edge++);
  const around = p => [p % w ? p - 1 : -1, p % w < w - 1 ? p + 1 : -1, p - w, p + w].filter(q => q >= 0 && q < n);
  for (let k = 0; k < line.length; k++)
    for (const q of around(line[k])) {
      if (known[q] || !quiet[q]) continue;
      const a = line[k] * 3,
        b = q * 3;
      if (apart2(plate[a], plate[a + 1], plate[a + 2], plate[b], plate[b + 1], plate[b + 2]) < 900) learn(q);
    }
  const tried = new Uint8Array(n);
  while (line.length) {
    const next = new Set();
    for (const p of line) for (const q of around(p)) if (!known[q] && tried[q] < 4) next.add(q);
    const got = [];
    for (const q of next) {
      tried[q]++;
      const sum = [0, 0, 0];
      let of = 0;
      for (let y = Math.max(0, ((q / w) | 0) - 3); y <= Math.min(h - 1, ((q / w) | 0) + 3); y++)
        for (let x = Math.max(0, (q % w) - 3); x <= Math.min(w - 1, (q % w) + 3); x++) {
          const o = y * w + x;
          if (known[o] !== 1) continue;
          for (let c = 0; c < 3; c++) sum[c] += plate[o * 3 + c];
          of++;
        }
      let best = 1e9,
        from = null;
      const sides = around(q).filter(o => known[o] === 1);
      for (const px of pick) {
        const open = o =>
          apart2(px[o * 4], px[o * 4 + 1], px[o * 4 + 2], plate[o * 3], plate[o * 3 + 1], plate[o * 3 + 2]) < 90;
        if (!sides.some(open)) continue;
        const d = apart2(px[q * 4], px[q * 4 + 1], px[q * 4 + 2], sum[0] / of, sum[1] / of, sum[2] / of);
        if (d < best) ((best = d), (from = px));
      }
      if (best < 120) got.push([q, from]);
    }
    for (const [q, px] of got) {
      known[q] = 1;
      for (let c = 0; c < 3; c++) plate[q * 3 + c] = px[q * 4 + c];
    }
    line = got.map(x => x[0]);
  }
  return { plate, known, calm: edge / (2 * w + 2 * h - 4) };
}
// Which of the two ways suits it: 'colour', 'still', or '' when neither does.
const wayFor = back =>
  back.one > 0.7 || (back.plain > 0.7 && back.rough < 1.2)
    ? 'colour'
    : back.still?.calm > 0.7
      ? 'still'
      : back.plain > 0.7
        ? 'colour'
        : '';
// Where someone happens to match the background, it eats its way in through a narrow gap. So only what a disc of this size can
// reach from the edges counts, and what's right next to that.
function unleak(gone, dist, near, w, h) {
  const n = w * h,
    R = Math.round(Math.min(w, h) / 40),
    room = new Uint8Array(n); // how far to the nearest thing that stays, up to R
  const pad = new Int32Array((w + 1) * (h + 1));
  const count = (map, r, p) => {
    const x = p % w,
      y = (p / w) | 0,
      a = Math.max(0, x - r),
      b = Math.min(w, x + r + 1),
      c = Math.max(0, y - r) * (w + 1),
      d = Math.min(h, y + r + 1) * (w + 1);
    return pad[d + b] - pad[c + b] - pad[d + a] + pad[c + a];
  };
  const sum = test => {
    for (let y = 0; y < h; y++)
      for (let x = 0, line = 0; x < w; x++) {
        line += test(y * w + x);
        pad[(y + 1) * (w + 1) + x + 1] = pad[y * (w + 1) + x + 1] + line;
      }
  };
  sum(p => (gone[p] ? 0 : 1));
  for (let p = 0; p < n; p++) room[p] = gone[p] && !count(gone, R, p) ? 1 : 0;
  const reached = new Uint8Array(n),
    line = [];
  const add = p => {
    if (room[p] && !reached[p]) {
      reached[p] = 1;
      line.push(p);
    }
  };
  for (let x = 0; x < w; x++) (add(x), add((h - 1) * w + x));
  for (let y = 0; y < h; y++) (add(y * w), add(y * w + w - 1));
  for (let k = 0; k < line.length; k++) {
    const p = line[k],
      x = p % w;
    if (x) add(p - 1);
    if (x < w - 1) add(p + 1);
    if (p >= w) add(p - w);
    if (p < n - w) add(p + w);
  }
  sum(p => reached[p]);
  for (let p = 0; p < n; p++) if (gone[p] && !count(reached, R + 1, p)) gone[p] = 0;
}
// strength: 0 to 1. Gives new pictures, and how much of them is left.
function cutOut({ w, h, list }, back, strength, way) {
  const near = (12 + strength * 62) ** 2,
    far = near * 2.6,
    plain = way !== 'still' || !back.still,
    main = back.colours[0] || [0, 0, 0],
    vivid = Math.max(...main.slice(0, 3)) - Math.min(...main.slice(0, 3)) > 70 && plain,
    n = w * h,
    queue = new Int32Array(n),
    dist = new Float32Array(n);
  let left = 0,
    seen = 0;
  const cut = list.map(px => {
    const out = new Uint8ClampedArray(px),
      gone = new Uint8Array(n);
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      let d = 1e9;
      if (px[i + 3] < 128) d = 0;
      else if (plain) {
        for (const c of back.colours) d = Math.min(d, apart2(px[i], px[i + 1], px[i + 2], c[0], c[1], c[2]));
        seen++;
      } else {
        const { plate, known } = back.still,
          j = p * 3;
        if (known[p]) d = apart2(px[i], px[i + 1], px[i + 2], plate[j], plate[j + 1], plate[j + 2]) * 2;
        seen++;
      }
      dist[p] = d;
    }
    // From the edges inwards, through everything that looks like the background. Slow changes, like a shadow, may differ more.
    let a = 0,
      z = 0;
    const add = p => {
      gone[p] = 1;
      queue[z++] = p;
    };
    const start = p => {
      if (!gone[p] && dist[p] < near) add(p);
    };
    for (let x = 0; x < w; x++) (start(x), start((h - 1) * w + x));
    for (let y = 0; y < h; y++) (start(y * w), start(y * w + w - 1));
    if (vivid) for (let p = 0; p < n; p++) if (dist[p] < near * 0.6) start(p); // a green screen also shows between arms
    while (a < z) {
      const p = queue[a++],
        x = p % w;
      for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q < 0 || q >= n || gone[q]) continue;
        if (dist[q] < near) add(q);
        else if (plain && dist[q] < far) {
          const i = p * 4,
            j = q * 4;
          if (apart2(px[i], px[i + 1], px[i + 2], px[j], px[j + 1], px[j + 2]) < 30) add(q);
        }
      }
    }
    if (!plain) unleak(gone, dist, near, w, h);
    // Loose specks go too
    const part = new Int32Array(n),
      sizes = [0];
    for (let s = 0; s < n; s++) {
      if (gone[s] || part[s]) continue;
      a = z = 0;
      const id = sizes.length;
      part[s] = id;
      queue[z++] = s;
      while (a < z) {
        const p = queue[a++],
          x = p % w;
        for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
          if (q >= 0 && q < n && !gone[q] && !part[q]) {
            part[q] = id;
            queue[z++] = q;
          }
      }
      sizes.push(z);
    }
    const small = Math.max(...sizes) * 0.04;
    for (let p = 0; p < n; p++) if (!gone[p] && sizes[part[p]] < small) gone[p] = 1;
    // A soft edge, half a pixel inwards, without the background's colour on it
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      if (gone[p]) {
        out[i + 3] = 0;
        continue;
      }
      const x = p % w;
      let sum = 0,
        of = 0;
      for (let dy = -w; dy <= w; dy += w)
        for (let dx = -1; dx <= 1; dx++) {
          const q = p + dy + dx;
          if (q < 0 || q >= n || x + dx < 0 || x + dx >= w) continue;
          of++;
          sum += 1 - gone[q];
        }
      const solid = sum / of;
      out[i + 3] = Math.min(px[i + 3], Math.max(0, Math.min(1, (solid - 0.3) / 0.6)) * 255);
      left++;
      if (vivid) {
        const c = main[1] >= main[0] && main[1] >= main[2] ? 1 : main[2] >= main[0] ? 2 : -1;
        if (c > 0) out[i + c] = Math.min(out[i + c], Math.max(out[i], out[i + (3 - c)]) + 6);
      }
    }
    return out;
  });
  return { w, h, list: cut, left: seen ? left / seen : 0 };
}
// Only the part of the pictures where there's ever something to see.
function trimmed({ w, h, list }) {
  let x0 = w,
    x1 = -1,
    y0 = h,
    y1 = -1;
  for (const px of list)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (px[(y * w + x) * 4 + 3] > 20) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
  if (x1 < 0) return { w, h, list };
  const W = x1 - x0 + 1,
    H = y1 - y0 + 1;
  const crop = px => {
    const out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      const from = ((y + y0) * w + x0) * 4;
      out.set(px.subarray(from, from + W * 4), y * W * 4);
    }
    return out;
  };
  return { w: W, h: H, list: list.map(crop) };
}
