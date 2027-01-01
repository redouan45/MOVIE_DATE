/* ---------- player controls ---------- */
const VOL = 'M4 9v6h4l5 5V4L8 9z',
  on = VOL + 'M15 8.5a4 4 0 0 1 0 7zM15 3.5v2a7 7 0 0 1 0 13v2a9 9 0 0 0 0-17z',
  off = VOL + 'M15.5 8.5l6 6-1.4 1.4-6-6zM20 8.500l1.4 1.400-6 6-1.400-1.400z';
function vol() {
  const m = $('mute').dataset.m === '1';
  v.volume = +$('vol').value;
  v.muted = m;
  $('vol').style.setProperty('--p', m ? 0 : $('vol').value);
  $('micon').setAttribute('d', m ? off : on);
  $('mute').setAttribute('aria-label', m ? 'Unmute' : 'Mute');
}
$('mute').onclick = () => {
  $('mute').dataset.m = $('mute').dataset.m === '1' ? '' : '1';
  vol();
};
$('vol').oninput = () => {
  $('mute').dataset.m = '';
  vol();
  savePref('vol', +$('vol').value);
};
vol();
// Screen fit: Fit keeps the whole picture (black bars), Fill zooms to fill the screen, Stretch distorts, 16:9 and 4:3 force a shape.
const CROPS = [
  ['fit', 'Fit', 'whole picture'],
  ['fill', 'Fill', 'fills the screen'],
  ['stretch', 'Stretch', 'fills, distorted'],
  ['r169', '16:9', ''],
  ['r43', '4:3', ''],
];
function setCrop(mode, silent) {
  const m = CROPS.find(c => c[0] === mode) || CROPS[0];
  stage.dataset.crop = m[0];
  if (chip?.on) phone.movieFit(m[0]);
  remind('crop', m[0]);
  $('crop').setAttribute('aria-label', 'Screen fit: ' + m[1]);
  $('crop').title = 'Screen fit: ' + m[1];
  if (!silent) toast(`Screen: ${m[1]}${m[2] ? ' (' + m[2] + ')' : ''}`);
}
$('crop').onclick = () => {
  const i = CROPS.findIndex(c => c[0] === (stage.dataset.crop || 'fit'));
  setCrop(CROPS[(i + 1) % CROPS.length][0]);
};
$('full').onclick = () => {
  if (fullNow()) return leaveFull();
  if (stage.requestFullscreen)
    stage
      .requestFullscreen()
      .then(() => screen.orientation?.lock?.('landscape').catch(() => {}))
      .catch(() => {});
  else if (stage.webkitRequestFullscreen) stage.webkitRequestFullscreen();
  else v.webkitEnterFullscreen?.();
};
// The phone app fills the whole screen, also around the camera, and says how much room that takes, so no button ends up there.
window.phoneEdges = (left, right) => {
  stage.style.setProperty('--left', left + 'px');
  stage.style.setProperty('--right', right + 'px');
};
let it = 0;
const wake = () => {
  stage.classList.remove('idle');
  clearTimeout(it);
  it = setTimeout(() => {
    if (
      S.playing &&
      !drag &&
      $('ccp').hidden &&
      $('epp').hidden &&
      !(stage.contains($('msg')) && document.activeElement === $('msg'))
    )
      stage.classList.add('idle');
  }, 3000);
};
// On a touchscreen, the first tap only brings hidden controls back; it doesn't press what's under it.
let swallow = false;
stage.addEventListener(
  'pointerdown',
  e => {
    swallow = e.pointerType === 'touch' && stage.classList.contains('idle');
  },
  true,
);
stage.addEventListener(
  'click',
  e => {
    if (swallow) {
      swallow = false;
      e.stopPropagation();
      e.preventDefault();
    }
  },
  true,
);
for (const x of ['pointermove', 'pointerdown', 'focusin']) stage.addEventListener(x, wake);
v.addEventListener('click', () => {
  if (matchMedia('(hover:hover)').matches) toggle();
});
stage.ondblclick = e => {
  if (e.target === v) $('full').click();
};
// After a mouse click, give the keyboard back to the shortcuts.
document.addEventListener('click', e => {
  if (e.detail) e.target.closest('#stage button, aside button')?.blur();
});
addEventListener('keydown', e => {
  if (
    view !== 'watch' ||
    document.querySelector('dialog[open]') ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    /INPUT|BUTTON|SELECT/.test(e.target.tagName)
  )
    return;
  if (/^[1-9]$/.test(e.key)) {
    react(EMO[e.key - 1][0], e.shiftKey);
    return;
  }
  const f = {
    Enter: () => $('msg').focus(),
    t: () => $('msg').focus(),
    ' ': toggle,
    k: toggle,
    ArrowLeft: () => jump(-10),
    ArrowRight: () => jump(10),
    f: () => $('full').click(),
    m: () => $('mute').click(),
  }[e.key];
  if (f) {
    e.preventDefault();
    wake();
    f();
  }
});
function subtitle(t) {
  const at = t - subOff,
    now = [];
  for (const c of cues) if (at >= c.a && at < c.b) now.push(c.x);
  return now.join('\n');
}
function paint() {
  const d = dur(),
    t = drag ? +$('seek').value : Math.min(here(), d || 1e9);
  put($('sub'), subtitle(t));
  if (S.playing && stage.classList.contains('idle')) return; // the controls are hidden
  if (+$('seek').max !== (d || 1)) $('seek').max = d || 1;
  if (!drag && (Math.abs($('seek').value - t) > d / 2000 || !t)) $('seek').value = t;
  const p = String(d ? Math.round(Math.min(1, t / d) * 2000) / 2000 : 0);
  if ($('seek').style.getPropertyValue('--p') !== p) $('seek').style.setProperty('--p', p);
  const ck = `${fmt(t)}|${fmt(d)}`;
  if ($('clock').dataset.t !== ck) {
    $('clock').dataset.t = ck;
    $('clock').replaceChildren(
      make('span', { textContent: fmt(t) }),
      make('span', { className: 'of', textContent: ' / ' }),
      make('span', { textContent: fmt(d) }),
    );
  }
  attr($('picon'), 'd', S.playing ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 4l13 8-13 8z');
  attr($('play'), 'aria-label', S.playing ? 'Pause' : 'Play');
  const nx = !S.playing && ready && $('epp').hidden && $('ccp').hidden && d && t > d - 1.5 ? upNext() : null;
  $('next').hidden = !nx;
  if (nx) put($('next'), `Next: ${label(nx)}`);
  if (!S.playing) stage.classList.remove('idle');
}
setInterval(() => {
  if (view === 'watch') paint();
}, 150);
setInterval(() => {
  if (view === 'watch') showMode();
}, 700);
