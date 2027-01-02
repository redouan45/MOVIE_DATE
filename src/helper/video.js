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
// Whether the video chip can be used, tried once with a few empty pictures.
let chipWorks;
const tryChip = () =>
  (chipWorks ??= new Promise(ok => {
    if (!CHIP) return ok(false);
    const p = spawn(
      FF,
      ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=s=1280x720:r=24:d=0.5', '-c:v', CHIP, '-f', 'null', '-'],
      { windowsHide: true, stdio: 'ignore', timeout: 10e3 },
    );
    p.on('error', () => ok(false));
    p.on('close', code => ok(code === 0));
  }));
const withChip = () => ['-c:v', CHIP, '-b:v', set.size > 720 ? '10M' : set.size > 480 ? '5M' : '3M'];
// Looking only a few pictures ahead brings the first picture after a skip sooner.
const SOONER = ['-rc-lookahead', '4', '-bf', '0']; // ultrafast doesn't look ahead at all
const withProcessor = () => [
  ...['-c:v', 'libx264', '-preset', set.speed, '-crf', '22'],
  ...(set.speed === 'ultrafast' ? [] : SOONER),
];

const AHEAD = 24e6; // bytes sent to the page that it hasn't used yet
const flows = new Map(); // key: takes how many bytes the page has used
// Repackages the movie for the browser from any point, keeping its original timestamps.
async function mse(req, res, i, q) {
  if (!FF || !(localFile(i) || find(i))) return end(res, 404);
  const ss = Math.max(0, +q.get('ss') || 0),
    a = Math.floor(+q.get('a') || 0),
    tag = q.get('tag') === 'hvc1' ? ['-tag:v', 'hvc1'] : [],
    convert = q.get('x') === '1',
    chip = convert && (await tryChip());
  if (res.destroyed) return;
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
  const vid = convert
    ? [
        ...(chip ? withChip() : withProcessor()),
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
  let gone = false,
    sent = 0,
    used = 0,
    full = false;
  const way = q.get('w') || '',
    paced = /^[A-Z0-9]{20}$/.test(way);
  const pace = () => (full || (paced && sent - used > AHEAD) ? p.stdout.pause() : p.stdout.resume());
  if (paced) flows.set(way, n => ((used = n), pace()));
  p.stdout.on('data', d => {
    if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' });
    full = !res.write(d);
    sent += d.length;
    pace();
  });
  res.on('drain', () => ((full = false), pace()));
  p.on('close', (code, signal) => {
    flows.delete(way);
    if (gone) return;
    if (code || signal) console.log('Converter:', signal || code, err.trim());
    if (chip && (code || signal)) {
      chipWorks = Promise.resolve(false); // the processor does it from here on
      return res.headersSent ? res.destroy() : mse(req, res, i, q); // the page asks for the rest by itself
    }
    if (res.headersSent) return res.end();
    end(res, 500, { error: unreadable('converting: ' + (signal || lastLine(err) || 'code ' + code)).message });
  });
  res.on('close', () => {
    gone = true;
    p.kill('SIGKILL');
  });
}
