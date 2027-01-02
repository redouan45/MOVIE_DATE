/* ---------- the player ---------- */
// Files the browser can't open directly are repackaged by the helper and fed in here, on the movie's own timeline.
let ms = null,
  sb = null;
function openMse() {
  ready = false;
  showMode();
  ms = new MediaSource();
  sb = null;
  const mine = ms;
  if (url) URL.revokeObjectURL(url);
  v.src = url = URL.createObjectURL(ms);
  ms.addEventListener('sourceopen', () => {
    if (mine === ms && !sb) {
      ms.duration = torrent.info.dur;
      run(S.rev ? target() : 0);
    }
  });
}
const nap = t => new Promise(f => setTimeout(f, t));
const idle = b => (b.updating ? new Promise(f => b.addEventListener('updateend', f, { once: true })) : 0);
const has = t => {
  for (let i = 0; i < v.buffered.length; i++)
    if (t >= v.buffered.start(i) - 0.05 && t < v.buffered.end(i) - 0.2) return true;
  return false;
};
// Stopping a buffer while it's deleting old video is an error, so wait for that to finish first.
async function quiet(m) {
  for (let i = 0; i < 20; i++) {
    if (sb && m.readyState === 'open')
      try {
        sb.abort();
      } catch {
        await idle(sb);
        continue;
      }
    if (sb) await idle(sb);
    return;
  }
}
let retries = 0;
async function run(t, clear) {
  feed?.abort();
  const c = (feed = new AbortController()),
    { info, src, a } = torrent,
    m = ms,
    live = () => feed === c && ms === m;
  try {
    if (sb) {
      await quiet(m);
      if (clear && live()) {
        sb.remove(0, Infinity);
        await idle(sb);
      }
    }
    if (!live()) return;
    const hv = info.video === 'hevc' ? (info.ten ? 'hvc1.2.4.L150.90' : 'hvc1.1.6.L150.90') : '',
      yes = x => MediaSource.isTypeSupported(`video/mp4; codecs="${x}, mp4a.40.2"`);
    let codec = {
      vp9: info.ten ? 'vp09.02.40.10' : 'vp09.00.40.08',
      av1: info.ten ? 'av01.0.09M.10' : 'av01.0.09M.08',
      hevc: hv,
    }[info.video];
    if (info.video === 'h264') codec = info.ten ? 'avc1.6e0028' : 'avc1.640028'; // the exact one is in the file
    const convert = !!cfg.always || !!torrent.must || !codec || !yes(codec);
    if (convert && !cfg.always && !torrent.told) {
      torrent.told = 1;
      note(
        'This browser can’t show this video format, so your computer is converting it live. If it stutters, lower the picture size in Settings, or look for an H.264 version.',
      );
    }
    torrent.converting = convert;
    const k = torrent.s !== null ? rand(20) : '';
    if (k) listen(k, c.signal, torrent);
    // Safari takes in all it can get, so the helper only sends more once this much of it was used.
    const w = rand(20);
    let used = 0,
      told = 0;
    const tell = () =>
      fetch(`used/${w}?n=${(told = used)}`, { signal: c.signal }).catch(() => live() && setTimeout(tell, 1000));
    const res = await fetch(
      `mse/${src}?ss=${Math.max(0, t - 1).toFixed(3)}&a=${a}&x=${convert ? 1 : 0}${hv ? '&tag=hvc1' : ''}${k ? `&s=${torrent.s}&k=${k}` : ''}&w=${w}`,
      { signal: c.signal },
    );
    if (!res.ok) throw Error((await res.json().catch(() => ({}))).error || 'Couldn’t read this video. (no answer)');
    const rd = res.body.getReader();
    let head = new Uint8Array(0),
      got = !!sb;
    for (;;) {
      const { done, value } = await rd.read();
      if (!live()) return;
      if (done) {
        if (!sb) throw Error('Couldn’t read this video. (nothing to play in it)');
        await idle(sb);
        if (live() && m.readyState === 'open') m.endOfStream();
        return;
      }
      used += value.length;
      let chunk = value;
      if (!got) {
        const j = new Uint8Array(head.length + value.length);
        j.set(head);
        j.set(value, head.length);
        head = j;
        if (convert || info.video === 'h264') {
          let k = -1;
          for (let q = 0; q < j.length - 8; q++)
            if (j[q] === 97 && j[q + 1] === 118 && j[q + 2] === 99 && j[q + 3] === 67) {
              k = q;
              break;
            }
          if (k < 0) {
            if (j.length > 5e6) throw Error('Couldn’t read this video. (no H.264 details)');
            continue;
          }
          codec = 'avc1.' + [...j.slice(k + 5, k + 8)].map(x => x.toString(16).padStart(2, '0')).join('');
          if (!convert && !yes(codec)) {
            torrent.must = true;
            return run(t, clear);
          }
        }
        sb = m.addSourceBuffer(`video/mp4; codecs="${codec}${info.audio.length ? ', mp4a.40.2' : ''}"`);
        got = true;
        chunk = j;
      }
      for (let p = 0; p < chunk.length; p += 1e6)
        for (;;) {
          await idle(sb);
          if (!live()) return;
          try {
            sb.appendBuffer(chunk.subarray(p, p + 1e6));
            break;
          } catch (e) {
            if (e.name !== 'QuotaExceededError') throw e;
            if (v.currentTime > 12) sb.remove(0, v.currentTime - 10);
            await nap(500);
          }
        }
      await idle(sb);
      retries = 0;
      if (used - told > 4e6) tell();
      while (live() && ahead() > cfg.buffer) await nap(300);
      if (live() && v.currentTime > 70 && v.buffered.length && v.buffered.start(0) < v.currentTime - 60) {
        sb.remove(0, v.currentTime - 30);
        await idle(sb);
      }
      if (!live()) return;
    }
  } catch (e) {
    if (e.name !== 'AbortError' && live() && !v.error) {
      // (with v.error, onerror takes over)
      console.warn('Loading stopped:', e.name, e.message);
      if (ready && retries++ < 5) {
        await nap(1000);
        if (live()) run(has(v.currentTime) ? v.currentTime + ahead() : v.currentTime);
      } else if (ready) note('Loading stopped. Skip back 10 seconds to retry.');
      else {
        torrent = null;
        fail(e);
      }
    }
  }
}
let sk = 0;
v.addEventListener('seeking', () => {
  if (torrent && !torrent.direct && sb) {
    clearTimeout(sk);
    sk = setTimeout(() => {
      if (torrent && !has(v.currentTime)) run(v.currentTime);
    }, 120);
  }
});
setInterval(async () => {
  if (!helper || view !== 'watch' || (!torrent && !busy) || /^movie-file/.test(pack?.uri || '') || copying) return;
  try {
    const on = ready && v.duration > 0,
      x = await (
        await fetch(
          'stat' +
            (on ? `?at=${v.currentTime.toFixed(1)}&ahead=${ahead().toFixed(1)}&dur=${v.duration.toFixed(1)}` : ''),
        )
      ).json();
    report(on ? x : null);
    if (tv && S.playing && stage.classList.contains('idle')) return; // nothing of this is on the screen
    if (x.peers === undefined) {
      if (busy && pack === null) loading('Looking for people sharing this…');
      if (x.trouble && torrent) {
        note(x.trouble);
        $('net').hidden = true;
      }
      return;
    }
    const t = `${x.peers} ${x.peers === 1 ? 'person' : 'people'} sharing, ${(x.down / 1e6).toFixed(1)} MB/s`;
    $('net').textContent = x.limit
      ? `${gb(x.used)} of ${gb(x.limit)} used, ${t}`
      : x.got >= 1
        ? 'Downloaded'
        : `${Math.floor(x.got * 100)}% downloaded, ${t}`;
    if (x.saver) $('net').textContent += `. Data saver on, ${gb(x.data)} used`;
    if (x.got < 1 && ready && conn?.open && same() && fresh(mate))
      $('net').textContent += `. ${them.name} has ${Math.round(mate.ahead)} sec loaded`;
    if (busy && torrent) loading(x.peers ? `Getting the movie: ${t}` : 'Looking for people sharing this movie…');
  } catch {}
}, 1500);
function report(x) {
  mine =
    x && x.wait !== undefined
      ? {
          ok: true,
          known: x.known,
          wait: x.wait,
          soon: x.soon,
          small: x.small,
          saver: x.saver,
          ahead: ahead(),
          speed: x.speed,
          at: Date.now(),
        }
      : NONE;
  shareReady();
}
function shareReady() {
  send({
    t: 'buf',
    ok: mine.ok,
    known: mine.known,
    wait: mine.wait,
    soon: mine.soon,
    ahead: ready ? ahead() : 0,
    speed: mine.speed,
  });
}
