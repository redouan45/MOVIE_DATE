// ---------- ffmpeg: looking inside a movie, and repackaging or converting it
const src = i => `http://127.0.0.1:${PORT}/raw/${i}`; // i has been checked by localFile or find
// The reason and the version are in the message, so a photo of the screen is enough to find out what's wrong.
const unreadable = why => Error(`Couldn’t read this video. (${why}, version ${VERSION})`),
  lastLine = x =>
    x
      .trim()
      .split('\n')
      .pop()
      .replace(/http:\/\/127\.0\.0\.1\S*\s*/, '')
      .slice(0, 80);
function probe(i) {
  return new Promise((ok, no) => {
    const me = localFile(i) ? {} : find(i).me;
    if (me.t) use(me);
    me.pinning = true; // the parts read here (the file's index) are needed again on every skip
    const p = spawn(FF, ['-hide_banner', '-i', src(i)], { windowsHide: true });
    let x = '';
    let late = false;
    const timer = setTimeout(() => ((late = true), p.kill()), 120e3);
    p.stderr.on('data', d => (x += d));
    p.on('error', no);
    p.on('close', (code, signal) => {
      clearTimeout(timer);
      me.pinning = false;
      const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(x),
        v = /Stream #0:\d+.*?: Video: (\w+)(.*)/.exec(x);
      if (!d || !v) {
        return no(unreadable(late ? 'it took too long to load' : signal || lastLine(x) || 'code ' + code));
      }
      const audio = [...x.matchAll(/Stream #0:\d+(?:\[\w+\])?(?:\((\w+)\))?: Audio: (\w+)/g)].map((m, n) => ({
        n,
        lang: m[1] || '',
        codec: m[2],
      }));
      // Text subtitles can be shown; picture subtitles (from discs) can't.
      const subs = [];
      let at = null;
      for (const l of x.split('\n')) {
        const m = /Stream #0:\d+(?:\[\w+\])?(?:\((\w+)\))?: (\w+): (\w+)(.*)/.exec(l),
          t = /^\s+title\s*: (.+)/.exec(l);
        if (m) {
          at =
            m[2] === 'Subtitle'
              ? {
                  n: subs.length,
                  lang: m[1] || '',
                  codec: m[3],
                  text: /^(subrip|srt|ass|ssa|mov_text|webvtt|text)$/.test(m[3]),
                  forced: /forced/.test(m[4]),
                  title: '',
                }
              : null;
          if (at) subs.push(at);
        } else if (t && at) at.title = t[1].trim().slice(0, 60);
      }
      ok({
        subs,
        dur: d[1] * 3600 + d[2] * 60 + +d[3],
        box: (/Input #0, ([\w,]+), from/.exec(x) || [])[1] || '',
        video: v[1],
        ten: /p10|p12/.test(v[2]),
        audio,
      });
    });
  });
}
// Subtitles from inside the movie travel out of the converter through here, as it goes.
const sinks = new Map();
function sink(k) {
  let s = sinks.get(k);
  if (!s) {
    sinks.set(k, (s = { early: [], out: null, over: false }));
    setTimeout(() => sinks.delete(k), 6 * 3600e3).unref();
  }
  return s;
}
// Repackages the movie for the browser from any point, keeping its original timestamps.
function mse(req, res, i, q) {
  if (!FF || !(localFile(i) || find(i))) return end(res, 404);
  const ss = Math.max(0, +q.get('ss') || 0),
    a = Math.floor(+q.get('a') || 0),
    tag = q.get('tag') === 'hvc1' ? ['-tag:v', 'hvc1'] : [];
  const key = q.get('k') || '',
    sub =
      /^\d{1,2}$/.test(q.get('s') || '') && /^[A-Z0-9]{20}$/.test(key)
        ? [
            '-map',
            `0:s:${q.get('s')}?`,
            '-c:s',
            'srt',
            '-flush_packets',
            '1',
            '-f',
            'srt',
            `http://127.0.0.1:${PORT}/sink/${key}`,
          ]
        : [];
  if (sub.length) sink(key);
  const vid =
    q.get('x') === '1'
      ? [
          '-c:v',
          'libx264',
          '-preset',
          set.speed,
          '-crf',
          '22',
          '-pix_fmt',
          'yuv420p',
          '-vf',
          `scale=-2:'min(${set.size},trunc(ih/2)*2)'`,
          '-g',
          '96',
        ]
      : ['-c:v', 'copy', ...tag];
  const p = spawn(
    FF,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      String(ss),
      '-copyts',
      '-i',
      src(i),
      '-map',
      '0:v:0',
      '-map',
      `0:a:${a}?`,
      ...vid,
      ...(TV && ss < 1 ? ['-bsf:a', 'noise=drop=lt(pts\\,0)'] : []), // Android's reader can't take sound from before the start
      '-c:a',
      'aac',
      '-ac',
      '2',
      '-b:a',
      '192k',
      '-sn',
      '-dn',
      '-map_chapters',
      '-1',
      '-f',
      'mp4',
      '-movflags',
      'frag_keyframe+empty_moov+default_base_moof+frag_discont+negative_cts_offsets',
      '-frag_duration',
      '1000000',
      '-avoid_negative_ts',
      'disabled',
      'pipe:1',
      ...sub,
    ],
    { windowsHide: true },
  );
  let err = '';
  p.stderr.on('data', d => {
    err = (err + d).slice(-500);
  });
  p.on('error', () => res.destroy());
  // The answer only starts with the first piece of video, so that a converter that makes nothing can still be reported.
  let gone = false;
  p.stdout.once('data', d => {
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' });
    res.write(d);
    p.stdout.pipe(res);
  });
  p.on('close', (code, signal) => {
    if (gone) return;
    if (code || signal) console.log('Converter:', signal || code, err.trim());
    if (!res.headersSent)
      end(res, 500, { error: unreadable('converting: ' + (signal || lastLine(err) || 'code ' + code)).message });
  });
  res.on('close', () => {
    gone = true;
    p.kill('SIGKILL');
  });
}
