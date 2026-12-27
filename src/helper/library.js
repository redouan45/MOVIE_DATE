// ---------- finished movies, kept as normal files
// mem.lib: "torrent id-number" -> where the file is. Until it's done its name ends in .part and the pieces not copied yet are still separate.
function saved(h, i) {
  return LIB ? mem.lib[`${h}-${i}`] : undefined;
}
const rootOf = e => e.root || LIB; // a phone notes the folder, because you can choose another one
function savedAt(e, done = e.done) {
  return path.join(rootOf(e), ...e.path.split('/')) + (done ? '' : '.part');
}
function savedOf(h) {
  return LIB
    ? Object.keys(mem.lib)
        .filter(k => k.startsWith(h + '-'))
        .map(k => +k.slice(41))
    : [];
}
const isFolder = d => {
  try {
    return fs.statSync(d).isDirectory();
  } catch {
    return false;
  }
};
function checkSaved() {
  // A file you deleted or moved yourself is forgotten, not downloaded again. If the whole folder can't be reached, wait.
  if (!LIB) return;
  let n = 0;
  for (const [k, e] of Object.entries(mem.lib))
    if (e.done && isFolder(rootOf(e)) && !fs.existsSync(savedAt(e))) {
      const h = k.slice(0, 40),
        d = mem.dl[h];
      delete mem.lib[k];
      if (d && !(d.files = d.files.filter(i => i !== +k.slice(41))).length) delete mem.dl[h];
      n++;
    }
  if (n) remember();
}
function tidyUp(file, root) {
  for (let d = path.dirname(file); d.length > root.length && d.startsWith(root); d = path.dirname(d))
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
  tidyUp(savedAt(e, true), rootOf(e));
  remember();
}
// A name in the movies folder that nothing else has yet.
function freshPath(wanted) {
  const parts = wanted.split('/'),
    last = parts.pop(),
    ext = path.extname(last),
    stem = last.slice(0, last.length - ext.length),
    used = new Set(Object.values(mem.lib).map(e => (rootOf(e) === LIB ? e.path.toLowerCase() : '')));
  for (let n = 1; ; n++) {
    const p = [...parts, stem + (n > 1 ? ` (${n})` : '') + ext].join('/');
    if (!used.has(p.toLowerCase()) && !fs.existsSync(path.join(LIB, ...p.split('/')))) return p;
  }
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
    const wanted = String(f.path).split(/[\\/]/).filter(Boolean).map(safeName).join('/');
    mem.lib[k] = {
      path: freshPath(wanted),
      ...(PHONE && { root: LIB }),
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
// Phone: keep finished movies in another folder from now on, and move the ones already there. All of them move, or none.
const STORAGE = process.env.MOVIEDATE_STORAGE || '/storage/emulated/0';
async function choosePlace(dir) {
  dir = path.resolve(dir || PLACE);
  if (!PHONE || !PLACE) throw Error('The folder can’t be changed on this device.');
  if (dir !== PLACE && !dir.startsWith(STORAGE + '/')) throw Error('Choose a folder in the phone’s own storage.');
  if (!canWrite(dir)) throw Error('Android doesn’t let Movie Date save in that folder. Choose another one.');
  while (saving) await new Promise(ok => setTimeout(ok, 200)); // a movie is being saved: let it finish
  const was = LIB,
    moved = [];
  LIB = dir;
  try {
    for (const e of Object.values(mem.lib)) {
      if (rootOf(e) === dir) continue;
      const old = { path: e.path, root: rootOf(e) },
        from = savedAt(e),
        next = { path: freshPath(e.path), root: dir };
      if (fs.existsSync(from)) {
        const to = savedAt({ ...e, ...next });
        folder(path.dirname(to));
        fs.renameSync(from, to);
        moved.push({ e, old, from, to });
      } else if (!isFolder(old.root)) continue; // that folder can't be reached now: leave it as it is
      Object.assign(e, next);
    }
  } catch (x) {
    for (const { e, old, from, to } of moved.reverse()) {
      fs.renameSync(to, from);
      tidyUp(to, dir);
      Object.assign(e, old);
    }
    LIB = was;
    console.log('Couldn’t move the movies:', x.message);
    throw Error('A movie couldn’t be moved, so everything stays where it was.');
  }
  for (const { old, from } of moved) tidyUp(from, old.root);
  mem.place = dir === PLACE ? '' : dir;
  remember();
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
          if (e && e.done && isFolder(rootOf(e)) && !fs.existsSync(savedAt(e))) {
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
