/* Settings. {} uses the free public PeerJS server, only to introduce the two browsers.
   To run your own: {host:'example.com',port:443,secure:true,path:'/'} */
const SERVER = window.PEER_CONFIG || {};
const PREFIX = 'moviedate-v2-';

const $ = id => document.getElementById(id);
let cfg = { buffer: 45, cushion: 6, always: 0 };
const v = $('v'),
  stage = $('stage'),
  phone = window.MovieDatePhone,
  tv = !!phone?.tv?.(); // the same app, on a TV
// Missing in Safari before 14 and in old Android WebViews.
Element.prototype.replaceChildren ??= function (...all) {
  this.textContent = '';
  this.append(...all);
};
if (phone) document.documentElement.classList.add('phone');
if (tv) document.documentElement.classList.add('tv');
// Browsers from before 2021 don't know these. A TV's WebView can be that old.
if (!window.CSS?.supports('aspect-ratio', '1')) document.documentElement.classList.add('no-ratio');
{
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute';
  row.append(document.createElement('i'), document.createElement('i'));
  document.body.append(row);
  if (row.scrollHeight !== 1) document.documentElement.classList.add('no-gap');
  row.remove();
}
// Writes only what's different, so the browser has nothing to draw again when nothing changed.
const put = (el, text) => {
  if (el.textContent !== text) el.textContent = text;
};
const attr = (el, name, x) => {
  if (el.getAttribute(name) !== x) el.setAttribute(name, x);
};
// Full screen has another name in Safari before 16.4.
const fullNow = () => document.fullscreenElement || document.webkitFullscreenElement || null;
const leaveFull = () => (document.exitFullscreen || document.webkitExitFullscreen).call(document);
// Asks the program on this device. The header shows it's this page asking, not another website.
const engine = (where, more) => fetch(where, { headers: { 'x-movie-date': '1' }, ...more });
const tellEngine = (where, body, more) => engine(where, { method: 'POST', body, ...more });
const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, x) {
    try {
      localStorage.setItem(k, x);
    } catch {}
  },
};
const rand = n =>
  [...crypto.getRandomValues(new Uint8Array(n))].map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join('');
const me = rand(10),
  dev = store.get('moviedate:dev') || rand(10);
store.set('moviedate:dev', dev);
const fmt = s => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600),
    m = Math.floor(s / 60) % 60,
    x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};

let myName = '',
  room = '',
  peer = null,
  conn = null,
  timer = 0,
  lastSeen = 0;
let them = { name: 'Your partner', known: false, file: null, magnet: null };
let file = null,
  ready = false;
let S = { playing: false, pos: 0, at: 0, rev: 0, by: me }; // the shared playback state; "at" is in this device's clock
let offset = null,
  samples = []; // partner's clock minus ours
