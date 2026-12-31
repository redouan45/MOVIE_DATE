/* ---------- on a TV: everything with the remote ---------- */
// During a movie nothing is selected and the buttons work on the movie itself. Up and down bring up something to select.
const onTv = x => window.MovieDatePhone?.[x]; // what the app offers there
const tvSeen = e => {
  const r = e.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
};
// The part of the screen the arrows stay in.
function tvScope() {
  if ($('pick').open) return [$('pick')];
  if ($('set').open) return [$('set')];
  if ($('app').hidden) return [$('pair')];
  if ($('app').classList.contains('chat')) return [document.querySelector('aside')];
  if (view === 'watch') {
    for (const id of ['ccp', 'epp']) if (!$(id).hidden) return [$(id)];
    return ready ? [$('bar')] : [$('wait')];
  }
  return [view === 'home' ? $('homev') : $('infov'), $('top')];
}
const tvAll = () =>
  tvScope()
    .flatMap(x => [...x.querySelectorAll('button:not(:disabled), select, input')])
    .filter(e => e.type !== 'file' && tvSeen(e));
const tvPlace = () => [tvScope()[0].id || 'chat', view === 'info' ? steps.length : ''].join();
const tvName = e => e.id || e.dataset.x || e.dataset.id || e.getAttribute('aria-label') || e.textContent;
const tvMovie = () => view === 'watch' && ready && tvScope()[0] === $('bar');
const tvLast = new Map(); // what was selected on each screen
let tvWas = '', // the screen we were on
  tvAuto = null, // selected by itself, no button pressed since
  tvTyping = false; // the keyboard is open
function tvPick(e) {
  if (!e) return;
  e.focus({ preventScroll: true });
  // The last button of a screen shows what's above it too, like the picture at the top of the home screen.
  const box = e.closest('#homev, #infov, #setl, .pop, #pickl, #pair, #stks');
  if (box) {
    const r = e.getBoundingClientRect(),
      b = box.getBoundingClientRect();
    if (box.id === 'homev' && e.closest('#mform')) box.scrollTop = 0;
    else box.scrollTop += r.top + r.height / 2 - b.top - b.height / 2;
  }
}
addEventListener('focusin', e => {
  if (!tv || !tvScope().some(x => x.contains(e.target))) return;
  tvLast.set(tvPlace(), { name: tvName(e.target), at: tvAll().indexOf(e.target) });
});
// Selects something when nothing is: on a new screen, or after a list was drawn again.
function tvSettle() {
  const now = document.activeElement,
    place = tvPlace(),
    moved = place !== tvWas;
  tvWas = place;
  if (now && now !== document.body && tvSeen(now) && tvScope().some(x => x.contains(now))) {
    // A movie's page is still filling up. Its main button comes last, and that's the one you want.
    const main = view === 'info' && now === tvAuto && !now.closest('.main') && $('ibtns').querySelector('.main');
    return main && tvSeen(main) ? tvPick(main) : undefined;
  }
  if (tvMovie()) return now?.blur();
  const all = tvAll(),
    was = tvLast.get(place);
  if (!all.length) return;
  const own = all.filter(e => tvScope()[0].contains(e)),
    again = was && (own.find(e => tvName(e) === was.name) || (moved ? null : own[Math.min(was.at, own.length - 1)]));
  if (again) return tvPick(again);
  if (view === 'info' && !own.length && moved) return; // it's still looking
  const first = {
    homev: own.find(e => e.closest('#inv, #upd, #nowbox, .cards')) || $('magnet'),
    set: own.find(e => e.closest('#setl')),
    ccp: own.find(e => e.getAttribute('aria-pressed') === 'true'),
    epp: own.find(e => e.hasAttribute('aria-current')),
    infov: own.find(e => e.closest('.main')),
  }[tvScope()[0].id];
  tvAuto = first || own[0] || all[0];
  tvPick(tvAuto);
}
// The nearest one in that direction. Left and right stay on the same line.
function tvMove(key) {
  const from = document.activeElement,
    a = from.getBoundingClientRect(),
    side = key === 'ArrowLeft' || key === 'ArrowRight',
    back = key === 'ArrowLeft' || key === 'ArrowUp';
  const [lo, hi, low, high] = side ? ['left', 'right', 'top', 'bottom'] : ['top', 'bottom', 'left', 'right'];
  let best = null,
    least = Infinity;
  for (const e of tvAll()) {
    if (e === from) continue;
    const b = e.getBoundingClientRect(),
      gap = back ? a[lo] - b[hi] : b[lo] - a[hi],
      ahead = back ? a[lo] + a[hi] > b[lo] + b[hi] : a[lo] + a[hi] < b[lo] + b[hi],
      off = Math.max(0, a[low] - b[high], b[low] - a[high]);
    if (!ahead || gap < -Math.min(a[hi] - a[lo], b[hi] - b[lo]) / 2 || (side && off > 0)) continue;
    const score = Math.max(0, gap) + off * 0.6 + Math.abs(a[low] + a[high] - b[low] - b[high]) * 0.02;
    if (score < least) [best, least] = [e, score];
  }
  // Coming to the tabs, you start at the one that's open.
  if (!side && best?.closest('#tabs')) best = document.querySelector('#tabs [aria-selected="true"]') || best;
  if (best) return (tvPick(best), true);
  if (!side) from.closest('#homev, #infov, #setl, .pop')?.scrollBy(0, back ? -160 : 160); // more to read
  return false;
}
// A TV has no list that opens from a menu, so it gets one of our own.
function tvChoose(s) {
  const done = i => {
    $('pick').close();
    tvPick(s.id ? $(s.id) : s);
    if (i === s.selectedIndex) return;
    s.selectedIndex = i;
    s.dispatchEvent(new Event('change', { bubbles: true }));
  };
  $('pickh').textContent = s.closest('label')?.querySelector('span')?.textContent || '';
  $('pickl').replaceChildren(
    ...[...s.options].map((o, i) => {
      const b = make('button', { type: 'button', textContent: o.textContent, onclick: () => done(i) });
      b.setAttribute('aria-pressed', i === s.selectedIndex);
      return b;
    }),
  );
  $('pick').showModal();
  tvPick($('pickl').children[s.selectedIndex]);
}
function tvType(e) {
  tvTyping = true;
  onTv('keyboard')?.call(phone);
  e.select?.();
}
function tvDone(e) {
  tvTyping = false;
  if (e.id === 'name') return tvPick($('code'));
  if (e.id === 'code' && e.value.trim()) return $('join').click();
  if (e.closest('#setl') && !e.closest('.addon')) {
    e.blur();
    tvPick(e.id ? $(e.id) : e);
    return;
  }
  return false; // the page has its own answer
}
// The app says when the keyboard opens and closes.
window.tvKeyboard = on => {
  if (!on && tvTyping) {
    tvTyping = false;
    if ($('talk').contains(document.activeElement) && view === 'watch' && !$('msg').value) tvLeave();
  }
};
// Back to only the movie.
function tvLeave() {
  tvTyping = false;
  stage.classList.remove('saying');
  showStickers(false);
  document.activeElement?.blur();
  if (S.playing) stage.classList.add('idle');
}
// Answers true when there was something to close.
function tvBack() {
  if ($('pick').open) return ($('pick').close(), true);
  if (!tvMovie() || document.activeElement === document.body) return false;
  if (!$('stks').hidden) {
    showStickers(false);
    tvPick($('stkb'));
  } else tvLeave();
  return true;
}
const tvMedia = {
  MediaPlayPause: () => toggle(),
  MediaPlay: () => S.playing || toggle(),
  MediaPause: () => S.playing && toggle(),
  MediaRewind: () => jump(-10),
  MediaFastForward: () => jump(10),
  MediaTrackNext: () => $('next').hidden || $('next').click(),
};
// A button that's held down repeats itself, and on a slow TV a short press can look like that too. Without a limit,
// one press could skip to the end of the movie.
let tvLately = 0;
function tvTooSoon(held, pause) {
  const now = performance.now();
  if (held && now - tvLately < pause) return true;
  tvLately = now;
  return false;
}
window.tvMediaKey = (k, held) => {
  if (view !== 'watch' || !ready) return;
  if (held && !/Rewind|Forward/.test(k)) return;
  if (tvTooSoon(held, 250)) return;
  wake();
  tvMedia[k]?.();
};
let tvHeld = null; // a reaction whose button is still down
function tvKey(e) {
  tvAuto = null;
  const k = e.key,
    now = document.activeElement,
    text = now?.tagName === 'INPUT' && now.type !== 'range';
  if (tvMedia[k]) return (window.tvMediaKey(k, e.repeat), true);
  if (/^Arrow/.test(k)) {
    if (tvTooSoon(e.repeat, tvMovie() ? 250 : 120)) return true;
    tvTyping = false; // the keyboard would have kept it
    if (tvMovie()) {
      wake();
      const side = { ArrowLeft: -10, ArrowRight: 10 }[k];
      if (now === document.body || !$('bar').contains(now)) {
        if (side) jump(side);
        else tvPick(k === 'ArrowUp' ? $('emo').firstChild : $('play'));
        return true;
      }
      if (side && now === $('seek')) return (jump(side), true);
      if (!tvMove(k) && k === 'ArrowUp') tvLeave();
      return true;
    }
    tvSettle();
    if (document.activeElement === now) tvMove(k);
    return true;
  }
  if (k !== 'Enter') return false;
  if (e.repeat) return true;
  if (text) return tvTyping ? tvDone(now) !== false : (tvType(now), true);
  if (tvMovie() && (now === document.body || now === $('seek') || !$('bar').contains(now))) {
    wake();
    if (!$('tap').hidden) $('tap').click();
    else if (!$('next').hidden) $('next').click();
    else toggle();
    return true;
  }
  if (!now || now === document.body) return (tvSettle(), true);
  if (now.tagName === 'SELECT') return (tvChoose(now), true);
  if (now.closest('#emo [data-x], #stks [data-id]')) {
    tvHeld = now;
    now.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  } else now.click();
  setTimeout(tvSettle, 0);
  return true;
}
if (tv) {
  addEventListener(
    'keydown',
    e => {
      if (!tvKey(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  addEventListener(
    'keyup',
    e => {
      if (e.key !== 'Enter' || !tvHeld) return;
      const b = tvHeld;
      tvHeld = null;
      b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      b.click();
      wake();
    },
    true,
  );
  const talk = make('button', { type: 'button', id: 'tvsay' });
  talk.innerHTML = $('chatbtn').querySelector('svg').outerHTML;
  talk.firstChild.classList.add('line');
  talk.setAttribute('aria-label', 'Write a message');
  talk.onclick = () => {
    stage.classList.add('saying');
    tvPick($('msg'));
    tvType($('msg'));
  };
  $('cc').before(talk);
  $('msg').addEventListener('blur', () => stage.classList.remove('saying'));
  $('tap').textContent = 'Press OK to start';
  let lit = null;
  setInterval(() => {
    if (tvMovie() && stage.classList.contains('idle') && document.activeElement !== document.body) tvLeave();
    tvSettle();
    const on = view === 'watch' && (S.playing || !!S.hold || !ready);
    if (on !== lit) onTv('awake')?.call(phone, (lit = on)); // otherwise the TV may rest
  }, 300);
}
