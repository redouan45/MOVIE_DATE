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
function toast(x) {
  // Settings and full screen cover everything else, so the message goes inside them.
  ($('set').open ? $('set') : document.fullscreenElement === stage ? stage : document.body).append($('toast'));
  $('toast').textContent = x;
  $('toast').classList.add('on');
  clearTimeout(tt);
  tt = setTimeout(() => $('toast').classList.remove('on'), 4000);
}
function fly(x, big, who) {
  const s = document.createElement('span');
  s.className = 'fly' + (big ? ' big' : '');
  if (x === 'cat') s.append(make('i', { className: 'cat' }));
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
const over = () => view === 'watch' && (!!document.fullscreenElement || $('app').classList.contains('solo'));
function dock() {
  const o = over(),
    to = o ? $('bar') : document.querySelector('aside');
  if ($('talk').parentNode !== to) o ? to.prepend($('talk')) : to.append($('talk'));
  (o ? stage : document.querySelector('aside')).insertBefore($('typing'), o ? $('bar') : $('talk'));
  (document.fullscreenElement === stage ? stage : document.body).append($('toast'));
  stage.classList.toggle('docked', o);
  wake();
}
document.addEventListener('fullscreenchange', dock);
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
  send({ t: 'emo', x, big });
};
$('emo').innerHTML = EMO.map(
  ([x, l], i) =>
    `<button type="button" title="${l} (${i + 1}). Hold for a big one." aria-label="${l}" data-x="${x}">${x === 'cat' ? '<i class="cat"></i>' : x}</button>`,
).join('');
// Tap for a small reaction, hold for a big one.
let held0 = 0,
  heldBtn = null;
const btn = e => e.target.closest('#emo button');
$('emo').onpointerdown = e => {
  const b = btn(e);
  if (!b) return;
  heldBtn = b;
  clearTimeout(held0);
  held0 = setTimeout(() => {
    if (heldBtn === b) {
      heldBtn = null;
      b.dataset.big = 1;
      react(b.dataset.x, true);
    }
  }, 450);
};
$('emo').onpointerup =
  $('emo').onpointercancel =
  $('emo').onpointerleave =
    () => {
      clearTimeout(held0);
      heldBtn = null;
    };
$('emo').oncontextmenu = e => e.preventDefault();
$('emo').onclick = e => {
  const b = btn(e);
  if (!b) return;
  if (b.dataset.big) return void delete b.dataset.big;
  react(b.dataset.x, false);
  if (e.detail) b.blur();
};
