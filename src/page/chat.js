/* ---------- chat and screen ---------- */
function say(x, cls) {
  const p = document.createElement('p');
  p.className = cls;
  p.dir = 'auto';
  p.textContent = x;
  if (cls !== 'sys' && ready) {
    const t = document.createElement('time');
    t.textContent = `at ${fmt(here())}`;
    p.append(t);
  }
  $('log').append(p);
  $('log').scrollTop = 1e9;
}
// Messages float over the movie, so they're seen in full screen too.
function bubble(x, mine) {
  const p = document.createElement('p');
  p.dir = 'auto';
  if (mine) p.className = 'me';
  else {
    const b = document.createElement('b');
    b.textContent = them.name;
    p.append(b);
  }
  p.append(x);
  $('bubs').append(p);
  while ($('bubs').childElementCount > 4) $('bubs').firstChild.remove();
  setTimeout(() => p.remove(), 8000);
}
let ty = 0;
function typing(on) {
  clearTimeout(ty);
  $('typing').hidden = !on;
  $('typing').textContent = `${them.name} is typing…`;
  if (on) ty = setTimeout(() => typing(false), 3500);
}
let tt = 0;
let hush = false; // while your other device hands over its lists
function toast(x) {
  if (hush) return;
  // Dialogs and full screen cover everything else, so the message goes inside them.
  (document.querySelector('dialog[open]') || (fullNow() === stage ? stage : document.body)).append($('toast'));
  $('toast').textContent = x;
  $('toast').classList.add('on');
  clearTimeout(tt);
  tt = setTimeout(() => $('toast').classList.remove('on'), 4000);
}
function fly(x, big, who) {
  const s = document.createElement('span');
  s.className = 'fly' + (big ? ' big' : '');
  if (x === 'cat') s.append(make('i', { className: 'cat' }));
  else if (x.id) s.append(sticker(x));
  else s.textContent = x;
  s.style.left = 8 + Math.random() * (big ? 60 : 78) + '%';
  if (who) {
    const n = document.createElement('small');
    n.textContent = who;
    s.append(n);
  }
  stage.append(s);
  setTimeout(() => s.remove(), big ? 3600 : 2800);
}
// The message box lives in the side panel, and moves onto the movie when the panel isn't visible.
const over = () => view === 'watch' && (tv || !!fullNow() || $('app').classList.contains('solo'));
function dock() {
  const o = over(),
    to = o ? $('bar') : document.querySelector('aside');
  if ($('talk').parentNode !== to) o ? to.prepend($('talk')) : to.append($('talk'));
  (o ? stage : document.querySelector('aside')).insertBefore($('typing'), o ? $('bar') : $('talk'));
  const whole = fullNow() === stage || (tv && o);
  (whole ? stage : document.body).append($('toast'));
  stage.classList.toggle('docked', o);
  stage.classList.toggle('whole', whole);
  wake();
}
for (const x of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(x, dock);
$('shut').onclick = () => {
  $('app').classList.remove('chat');
  if (view === 'watch') $('app').classList.add('solo');
  dock();
};
$('chatbtn').onclick = () => {
  if (view === 'watch') $('app').classList.toggle('solo');
  else $('app').classList.toggle('chat');
  dock();
  unread(0);
  $('toast').classList.remove('on');
  $('log').scrollTop = 1e9;
};
// Counts messages that arrived while the chat wasn't on screen.
let missed = 0;
function unread(n) {
  missed = n === 0 || $('log').offsetParent ? 0 : missed + 1;
  $('unread').textContent = missed;
  $('unread').hidden = !missed;
  if (missed && view !== 'watch') {
    const p = $('log').lastChild;
    toast(`${them.name}: ${p?.firstChild?.textContent || 'sent something'}`);
  }
}
$('chat').onsubmit = e => {
  e.preventDefault();
  const x = $('msg').value.trim();
  if (!x) return $('msg').blur();
  if (!conn?.open) return toast('Your partner isn’t connected yet');
  send({ t: 'chat', x });
  say(x, 'me');
  if (over()) {
    bubble(x, true);
    $('msg').blur();
  }
  $('msg').value = '';
};
let typed = 0;
$('msg').addEventListener('input', () => {
  if ($('msg').value && Date.now() - typed > 1500) {
    typed = Date.now();
    send({ t: 'typing' });
  }
});
const react = (x, big) => {
  fly(x, big);
  send({ t: 'emo', x: x.id || x, big });
};
$('emo').innerHTML = EMO.map(
  ([x, l], i) =>
    `<button type="button" title="${l} (${i + 1}). Hold for a big one." aria-label="${l}" data-x="${x}">${x === 'cat' ? '<i class="cat"></i>' : x}</button>`,
).join('');
$('emo').append(
  make('button', {
    type: 'button',
    id: 'stkb',
    title: 'Your stickers',
    innerHTML:
      '<svg class="line" viewBox="0 0 24 24"><path d="M20 13V6.500A2.500 2.500 0 0 0 17.500 4h-11A2.500 2.500 0 0 0 4 6.500v11A2.500 2.500 0 0 0 6.500 20H13zM13 20v-4.500a2.500 2.500 0 0 1 2.500-2.500H20M8.500 9.500v.1M14.500 9.500v.1M8 13q1.500 2 3.500 2"/></svg>',
    onclick: () => showStickers($('stks').hidden),
  }),
);
$('stkb').setAttribute('aria-label', 'Your stickers');
$('stkb').setAttribute('aria-expanded', false);
// Tap for a small one, hold for a big one.
function tapOrHold(box, name, go) {
  let timer = 0,
    down = null;
  const btn = e => e.target.closest(`button[data-${name}]`),
    up = () => {
      clearTimeout(timer);
      down = null;
    };
  box.onpointerdown = e => {
    const b = btn(e);
    if (!b) return;
    down = b;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (down !== b) return;
      down = null;
      b.dataset.big = 1;
      go(b.dataset[name], true);
    }, 450);
  };
  box.onpointerup = box.onpointercancel = box.onpointerleave = up;
  box.oncontextmenu = e => e.preventDefault();
  box.onclick = e => {
    const b = btn(e);
    if (!b) return;
    if (b.dataset.big) return void delete b.dataset.big;
    go(b.dataset[name], false);
    if (e.detail) b.blur();
  };
}
tapOrHold($('emo'), 'x', react);
tapOrHold($('stks'), 'id', reactSticker);
