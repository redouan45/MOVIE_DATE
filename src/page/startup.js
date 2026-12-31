/* ---------- first time, and starting up ---------- */
const clean = x =>
    (x.split('#').pop() || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 14),
  pretty = x => x.replace(/(.{5})(?=.)/g, '$1-');
const copyCode = async () => {
  try {
    await navigator.clipboard.writeText(pretty(room || mem.us.room));
    toast('Code copied');
  } catch {
    toast(`Your code is ${pretty(room || mem.us.room)}`);
  }
};
let pending = null;
window.openMagnet = u => {
  if (/^magnet:\?/.test(u)) room ? look(u) : (pending = u);
};
function begin() {
  myName = mem.us.name;
  room = mem.us.room;
  // Version 2 could take your own other device for your partner.
  them.known = !!mem.us.partner && !equal(mem.us.partner, myName);
  them.name = them.known ? mem.us.partner : 'Your partner';
  store.set('moviedate:name', myName);
  $('pair').hidden = true;
  $('app').hidden = false;
  size1();
  setCrop(mem.us?.crop || 'fit', true);
  status('Connecting…');
  setView('home');
  since = Date.now();
  enter();
  if (pending) {
    look(pending);
    pending = null;
  }
}
$('enter').onsubmit = e => {
  e.preventDefault();
  if ($('step1').hidden) return begin();
  const c = clean($('code').value);
  if (c) return $('join').click();
  mem.us = {
    ...mem.us,
    name: $('name').value.trim() || 'Me',
    room: rand(10),
    partner: '',
    pdev: '',
    seat: 0,
    seatAt: 1,
  };
  keep('us');
  flush();
  $('step1').hidden = true;
  $('step2').hidden = false;
  $('bigcode').textContent = pretty(mem.us.room);
};
$('join').onclick = () => {
  if (!$('enter').reportValidity()) return;
  const c = clean($('code').value),
    bad = c.length !== 10;
  $('pairmsg').hidden = !bad;
  $('pairmsg').textContent = 'That code isn’t complete. It has 10 letters and numbers.';
  if (bad) return $('code').focus();
  mem.us = { ...mem.us, name: $('name').value.trim() || 'Me', room: c, partner: '', pdev: '', seat: 1, seatAt: -1 };
  keep('us');
  flush();
  begin();
};
$('codecopy').onclick = copyCode;
$('goin').onclick = begin;
function leave() {
  mem.us = { ...mem.us, room: '', partner: '', pdev: '' };
  keep('us');
  flush();
  setTimeout(() => location.reload(), 500);
}
// Only one tab at a time: two would both try to sit in your seat.
const tabs = window.BroadcastChannel ? new BroadcastChannel('movie-date') : null;
let active = false,
  taken = null;
if (tabs)
  tabs.onmessage = e => {
    if (e.data === 'anyone' && active) tabs.postMessage(going() ? 'busy' : 'yes');
    else if (e.data === 'yes' || e.data === 'busy') taken?.(e.data);
    else if (e.data === 'mine') stepBack();
  };
// why: 'device' when you're using your other device, otherwise another tab here took over
function stepBack(why) {
  if (!active) return;
  active = false;
  track();
  flush();
  try {
    sessionStorage.setItem('moved', why || 1);
  } catch {}
  peer?.destroy();
  if (!why) window.close();
  setTimeout(() => location.reload(), 300);
}
// For the program's own window. goodbye: leave properly before closing, unless a file is still being sent.
window.goodbye = sure => {
  if (!sure && [...boxes.values()].some(b => b.state === 'going')) return 'busy';
  active = false;
  if (going()) v.pause();
  track();
  flush();
  peer?.destroy();
  return 'ok';
};
window.takeLink = async () => {
  try {
    const x = await (await engine('link')).json();
    if (x.uri) window.openMagnet(x.uri);
  } catch {}
};
// Opened by clicking a magnet link, or Update in the menu bar: this tab takes over, unless a movie is playing in the other one.
const byLink = /^#(link|update)$/.test(location.hash);
if (byLink) {
  history.replaceState(null, '', location.pathname);
  try {
    sessionStorage.removeItem('moved');
  } catch {}
}
async function alone() {
  let moved = '';
  try {
    moved = sessionStorage.getItem('moved') || '';
  } catch {}
  const other =
    tabs &&
    !moved &&
    (await new Promise(ok => {
      taken = ok;
      tabs.postMessage('anyone');
      setTimeout(() => ok(false), 300);
    }));
  if (byLink && other === 'yes') {
    tabs.postMessage('mine');
    await nap(600);
  } else if (moved === 'device' || (tabs && (moved || other))) {
    $('pair').hidden = false;
    $('step1').hidden = true;
    $('pairmsg').hidden = false;
    await new Promise(ok =>
      $('pairmsg').replaceChildren(
        other === 'busy'
          ? 'A movie is playing in another tab.'
          : moved === 'device'
            ? 'You’re using Movie Date on your other device.'
            : 'Movie Date is already open somewhere else on this device.',
        make('button', {
          type: 'button',
          className: 'main',
          textContent: 'Use it here instead',
          style: 'display:block;margin-top:12px',
          onclick: ok,
        }),
      ),
    );
    try {
      sessionStorage.removeItem('moved');
    } catch {}
    tabs?.postMessage('mine');
    await nap(600);
    $('pair').hidden = $('pairmsg').hidden = true;
    $('step1').hidden = false;
  }
  active = true;
}
let claimed = false; // before that, the engine still names the page that was open last
const stillFront = async () => {
  const sure = active && claimed;
  try {
    const x = await (await fetch('here/' + (active ? me : ''))).json();
    if (sure && active && x.front && x.front !== me) stepBack();
  } catch {}
};
setInterval(() => {
  if (helper) stillFront();
}, 2000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && helper) fetch('here').catch(() => {});
});
// The phone knows when it's on mobile data, and the engine needs to know too.
let phoneData = false;
function watchData() {
  if (!phone?.metered) return;
  const look = () => {
    const now = phone.metered();
    if (now !== cfg.metered)
      tellEngine('net', JSON.stringify({ metered: now })).then(
        () => (cfg.metered = now),
        () => {},
      );
    phoneData = now;
  };
  look();
  setInterval(look, 5000);
}
(async () => {
  await alone();
  $('name').value = store.get('moviedate:name') || '';
  try {
    const x = await (await fetch('hello')).json();
    if (x.helper !== 'movie-date') throw 0;
    helper = x;
    mem = { ...mem, ...(await (await fetch('memory')).json()) };
    cfg = await (await fetch('settings')).json();
  } catch {
    $('pair').hidden = false;
    $('step1').hidden = true;
    $('pairmsg').hidden = false;
    $('pairmsg').textContent = 'Open the Movie Date program on this device, then use the page it opens.';
    return;
  }
  watchData();
  loadStickers();
  oldAddons();
  checkAddons();
  try {
    took(await (await fetch('ready')).json());
  } catch {}
  if (cfg.missing) toast(NOFOLDER());
  try {
    const { wait } = await (await tellEngine('claim/' + me)).json();
    claimed = true;
    if (wait) await nap(2600);
  } catch {} // another browser had it open: let it step back first
  if (byLink) await takeLink();
  if (mem.us?.room && mem.us.name) begin();
  else {
    if (mem.us?.name) $('name').value = mem.us.name;
    $('pair').hidden = false;
  }
})();
addEventListener('beforeunload', () => peer?.destroy());
addEventListener('pagehide', () => {
  if (helper) fetch('gone/' + me, { keepalive: true }).catch(() => {});
});
