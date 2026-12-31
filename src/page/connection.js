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
/* Each of you uses one device at a time, and the one opened last is the one in use. Whoever holds the room tells by the name
   whose device is asking to come in. An older device of the same person steps aside until you use it again. */
let since = 0, // when this device was opened, or chosen again
  swapped = false, // your partner is changing devices, so the line dropping is no surprise
  leaving = false;
const equal = (a, b) => !!a && !!b && str(a, 24).trim().toLowerCase() === str(b, 24).trim().toLowerCase();
function whoIs(m) {
  if (!m.name) return 'them';
  if (equal(m.name, myName)) return 'me';
  return !them.known || equal(them.name, myName) || equal(m.name, them.name) || (m.dev && m.dev === mem.us?.pdev)
    ? 'them'
    : '?';
}
function refuse(c, m) {
  c.on('open', () => {
    c.send(m);
    setTimeout(() => c.close(), 1500);
  });
}
// The lists you share, as they're sent to your partner, or to your other device.
const lists = () => [
  { t: 'plan', list: mem.plan },
  { t: 'watch', list: liveWatch() },
  { t: 'seen', list: mem.history.map(outHist) },
  { t: 'stk', list: mem.stickers },
  { t: 'ids', list: mem.ids.filter(x => x.at > 1) }, // before the titles, so nothing shows twice
  { t: 'ttl', list: mem.titles },
  { t: 'adds', list: outAddons() },
];
// You opened the room on your other device: it gets everything first, then this one steps aside.
function handOver(c) {
  if (leaving) return c.close();
  leaving = true;
  const stay = setTimeout(() => {
    leaving = false;
    c.close();
  }, 15000);
  c.on('open', () => {
    track();
    c.send({
      t: 'over',

      pdev: mem.us.pdev || '',
      seat: mySeat(),
      seatAt: num(mem.us.seatAt),
      lists: lists(),
      // if your partner is here, the new device gets the movie from them
      recent: conn?.open ? null : mem.recent[0] || null,
    });
  });
  c.on('data', m => {
    if (m?.t !== 'got') return;
    clearTimeout(stay);
    send({ t: 'swap' });
    setTimeout(() => stepBack('device'), 400);
  });
}
function takeOver(m) {
  const c = conn;
  c.send({ t: 'got' });
  conn = null;
  if (m.partner && (!them.known || equal(them.name, myName))) {
    them = { ...them, name: str(m.partner, 24), known: true };
    remind('partner', them.name);
  }
  if (!mem.us.pdev && m.pdev) remind('pdev', str(m.pdev, 10));
  sit(m.seat, num(m.seatAt));
  hush = true;
  for (const x of Array.isArray(m.lists) ? m.lists.slice(0, 10) : [])
    if (x && /^(plan|watch|seen|stk|ids|ttl|adds)$/.test(x.t)) receive(x);
  hush = false;
  recentGot(m.recent);
  status('Connecting…');
  setTimeout(() => c.close(), 1000);
  later(2000);
}
// Asked once, when the name on this device is neither of yours.
function askWho(names) {
  closeRoom();
  $('app').hidden = true;
  $('pair').hidden = $('pairmsg').hidden = false;
  $('step1').hidden = $('step2').hidden = true;
  $('pairmsg').replaceChildren(
    'Who uses this device?',
    ...names.map(x =>
      make('button', {
        type: 'button',
        className: 'main',
        textContent: x,
        style: 'display:block;margin-top:12px',
        onclick: () => {
          myName = x;
          remind('name', x);
          store.set('moviedate:name', x);
          $('pair').hidden = $('pairmsg').hidden = true;
          $('app').hidden = false;
          drawHome();
          enter();
        },
      }),
    ),
  );
}
function closeRoom() {
  clearTimeout(timer);
  const c = conn;
  conn = null;
  c?.close();
  peer?.destroy();
  peer = null;
}
// Android can stop the app at any moment once you leave it. The phone gives the room's id back right away, so your laptop
// isn't kept out, and a little later it leaves the room. Not while a file is on its way.
let asleep = false,
  dozeT = 0;
function doze() {
  if (!room || !active || asleep) return;
  asleep = true;
  if (peer?.id === PREFIX + room) conn?.open ? peer.disconnect() : closeRoom();
  dozeT = setTimeout(() => {
    if ([...boxes.values()].some(b => b.state === 'going')) return;
    const c = conn;
    if (c) lost(c);
    closeRoom();
  }, 15000);
}
function rouse() {
  if (!asleep) return;
  asleep = false;
  clearTimeout(dozeT);
  if (!conn?.open) enter();
  else if (peer?.disconnected && !peer.destroyed) peer.reconnect();
}
if (phone) document.addEventListener('visibilitychange', () => (document.hidden ? doze() : rouse()));
function sit(seat, at) {
  mem.us = { ...mem.us, seat: seat ? 1 : 0, seatAt: Math.min(at, Date.now()) };
  keep('us');
}
// Both in one seat: whoever chose it last keeps it. A device that only typed the code (-1) moves over.
function checkSeat(m) {
  if (m.seat !== 0 && m.seat !== 1) return; // version 2
  const mine = num(mem.us?.seatAt),
    theirs = num(m.seatAt);
  if (m.seat !== mySeat()) {
    if (mine < 0) sit(mySeat(), 1);
    return;
  }
  const [a, b] = [mem.history.length, num(m.seen)],
    keeps = mine !== theirs ? mine > theirs : a !== b ? a > b : dev > str(m.dev, 10);
  sit(keeps ? m.seat : 1 - m.seat, Math.max(mine, theirs, 1));
}
function enter() {
  clearTimeout(timer);
  if (asleep) return;
  const old = peer;
  peer = null;
  old?.destroy();
  const p = (peer = new Peer(PREFIX + room, SERVER));
  p.on('open', () => {
    if (p === peer && !conn) waiting();
  });
  p.on('connection', c => {
    if (c.label === 'moviedate-file') return; // files have their own channel, see incoming()
    const m = c.metadata || {},
      born = m.age >= 0 ? Date.now() - m.age : 0, // when that device was opened, in our clock
      who = whoIs(m),
      busy = conn?.open && conn.cid !== m.id && !(m.dev && conn.dev === m.dev) && Date.now() - lastSeen < 8000;
    if (who === 'me') return born > since ? handOver(c) : refuse(c, { t: 'moved' });
    if (who === '?') return refuse(c, { t: 'who', names: [them.name, myName] });
    if (busy) {
      if (!m.name) return refuse(c, { t: 'full' }); // version 2 can't tell whose device it is
      if (born <= (conn.born || 0)) return refuse(c, { t: 'moved' });
      conn.send({ t: 'moved' });
      const old = conn;
      setTimeout(() => old.close(), 1500);
      swapped = true;
      lost(old);
    }
    wire(c, m.id, m.dev);
    c.born = born;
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
      wire(
        p.connect(PREFIX + room, {
          reliable: true,
          metadata: { id: me, dev, name: myName, age: Date.now() - since },
        }),
      );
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
      if (p === peer && !p.destroyed && p.disconnected && !asleep)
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
        lists().forEach(send);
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
  if (swapped) for (const b of boxes.values()) stopBox(b, `${them.name} switched to another device. Send it again.`);
  const why = swapped ? `${them.name} switched to another device` : 'Connection lost, paused';
  typing(false);
  them.magnet = null;
  theirs.clear();
  if (S.playing) {
    S = { ...S, playing: false, hold: false, pos: target(), at: Date.now() };
    apply();
    toast(why);
  } else if (swapped) toast(why);
  swapped = false;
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
    if (mem.us && mem.us.partner !== them.name) remind('partner', them.name);
    if (m.dev && mem.us?.pdev !== m.dev) remind('pdev', str(m.dev, 10));
    checkSeat(m);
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
    sit(m.x, num(m.at) || Date.now());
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
    closeRoom();
    status('Movie Date is open on another device. Close it there.');
    later(12000);
  } else if (m.t === 'swap') swapped = true;
  else if (m.t === 'moved') stepBack('device');
  else if (m.t === 'over') takeOver(m);
  else if (m.t === 'who' && Array.isArray(m.names)) askWho(m.names.slice(0, 2).map(x => str(x, 20)));
}
const sendInfo = hello =>
  send({
    t: 'info',
    hello,
    name: myName,
    dev,
    seat: mySeat(),
    seatAt: num(mem.us?.seatAt),
    seen: mem.history.length,
    label: pack && chosen >= 0 ? titled() : '',
    files: !!helper,
    stickers: !!helper,
    titles: !!helper,
    magnet: pack ? { uri: pack.uri, i: chosen, n: turn.n, by: turn.by } : null,
    file: file && ready ? { name: file.name, dur: v.duration } : null,
  });
