// ---------- the local web server
const LINK = /^magnet:\?.*xt=urn:btih:([a-f0-9]{40}|[a-z2-7]{32})(&|$)/i;
const end = (res, code, o) => {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(o || {}));
};
async function readBody(req, most) {
  const parts = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > most) throw Object.assign(Error('That’s too large.'), { status: 413 });
    parts.push(c);
  }
  return Buffer.concat(parts);
}
const server = http.createServer(async (req, res) => {
  // Refuse other websites: wrong Host means DNS rebinding, missing header means a cross-site request.
  if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host)) return end(res, 403);
  if (req.headers['sec-fetch-site'] === 'cross-site' && req.url !== '/') return end(res, 403);
  const u = new URL(req.url, 'http://x'),
    [, a, b] = u.pathname.split('/'),
    fromPage = req.method === 'POST' && req.headers['x-movie-date'];
  try {
    if (a === '') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return fs.createReadStream(PAGE).pipe(res);
    }
    if (TRAY && a === 'quit' && fromPage) {
      end(res, 200);
      return quit(0);
    }
    if (TRAY && a === 'link' && req.headers['x-movie-date']) {
      if (req.method === 'GET') {
        const uri = clicked;
        clicked = '';
        return end(res, 200, { uri });
      }
      const s = String(await readBody(req, 2e4)).trim();
      if (!LINK.test(s)) return end(res, 400);
      clicked = s;
      return end(res, 200, { helper: 'movie-date' });
    }
    if (TRAY && !['hello', 'raw', 'sink'].includes(a)) awake();
    // Only one page at a time, also across different browsers and our own window: the newest one that asked is in front.
    if (a === 'here') {
      if (b) seen.set(b, Date.now());
      return end(res, 200, { front });
    }
    if (a === 'gone') {
      seen.delete(b);
      return end(res, 200);
    }
    if (a === 'claim' && fromPage) {
      const wait = [...seen].some(([k, t]) => k !== b && Date.now() - t < 5000);
      seen.clear();
      front = b || '';
      return end(res, 200, { wait });
    }
    if (a === 'hello') return end(res, 200, { helper: 'movie-date', version: VERSION, ffmpeg: !!FF });
    if (a === 'update' && (!b || fromPage)) {
      if (b === 'check') {
        update.error = '';
        await lookForUpdate().catch(() => (update.error = 'GitHub can’t be reached right now.'));
      }
      if (b === 'go') getUpdate();
      return end(res, 200, update);
    }
    if (a === 'stat') {
      const me = cur,
        t = me && me.t,
        f = t && t.ready && t.files[me.sel];
      return end(
        res,
        200,
        t
          ? {
              peers: t.numPeers,
              down: t.downloadSpeed,
              got: f ? f.progress : 0,
              used: t.pieceLength ? spare(me) : 0,
              limit: limit(me),
              data: t.received + t.uploaded,
              saver: lean(),
              rushed: me.rushed || 0,
              asked: me.asked || 0,
              ...(f && +u.searchParams.get('dur') > 0
                ? outlook(
                    me,
                    Math.max(0, +u.searchParams.get('at') || 0),
                    Math.max(0, +u.searchParams.get('ahead') || 0),
                    +u.searchParams.get('dur'),
                  )
                : {}),
            }
          : { trouble },
      );
    }
    if (a === 'looking') {
      const me = tors.get(b),
        t = me && me.t;
      return end(res, 200, { peers: t ? t.numPeers : 0, down: t ? t.downloadSpeed : 0 });
    }
    if (a === 'ready') return end(res, 200, { list: ready(), trouble, saved: shelf(), copying: jobs.length > 0 });
    if (a === 'done' && TV && fromPage) {
      done();
      return end(res, 200);
    }
    if (a === 'library' && LIB && fromPage) {
      reveal(null);
      return end(res, 200);
    }
    if (a === 'memory' && req.method === 'GET') return end(res, 200, mem);
    if (a === 'sink' && sinks.has(b) && req.method !== 'GET') {
      const s = sinks.get(b);
      for await (const c of req) s.out ? s.out.write(c) : s.early.push(c);
      s.over = true;
      if (s.out) s.out.end();
      return end(res, 200);
    }
    if (a === 'cues' && /^[A-Z0-9]{20}$/.test(b)) {
      const s = sink(b);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.flushHeaders();
      for (const c of s.early.splice(0)) res.write(c);
      if (s.over) return res.end();
      s.out = res;
      res.on('close', () => {
        if (s.out === res) s.out = null;
      });
      return;
    }
    if (a === 'stickers') return await stickers(req, res, b, u.searchParams, fromPage);
    if (a === 'raw') return raw(req, res, b);
    if (a === 'used' && flows.has(b)) {
      flows.get(b)(+u.searchParams.get('n') || 0);
      return end(res, 200);
    }
    if (a === 'mse') return await mse(req, res, b, u.searchParams);
    if (a === 'probe') return FF && (localFile(b) || find(b)) ? end(res, 200, await probe(b)) : end(res, 200, null);
    if (a === 'net' && fromPage) {
      onMobileData(JSON.parse(await readBody(req, 100)).metered === true);
      return end(res, 200);
    }
    if (a === 'place' && fromPage) {
      await choosePlace(JSON.parse(await readBody(req, 4e3)).dir);
      return end(res, 200, report());
    }
    if (a === 'settings' && req.method === 'GET') return end(res, 200, report());
    if ((a === 'settings' || a === 'clear') && fromPage) {
      const s = String(await readBody(req, 2e3));
      if (a === 'clear') {
        if (cur && cur.t && cur.t.ready) trim(cur, true);
        wipe(tors.keys(), true);
      } else change(JSON.parse(s));
      return end(res, 200, report());
    }
    if (a === 'got' && files.get(b) && files.get(b).done) {
      // pictures shown in the chat, and nothing else
      const f = files.get(b),
        type = PICS[f.name.split('.').pop().toLowerCase()];
      if (!type) return end(res, 404);
      res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
      return fs
        .createReadStream(f.path)
        .on('error', () => res.destroy())
        .pipe(res);
    }
    if (['take', 'put', 'drop', 'reveal'].includes(a) && fromPage && /^[a-z0-9]{12}$/.test(b)) {
      if (a === 'put') return end(res, 200, card(await store(req, b, +u.searchParams.get('at'))));
      if (a === 'drop') {
        forget(b);
        return end(res, 200);
      }
      if (a === 'reveal') {
        const f = files.get(b);
        if (f && f.done && !f.own) reveal(f);
        return end(res, 200);
      }
      const s = String(await readBody(req, 4e3));
      return end(res, 200, card(openFile(b, JSON.parse(s))));
    }
    if ((a === 'memory' || a === 'plan') && fromPage) {
      const x = JSON.parse(await readBody(req, 1e6));
      if (a === 'memory') {
        const gone = x.recent && mem.recent.some(r => !x.recent.some(y => y.hash === r.hash));
        for (const k of [
          'us',
          'recent',
          'marks',
          'plan',
          'watch',
          'history',
          'prefs',
          'stickers',
          'addons',
          'titles',
          'ids',
          'eps',
        ])
          if (x[k] !== undefined) mem[k] = x[k];
        if (x.stickers) dropStickers(x.stickers);
        remember();
        if (gone) wipe(tors.keys()); // taken off the Continue list
        return end(res, 200);
      }
      if (!LINK.test(x.uri) || !Number.isInteger(x.i) || x.i < 0)
        return end(res, 400, { error: 'That isn’t a magnet link.' });
      await plan(x.uri, x.i, !!x.on, !!x.keep);
      return end(res, 200, { list: ready(), saved: shelf() });
    }
    if (a === 'add' && fromPage) {
      const s = String(await readBody(req, 2e4));
      if (!LINK.test(s)) return end(res, 400, { error: 'That isn’t a magnet link. It should start with magnet:?xt=' });
      const h = norm(s).hash;
      for (const o of [...tors.values()])
        if (o !== cur && !o.plan.size && o.hash !== h && Date.now() - o.born > 5000) shut(o); // links that were only looked at
      return end(res, 200, await add(s));
    }
    end(res, 404);
  } catch (e) {
    end(res, e.status || 500, { error: e.message });
  }
});
server.on('error', e => {
  console.log(e.code === 'EADDRINUSE' ? 'Movie Date by Redouan is already running. Opening it.' : e.message);
  if (e.code === 'EADDRINUSE') openPage();
  setTimeout(() => process.exit(), 1500);
});
function open(url) {
  const [c, a] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(c, a, { stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref();
}
const openPage = () => process.env.NO_OPEN || open(`http://localhost:${PORT}/`);
server.listen(PORT, '127.0.0.1', () => {
  console.log(
    `\n  Movie Date by Redouan is running at http://localhost:${PORT}/\n  Keep this window open while you watch. Close it to stop.\n  Downloads for later carry on while this window is open.\n`,
  );
  if (!FF) console.log('  ffmpeg was not found, so some MKV files may have no sound or not play.\n');
  openPage();
});
const bye = code => {
  wipe();
  scrub();
  for (const id of files.keys()) {
    const f = files.get(id);
    if (!f.done)
      try {
        fs.unlinkSync(f.path + PART);
      } catch {}
  }
  process.exit(code);
};
const quit = code => {
  client.destroy(() => bye(code));
  setTimeout(bye, 2000, code);
};
for (const x of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(x, () => quit(0));
process.on('uncaughtException', e => console.log('Problem:', e.message));
