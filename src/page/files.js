/* ---------- sending files, straight from one device to the other ---------- */
// The receiver leads: it says where to start ("fget"), confirms what it has saved ("fack"), and asks again if the line drops.
const boxes = new Map(),
  CHUNK = 65536,
  AHEAD = 24e6;
let copying = false;
const isVideo = n => /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|wmv|mpe?g)$/i.test(n),
  isPic = n => /\.(png|jpe?g|gif|webp)$/i.test(n),
  isProgram = n => /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|js|jar|lnk|reg|apk|dmg|pkg|app|command|sh)$/i.test(n);
const tell = async (where, id, body, q = '') => {
  const r = await fetch(`${where}/${id}${q}`, { method: 'POST', body, headers: { 'x-movie-date': '1' } }),
    d = await r.json();
  if (!r.ok) throw Error(d.error || 'Something went wrong.');
  return d;
};
const size = n =>
  n < 1000 ? `${n} bytes` : n < 1e6 ? `${Math.round(n / 1000)} KB` : n < 1e8 ? `${(n / 1e6).toFixed(1)} MB` : gb(n);
$('clip').onclick = () => $('ffile').click();
$('ffile').onchange = e => {
  offer([...e.target.files]);
  e.target.value = '';
};
const side = document.querySelector('aside');
side.ondragover = e => {
  e.preventDefault();
  if (them.files) side.classList.add('drop');
};
side.ondragleave = () => side.classList.remove('drop');
side.ondrop = e => {
  e.preventDefault();
  side.classList.remove('drop');
  offer(e.dataTransfer.files);
};
addEventListener('beforeunload', e => {
  if ([...boxes.values()].some(b => b.state === 'going')) e.preventDefault();
});
function offer(list) {
  if (!list.length) return;
  if (!conn?.open || !helper || !them.files)
    return toast(
      conn?.open ? `${them.name} needs the newest Movie Date to receive files` : 'Your partner isn’t connected yet',
    );
  for (const f of [...list].slice(0, 20)) {
    const id = [...crypto.getRandomValues(new Uint8Array(12))]
      .map(x => 'abcdefghijklmnopqrstuvwxyz012345'[x % 32])
      .join('');
    boxes.set(id, { id, mine: true, src: f, name: f.name, size: f.size, at: 0, state: 'asked' });
    drawBox(id);
    send({ t: 'file', id, name: f.name, size: f.size });
  }
}
function fileMessage(m) {
  const id = str(m.id, 12);
  if (!/^[a-z0-9]{12}$/.test(id)) return;
  const b = boxes.get(id);
  if (m.t === 'file') {
    if (b || boxes.size > 200 || !Number.isSafeInteger(m.size) || m.size < 0) return;
    const n = { id, mine: false, name: str(m.name, 200) || 'File', size: m.size, at: 0, state: 'offered' };
    boxes.set(id, n);
    drawBox(id);
    if (isPic(n.name) && n.size < 1e7) accept(n);
    else (unread(), bubble(`Wants to send you “${n.name}” (${size(n.size)})`));
  } else if (!b) return;
  else if (m.t === 'fget' && b.mine && b.state !== 'stopped') pour(b, Math.max(0, Math.min(b.size, num(m.at))));
  else if (m.t === 'fack' && b.mine) {
    b.acked = num(m.at);
    b.at = b.acked;
    if (m.done) {
      b.state = 'done';
      b.job = 0;
    }
    drawBox(id);
    b.go?.();
  } else if (m.t === 'fstop' && b.state !== 'done')
    stopBox(
      b,
      m.why ? str(m.why, 160) : b.mine && b.state === 'asked' ? `${them.name} said no` : `Stopped by ${them.name}`,
    );
}
function stopBox(b, why, mine) {
  if (b.state === 'done' || b.state === 'stopped') return;
  b.state = 'stopped';
  b.why = why;
  b.job = 0;
  b.c?.close();
  b.go?.();
  if (mine) send({ t: 'fstop', id: b.id, why: mine === true ? '' : mine });
  if (!b.mine) tell('drop', b.id).catch(() => {});
  drawBox(b.id);
}
// ---- sending
async function pour(b, at) {
  const job = (b.job = {}),
    live = () => b.job === job && conn?.open;
  b.c?.close();
  b.state = 'going';
  b.at = b.acked = at;
  b.t0 = Date.now();
  b.from = at;
  drawBox(b.id);
  if (peer.disconnected)
    try {
      peer.reconnect();
    } catch {}
  const c = (b.c = peer.connect(conn.peer, {
    label: 'moviedate-file',
    serialization: 'raw',
    reliable: true,
    metadata: { file: b.id, at },
  }));
  if (!c) return;
  const wait = ms =>
    new Promise(ok => {
      b.go = ok;
      setTimeout(ok, ms);
    });
  c.on('error', () => b.go?.());
  c.on('close', () => {
    if (live()) b.job = 0;
    b.go?.();
  });
  c.on('open', () => b.go?.());
  for (let i = 0; !c.open && live() && i < 40; i++) await wait(500);
  if (!live() || !c.open) return;
  const dc = c.dataChannel;
  dc.bufferedAmountLowThreshold = 5e5;
  dc.addEventListener('bufferedamountlow', () => b.go?.());
  c.peerConnection
    .getStats()
    .then(s => {
      const x = [...s.values()],
        p = x.find(y => y.type === 'candidate-pair' && y.nominated),
        l = p && s.get(p.localCandidateId),
        r = p && s.get(p.remoteCandidateId);
      b.relay = l?.candidateType === 'relay' || r?.candidateType === 'relay';
    })
    .catch(() => {});
  try {
    for (let o = at; o < b.size && live();) {
      while (live() && c.open && (dc.bufferedAmount > 2e6 || o - b.acked > AHEAD)) await wait(1000);
      if (!live() || !c.open) return;
      const buf = await b.src.slice(o, o + 1048576).arrayBuffer();
      if (!live()) return;
      if (!buf.byteLength) throw 0;
      for (let k = 0; k < buf.byteLength; k += CHUNK) dc.send(buf.slice(k, k + CHUNK));
      o += buf.byteLength;
    }
  } catch {
    if (live() && c.open)
      stopBox(b, 'This file can’t be read any more. Send it again.', 'The file couldn’t be read. Ask for it again.');
  }
}
// ---- receiving
async function accept(b) {
  if (b.state !== 'offered') return;
  b.state = 'going';
  b.t0 = Date.now();
  drawBox(b.id);
  try {
    if (phone && !phone.ask())
      await new Promise(ok => {
        window.phoneReady = ok;
        setTimeout(ok, 60000);
      });
  } catch {}
  try {
    const f = await tell('take', b.id, JSON.stringify({ name: b.name, size: b.size }));
    b.at = f.at;
    b.saved = f;
    if (f.done) return arrived(b);
    want(b);
  } catch (e) {
    stopBox(b, e.message, 'It couldn’t be saved on their side.');
  }
}
function want(b) {
  b.job = 0;
  b.c?.close();
  b.last = Date.now();
  b.from = b.at;
  b.t0 = Date.now();
  send({ t: 'fget', id: b.id, at: b.at });
}
function incoming(c) {
  const b = boxes.get(c.metadata?.file);
  if (c.peer !== conn?.peer || !b || b.mine || b.state !== 'going' || c.metadata.at !== b.at) return c.close();
  if (b.c && b.c !== c) b.c.close();
  b.c = c;
  const job = (b.job = {});
  let parts = [],
    held = 0,
    saving = false,
    pos = b.at;
  b.last = Date.now(); // pos: where in the file the next waiting byte belongs
  const save = async () => {
    if (saving) return;
    saving = true;
    try {
      while (b.job === job && held && (held >= 2e6 || b.at + held >= b.size)) {
        const take = parts.splice(0, 100),
          body = new Blob(take),
          at = pos;
        if (pos !== b.at) return want(b);
        held -= body.size;
        pos += body.size; // at most 6.5 MB at a time
        const f = await tell('put', b.id, body, `?at=${at}`);
        if (b.job !== job) return;
        b.at = f.at;
        b.saved = f;
        b.last = Date.now();
        send({ t: 'fack', id: b.id, at: b.at, done: f.done });
        drawBox(b.id);
        if (f.done) {
          b.job = 0;
          c.close();
          return arrived(b);
        }
        if (f.at !== pos) return want(b);
      }
    } catch (e) {
      if (b.job === job) stopBox(b, e.message, 'It couldn’t be saved on their side.');
    } finally {
      saving = false;
    }
  };
  c.on('data', d => {
    if (b.job !== job || !(d instanceof ArrayBuffer)) return;
    parts.push(d);
    held += d.byteLength;
    b.last = Date.now();
    if (held >= 2e6 || b.at + held >= b.size) save();
  });
}
async function arrived(b) {
  b.state = 'done';
  send({ t: 'fack', id: b.id, at: b.size, done: true });
  if (b.saved.hidden && phone) {
    window.phoneSaved = (path, ok) => {
      for (const x of boxes.values())
        if (x.saved?.path === path) {
          x.kept = ok;
          drawBox(x.id);
        }
    };
    try {
      phone.save(b.saved.path, b.saved.name);
    } catch {}
  }
  drawBox(b.id);
  toast(`“${b.name}” is here`);
}
const resumeFiles = () => {
  for (const b of boxes.values())
    if (!b.mine && b.state === 'going' && b.saved) want(b);
    else if (b.mine && b.state === 'asked') send({ t: 'file', id: b.id, name: b.name, size: b.size });
};
setInterval(() => {
  for (const b of boxes.values())
    if (!b.mine && b.state === 'going' && b.saved && conn?.open && Date.now() - b.last > 15000) want(b);
    else if (b.state === 'going') drawBox(b.id);
}, 2000);
// ---- watching a sent movie together: each side plays its own copy
async function watchFile(id, theirs) {
  const b = boxes.get(id);
  if (!b || (!b.mine && b.state !== 'done')) return toast('You don’t have this file yet. Accept it in the chat first.');
  if (pack?.hash !== id && S.playing && ready) commit(false, here());
  stopTorrent();
  pack = null;
  chosen = -1;
  ready = false;
  v.pause();
  const n = ++job;
  busy = true;
  loading('Opening the movie…');
  setView('watch');
  try {
    if (b.mine && !b.copied) {
      // the player needs its own copy to read from
      copying = true;
      let f = await tell('take', id, JSON.stringify({ name: b.name, size: b.size, own: 1 }));
      while (!f.done) {
        const was = f.at;
        f = await tell('put', id, b.src.slice(f.at, f.at + 8e6), `?at=${f.at}`);
        if (n !== job) return;
        if (f.at === was) await nap(200);
        loading(`Getting it ready: ${Math.floor((f.at / b.size) * 100)}%`);
      }
      b.copied = true;
    }
    if (n !== job) return;
    pack = {
      uri: `movie-file:${id}`,
      hash: id,
      title: tidy(b.name.replace(/\.\w+$/, '')) || b.name,
      subs: [],
      vids: order([{ i: 0, src: 'f' + id, name: b.name, path: b.name, size: b.size }]),
    };
    chosen = -1;
    const now = them.magnet && hash(them.magnet.uri) === id && them.magnet.i === 0 ? them.magnet : theirs;
    copying = false;
    await episode(pack.vids[0], now);
  } catch (e) {
    if (n === job) fail(e);
  } finally {
    copying = false;
  }
}
function drawBox(id) {
  const b = boxes.get(id),
    old = document.getElementById('file-' + id),
    box = document.createElement('div');
  box.id = 'file-' + id;
  box.className = 'file' + (b.mine ? ' me' : '');
  const el = (t, x, to = box) => {
      const e = document.createElement(t);
      if (x !== undefined) e.textContent = x;
      to.append(e);
      return e;
    },
    row = document.createElement('div');
  const btn = (x, f, main) => {
    const e = el('button', x, row);
    e.type = 'button';
    e.onclick = f;
    if (main) e.className = 'main';
  };
  el('b', b.name).dir = 'auto';
  const going = b.state === 'going',
    secs = (Date.now() - b.t0) / 1000,
    rate = going && secs > 2 ? (b.at - b.from) / secs : 0,
    left = rate > 1000 ? (b.size - b.at) / rate : 0;
  const eta = !left
    ? ''
    : left < 90
      ? `, ${Math.ceil(left)} sec left`
      : left < 5400
        ? `, ${Math.round(left / 60)} min left`
        : `, ${(left / 3600).toFixed(1)} hours left`;
  const where = b.kept
    ? 'Downloads > Movie Date'
    : b.saved?.hidden
      ? b.kept === false
        ? 'the app only'
        : ''
      : 'Downloads > Movie Date';
  el(
    'small',
    b.state === 'stopped'
      ? b.why
      : b.state === 'done'
        ? b.mine
          ? `Sent, ${size(b.size)}`
          : `${size(b.size)}${where ? `, saved in ${where}` : ''}`
        : b.state === 'offered'
          ? `${them.name} wants to send you this, ${size(b.size)}`
          : b.state === 'asked'
            ? `${size(b.size)}, waiting for ${them.name} to accept`
            : !conn?.open
              ? `${Math.floor((b.at / (b.size || 1)) * 100)}%, continues when you reconnect`
              : `${size(b.at)} of ${size(b.size)}${rate ? `, ${size(rate)}/s` : ''}${eta}`,
  );
  if (going) {
    const p = el('progress');
    p.max = b.size || 1;
    p.value = b.at;
    p.setAttribute('aria-label', `Progress of ${b.name}`);
  }
  if (going && b.relay)
    el('small', 'A direct connection wasn’t possible, so this goes through a relay and may be slow.');
  if (b.state === 'offered' && isProgram(b.name))
    el('small', 'This is a program. Only open it if you were expecting it.');
  if (isPic(b.name) && (b.mine ? b.size < 1e7 : b.state === 'done')) {
    const i = el('img');
    i.alt = b.name;
    i.src = b.mine ? (b.blob ||= URL.createObjectURL(b.src)) : `got/${id}`;
  }
  if (b.state === 'offered') {
    btn('Accept', () => accept(b), true);
    btn('No thanks', () => stopBox(b, 'You said no', true));
  } else if (b.state === 'asked' || going) btn('Cancel', () => stopBox(b, 'You stopped it', true));
  else if (b.state === 'done') {
    if (isVideo(b.name)) btn('Watch together', () => watchFile(id), true);
    if (!b.mine)
      btn(phone ? 'Open Downloads' : 'Show in folder', () =>
        phone ? phone.downloads() : tell('reveal', id).catch(() => {}),
      );
  }
  if (row.childElementCount) box.append(row);
  // Keep the button being pressed in place while the numbers change.
  if (old && old.dataset.s === b.state + b.kept && going) {
    for (const t of ['small', 'progress']) {
      const a = old.querySelector(t),
        n = box.querySelector(t);
      if (a && n) t === 'small' ? (a.textContent = n.textContent) : (a.value = n.value);
    }
    return;
  }
  box.dataset.s = b.state + b.kept;
  const end = $('log').scrollHeight - $('log').scrollTop - $('log').clientHeight < 80;
  old ? old.replaceWith(box) : $('log').append(box);
  if (!old || end) $('log').scrollTop = 1e9;
}
