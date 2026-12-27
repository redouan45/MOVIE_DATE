// ---------- finished movies, kept as normal files
// mem.lib: "torrent id-number" -> where the file is. Until it's done its name ends in .part and the pieces not copied yet are still separate.
function saved(h, i) {
  return LIB ? mem.lib[`${h}-${i}`] : undefined;
}
function savedAt(e, done = e.done) {
  return path.join(LIB, ...e.path.split('/')) + (done ? '' : '.part');
}
function savedOf(h) {
  return LIB
    ? Object.keys(mem.lib)
        .filter(k => k.startsWith(h + '-'))
        .map(k => +k.slice(41))
    : [];
}
function checkSaved() {
  // a file you deleted or moved yourself is forgotten, not downloaded again
  if (!LIB) return;
  let n = 0;
  for (const [k, e] of Object.entries(mem.lib))
    if (e.done && !fs.existsSync(savedAt(e))) {
      const h = k.slice(0, 40),
        d = mem.dl[h];
      delete mem.lib[k];
      if (d && !(d.files = d.files.filter(i => i !== +k.slice(41))).length) delete mem.dl[h];
      n++;
    }
  if (n) remember();
}
function tidyUp(file) {
  for (let d = path.dirname(file); d.length > LIB.length && d.startsWith(LIB); d = path.dirname(d))
    try {
      fs.rmdirSync(d);
    } catch {
      return;
    }
}
function unsave(h, i) {
  const e = saved(h, i);
  if (!e) return;
  for (const done of [true, false])
    try {
      fs.unlinkSync(savedAt(e, done));
    } catch (x) {
      if (x.code !== 'ENOENT') throw Error('That movie is open in another program. Close it there first.');
    }
  delete mem.lib[`${h}-${i}`];
  tidyUp(savedAt(e, true));
  remember();
}
const jobs = [];
let saving = false,
  later = 0;
// Notes everything needed, so the copy can finish even if the torrent is closed meanwhile.
function queueSave(me, i) {
  const t = me.t,
    f = t.files[i],
    k = `${me.hash}-${i}`;
  if (
    !LIB ||
    !f ||
    !VIDEO.test(f.name) ||
    f.progress < 1 ||
    (mem.lib[k] && mem.lib[k].done) ||
    jobs.some(j => j.k === k)
  )
    return;
  if (!mem.lib[k]) {
    const parts = String(f.path).split(/[\\/]/).filter(Boolean).map(safeName),
      used = new Set(Object.values(mem.lib).map(e => e.path.toLowerCase())),
      last = parts.pop(),
      ext = path.extname(last),
      stem = last.slice(0, last.length - ext.length);
    let p,
      n = 1;
    do p = [...parts, stem + (n > 1 ? ` (${n})` : '') + ext].join('/');
    while (n++ && (used.has(p.toLowerCase()) || fs.existsSync(path.join(LIB, ...p.split('/')))));
    mem.lib[k] = {
      path: p,
      size: f.length,
      done: false,
      uri: me.uri,
      i,
      title: t.name,
      name: f.name,
      many: t.files.filter(f => VIDEO.test(f.name)).length > 1,
      at: Date.now(),
    };
    remember();
  }
  jobs.push({ k, me, start: f.offset, size: f.length, piece: t.pieceLength, total: t.length, store: t.store.store });
}
async function saveFile({ k, start, size, piece, total, store }) {
  const e = mem.lib[k],
    part = savedAt(e, false),
    out = savedAt(e, true);
  if (!e || e.done) return;
  folder(path.dirname(out));
  if (!(fs.existsSync(out) && fs.statSync(out).size === size)) {
    let pos = 0;
    try {
      pos = Math.min(size, fs.statSync(part).size);
    } catch {
      fs.writeFileSync(part, '');
    }
    const fh = await fs.promises.open(part, 'r+');
    let spare = [],
      since = 0;
    const flush = async () => {
      await fh.datasync();
      for (const p of spare) store.del(p);
      spare = [];
      since = 0;
    }; // only delete a piece once its copy is safely on the disk
    try {
      while (pos < size) {
        if (mem.lib[k] !== e) return;
        const p = Math.floor((start + pos) / piece),
          a = start + pos - p * piece,
          len = Math.min(piece, total - p * piece),
          n = Math.min(len - a, size - pos);
        const buf = await new Promise((ok, no) =>
          store.get(p, { offset: a, length: n }, (e, b) => (e ? no(e) : ok(b))),
        );
        await fh.write(buf, 0, n, pos);
        pos += n;
        since += n;
        if (p * piece >= start && p * piece + len <= start + size) spare.push(p);
        if (since > 64e6) await flush();
      }
      await flush();
    } finally {
      await fh.close();
    }
    if (mem.lib[k] !== e) return fs.rmSync(part, { force: true });
    for (let n = 0; ; n++)
      try {
        fs.renameSync(part, out);
        break;
      } catch (x) {
        if (n > 20) throw x;
        await new Promise(ok => setTimeout(ok, 500));
      } // antivirus may be looking at it
  }
  e.done = true;
  e.mtime = fs.statSync(out).mtimeMs;
  remember();
  console.log('Saved', e.path);
}
async function keepSaved() {
  if (!LIB || saving || Date.now() < later) return;
  saving = true;
  try {
    for (const me of [...tors.values()])
      if (me.t && me.t.ready && !me.t.destroyed) {
        for (const i of savedOf(me.hash)) {
          const e = saved(me.hash, i);
          if (e && e.done && fs.existsSync(LIB) && !fs.existsSync(savedAt(e))) {
            delete mem.lib[`${me.hash}-${i}`];
            me.skip = i;
            remember();
            await plan(me.uri, i, false);
          }
        }
        for (const i of new Set([
          ...me.plan,
          ...savedOf(me.hash),
          ...(me === cur && set.save && me.skip !== me.sel ? [me.sel] : []),
        ]))
          if (i !== undefined) queueSave(me, i);
      }
    while (jobs.length) {
      const j = jobs[0];
      await saveFile(j);
      jobs.shift();
      if (j.me !== cur && !j.me.plan.size && tors.get(j.me.hash) === j.me && !jobs.some(x => x.me === j.me)) shut(j.me);
    }
  } catch (e) {
    console.log('Couldn’t save the movie file:', e.message);
    jobs.length = 0;
    later = Date.now() + 60e3;
    if (e.code === 'ENOSPC') trouble = 'This device is out of space, so a movie couldn’t be saved.';
  } finally {
    saving = false;
  }
}
setInterval(keepSaved, 3000);
// Opening a torrent normally re-reads everything. Files we finished and nobody changed since are trusted instead.
async function verify(t, hash) {
  const good = savedOf(hash)
    .filter(i => {
      const e = saved(hash, i);
      try {
        const x = fs.statSync(savedAt(e));
        return e.done && x.size === e.size && Math.abs(x.mtimeMs - e.mtime) < 2;
      } catch {
        return false;
      }
    })
    .map(i => t.files[i]);
  let next = 0;
  const size = t.pieceLength,
    n = t.pieces.length;
  await Promise.all(
    [1, 2, 3].map(async () => {
      while (next < n && !t.destroyed) {
        const p = next++,
          a = p * size,
          len = p === n - 1 ? t.lastPieceLength : size;
        if (good.some(f => a >= f.offset && a + len <= f.offset + f.length)) {
          t._markVerified(p);
          continue;
        }
        const b = await new Promise(ok => t.store.get(p, { offset: 0, length: len }, (e, b) => ok(e ? null : b)));
        if (b && !t.destroyed && crypto.createHash('sha1').update(b).digest('hex') === t._hashes[p]) t._markVerified(p);
      }
    }),
  );
}
