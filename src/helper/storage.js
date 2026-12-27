// ---------- storage: one file per piece, so parts of the movie can be dropped again
class Store {
  constructor(size, o) {
    this.chunkLength = size;
    this.total = o.length;
    this.files = o.files;
    this.hash = o.torrent.infoHash;
    this.dir = path.join(DIR, o.torrent.infoHash);
    fs.mkdirSync(this.dir, { recursive: true });
  }
  at(i) {
    return path.join(this.dir, String(i));
  }
  put(i, buf, cb = () => {}) {
    fs.writeFile(this.at(i), buf, cb);
  }
  get(i, o, cb) {
    if (typeof o === 'function') {
      cb = o;
      o = null;
    }
    const other = e =>
      LIB && e.code === 'ENOENT'
        ? this.fromFiles(i, (o && o.offset) || 0, o && o.length).then(b => cb(null, b), cb)
        : cb(e);
    if (!o || o.offset === undefined) return fs.readFile(this.at(i), (e, b) => (e ? other(e) : cb(null, b)));
    fs.open(this.at(i), 'r', (e, fd) => {
      if (e) return other(e);
      const b = Buffer.allocUnsafe(o.length);
      fs.read(fd, b, 0, o.length, o.offset, (e, n) =>
        fs.close(fd, () => (e || n !== o.length ? cb(e || Error('Short piece')) : cb(null, b))),
      );
    });
  }
  async fromFiles(i, a, n) {
    // the same bytes, out of finished movies
    const from = i * this.chunkLength + a,
      to = n == null ? Math.min(this.total, (i + 1) * this.chunkLength) : from + n,
      buf = Buffer.allocUnsafe(to - from);
    let got = 0;
    for (let k = 0; k < this.files.length; k++) {
      const f = this.files[k],
        s = Math.max(from, f.offset),
        z = Math.min(to, f.offset + f.length);
      if (s >= z) continue;
      const e = saved(this.hash, k);
      if (!e) break;
      let done = false;
      for (const x of e.done ? [true] : [false, true]) {
        let fh;
        try {
          fh = await fs.promises.open(savedAt(e, x), 'r');
          done = (await fh.read(buf, s - from, z - s, s - f.offset)).bytesRead === z - s;
        } catch {
        } finally {
          if (fh) await fh.close();
        }
        if (done) break;
      }
      if (!done) break;
      got += z - s;
    }
    if (got !== to - from) throw Error('Piece not here');
    return buf;
  }
  del(i) {
    fs.unlink(this.at(i), () => {});
  }
  close(cb = () => {}) {
    process.nextTick(cb, null);
  }
  destroy(cb = () => {}) {
    fs.rm(this.dir, { recursive: true, force: true }, cb);
  }
}
