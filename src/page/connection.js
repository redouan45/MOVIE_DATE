/* ---------- connection ---------- */
const send = m => {
  if (conn?.open) conn.send(m);
};
const status = (t, on) => {
  $('status').textContent = t;
  $('status').classList.toggle('on', !!on);
  drawHome();
};
const later = ms => {
  clearTimeout(timer);
  timer = setTimeout(enter, ms);
};

// Whoever gets the room's id first waits there; the other one connects to it. If either side drops, this runs again.
const waiting = () => status(them.known ? `${them.name} isn’t here yet` : 'Waiting for your partner');
function enter() {
  clearTimeout(timer);
  const old = peer;
  peer = null;
  old?.destroy();
  const p = (peer = new Peer(PREFIX + room, SERVER));
  p.on('open', () => {
    if (p === peer && !conn) waiting();
  });
  p.on('connection', c => {
    if (c.label === 'moviedate-file') return; // files have their own channel, see incoming()
    if (
      c.metadata?.id !== undefined &&
      conn?.open &&
      conn.cid !== c.metadata.id &&
      !(c.metadata.dev && conn.dev === c.metadata.dev) &&
      Date.now() - lastSeen < 8000
    ) {
      c.on('open', () => {
        c.send({ t: 'full' });
        setTimeout(() => c.close(), 500);
      });
      return;
    }
    wire(c, c.metadata?.id, c.metadata?.dev);
  });
  common(p);
  p.on('error', e => {
    if (p !== peer) return;
    if (e.type === 'unavailable-id') return joinAsGuest();
    if (!conn?.open) {
      status(
        e.type === 'browser-incompatible'
          ? 'This browser can’t connect. Try Chrome.'
          : 'No internet connection. Trying again…',
      );
      later(4000);
    }
  });
}
function joinAsGuest() {
  const old = peer;
  peer = null;
  old?.destroy();
  const p = (peer = new Peer(SERVER));
  status('Joining…');
  p.on('open', () => {
    if (p === peer && !conn) {
      wire(p.connect(PREFIX + room, { reliable: true, metadata: { id: me, dev } }));
      later(15000);
    }
  });
  common(p);
  p.on('error', () => {
    if (p === peer && !conn?.open) {
      conn = null;
      status(`Couldn’t reach ${them.name}. Trying again…`);
      later(3000);
    }
  });
}
function common(p) {
  p.on('connection', c => {
    if (c.label === 'moviedate-file') incoming(c);
  });
  p.on('disconnected', () =>
    setTimeout(() => {
      if (p === peer && !p.destroyed && p.disconnected)
        try {
          p.reconnect();
        } catch {}
    }, 2000),
  );
}
function wire(c, cid, d) {
  const old = conn;
  conn = c;
  c.cid = cid;
  c.dev = d;
  if (old && old !== c) old.close();
  c.on('open', () => {
    if (c !== conn) return;
    clearTimeout(timer);
    lastSeen = Date.now();
    offset = null;
    samples = [];
    for (let i = 0; i < 6; i++) setTimeout(ping, i * 60);
    setTimeout(() => {
      if (c === conn) {
        sendInfo(true);
        send({ t: 'state', s: S });
        send({ t: 'plan', list: mem.plan });
        send({ t: 'watch', list: liveWatch() });
        send({ t: 'seen', list: mem.history.map(outHist) });
        send({ t: 'stk', list: mem.stickers });
        send({ t: 'ids', list: mem.ids.filter(x => x.at > 1) }); // before the titles, so nothing shows twice
        send({ t: 'ttl', list: mem.titles });
        send({ t: 'adds', list: outAddons() });
        sent = '';
        if (ownSubs) sendSubs();
      }
    }, 500);
    status('Connected', true);
  });
  c.on('data', m => {
    if (c === conn && m && typeof m === 'object') {
      lastSeen = Date.now();
      receive(m);
    }
  });
  c.on('close', () => lost(c));
  c.on('error', () => lost(c));
}
function lost(c) {
  if (c !== conn) return;
  conn = null;
  them.file = null;
  typing(false);
  them.magnet = null;
  theirs.clear();
  if (S.playing) {
    S = { ...S, playing: false, hold: false, pos: target(), at: Date.now() };
    apply();
    toast('Connection lost, paused');
  }
  status('Reconnecting…');
  showMode();
  if (peer?.id !== PREFIX + room || peer?.disconnected) later(1000);
  else waiting();
}
// Whether a connection goes through a relay instead of straight to the other device. null: can't tell.
async function relayed(c) {
  try {
    const all = await c.peerConnection.getStats(),
      pair = [...all.values()].find(x => x.type === 'candidate-pair' && x.nominated);
    return [pair.localCandidateId, pair.remoteCandidateId].some(id => all.get(id).candidateType === 'relay');
  } catch {
    return null;
  }
}
const ping = () => send({ t: 'ping', a: Date.now() });
setInterval(() => {
  if (!conn?.open) return;
  if (Date.now() - lastSeen > 20000) {
    const c = conn;
    lost(c);
    c.close();
    return;
  }
  ping();
}, 2000);

const EMO = [
  ['❤️', 'Love'],
  ['😂', 'Laughing'],
  ['😮', 'Surprised'],
  ['😭', 'Crying'],
  ['😱', 'Scared'],
  ['🔥', 'Fire'],
  ['😘', 'Kiss'],
  ['🍿', 'Popcorn'],
  ['cat', 'Dancing cat'], // drawn from cat.png
];
const num = x => (Number.isFinite(x) ? x : 0),
  str = (x, n) => String(x ?? '').slice(0, n);
function receive(m) {
  if (m.t === 'ping') send({ t: 'pong', a: m.a, b: Date.now() });
  else if (m.t === 'pong') {
    const now = Date.now(),
      rtt = now - num(m.a);
    samples.push({ rtt, off: num(m.b) - (num(m.a) + rtt / 2) });
    if (samples.length > 12) samples.shift();
    offset = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).off;
  } else if (m.t === 'info') {
    const f = m.file && { name: str(m.file.name, 200), dur: num(m.file.dur) };
    const was = them.file?.name;
    them = {
      name: str(m.name, 24) || 'Your partner',
      known: true,
      files: !!m.files,
      stickers: !!m.stickers,
      titles: !!m.titles,
      file: f,
      label: str(m.label, 160),
      magnet:
        m.magnet && /^(magnet:\?|movie-file:[a-z0-9]{12}$)/.test(m.magnet.uri)
          ? { uri: str(m.magnet.uri, 1e4), i: num(m.magnet.i), n: num(m.magnet.n), by: str(m.magnet.by, 10) }
          : null,
    };
    status(`${them.name} is here`, true);
    if (mem.us && mem.us.partner !== them.name) {
      mem.us.partner = them.name;
      keep('us');
    }
    if (m.hello) say(`${them.name} is here`, 'sys');
    if (f && f.name !== was) {
      if (!(turn.by === me && same())) say(`${them.name} opened ${them.label || f.name}`, 'sys');
    }
    $('clip').hidden = !(helper && them.files);
    if (m.hello) {
      resumeFiles();
      fetchStickers(true);
    }
    follow();
    showMode();
    drawHome();
  } else if (m.t === 'state' && m.s) {
    const s = {
      playing: !!m.s.playing,
      hold: !!m.s.hold,
      pos: num(m.s.pos),
      rev: num(m.s.rev),
      by: str(m.s.by, 10),
      at: offset === null ? Date.now() : num(m.s.at) - offset,
    };
    if (s.rev < S.rev || (s.rev === S.rev && s.by >= S.by)) return;
    S = s;
    apply();
    if (S.playing && ready && view !== 'watch') setView('watch');
    if (m.why && ready) toast(`${them.name} ${str(m.why, 40)}`);
  } else if (m.t === 'chat') {
    const x = str(m.x, 300);
    typing(false);
    say(x, '');
    bubble(x);
    unread();
  } else if (m.t === 'plan' && Array.isArray(m.list) && helper) planGot(m.list);
  else if (m.t === 'watch' && Array.isArray(m.list) && helper) watchGot(m.list);
  else if (m.t === 'seen' && Array.isArray(m.list) && helper) histGot(m.list);
  else if (m.t === 'prog' && m.p && typeof m.p === 'object') {
    theirs = new Map(
      Object.entries(m.p)
        .slice(0, 200)
        .map(([k, n]) => [str(k, 50), Math.max(0, Math.min(100, num(n)))]),
    );
    drawHome();
  } else if (m.t === 'buf')
    mate = {
      ok: !!m.ok,
      known: !!m.known,
      wait: num(m.wait),
      soon: num(m.soon),
      ahead: num(m.ahead),
      speed: num(m.speed),
      at: Date.now(),
    };
  else if (m.t === 'typing') typing(true);
  else if (m.t === 'seat') {
    remind('seat', m.x ? 1 : 0);
    drawHome();
  } else if (/^f(ile|get|ack|stop)$/.test(m.t) && helper) fileMessage(m);
  else if (m.t === 'emo' && EMO.some(e => e[0] === m.x)) fly(m.x, !!m.big, them.name);
  else if (m.t === 'emo' && isId(m.x) && helper) stickerSent(m.x, !!m.big);
  else if (m.t === 'stk' && Array.isArray(m.list) && helper) stickersGot(m.list);
  else if (m.t === 'ttl' && Array.isArray(m.list) && helper) titlesGot(m.list);
  else if (m.t === 'ids' && Array.isArray(m.list) && helper) tiesGot(m.list);
  else if (m.t === 'adds' && Array.isArray(m.list) && helper) addonsGot(m.list);
  else if (m.t === 'sget' && helper) givePiece(m);
  else if (m.t === 'sbit' && helper) gotPiece(m);
  else if (m.t === 'subs' && sub.kind !== 'in' && !ownSubs) {
    cues = parseSubs(str(m.x, 2e6));
    sub = { kind: 'them', id: 0 };
    say(`${them.name} shared subtitles`, 'sys');
  } else if (m.t === 'full') {
    const c = conn;
    conn = null;
    c?.close();
    peer?.destroy();
    peer = null;
    status('Movie Date is open on another device. Close it there.');
    later(12000);
  }
}
const sendInfo = hello =>
  send({
    t: 'info',
    hello,
    name: myName,
    label: pack && chosen >= 0 ? titled() : '',
    files: !!helper,
    stickers: !!helper,
    titles: !!helper,
    magnet: pack ? { uri: pack.uri, i: chosen, n: turn.n, by: turn.by } : null,
    file: file && ready ? { name: file.name, dur: v.duration } : null,
  });
