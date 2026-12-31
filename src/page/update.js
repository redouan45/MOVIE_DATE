/* ---------- new versions ---------- */
let upd = {},
  updT = 0,
  updSure = false;
const LATER = 'moviedate:later';
async function askUpdate(what) {
  try {
    const r = await (what ? tellEngine('update/' + what, '{}') : fetch('update'));
    if (r.ok) upd = await r.json();
  } catch {
    if (upd.state === 'swapping') return backAgain();
  }
  if (upd.state === 'fetched') installIt();
  drawUpdate();
  clearTimeout(updT);
  updT = setTimeout(askUpdate, /ing$/.test(upd.state) ? 500 : 60e3);
}
// On a TV: Android asks whether to install it. Only asked by itself once.
let installing = '';
function installIt() {
  if (installing === upd.latest || !tv) return;
  installing = upd.latest;
  track();
  flush();
  phone.install(upd.file);
}
window.notInstalled = why => toast(why || 'The new version wasn’t installed.');
// The program is being swapped. When it answers again, this page starts over with it.
async function backAgain() {
  for (let i = 0; i < 240; i++) {
    await new Promise(r => setTimeout(r, 1000));
    try {
      if ((await fetch('hello')).ok) return location.reload();
    } catch {}
  }
  $('upd').firstChild.textContent = 'Movie Date hasn’t come back. Open it again from your Applications folder.';
}
function drawUpdate() {
  const [p, go, later] = $('upd').children,
    working = /ing$/.test(upd.state);
  $('upd').hidden = !upd.latest || (!working && store.get(LATER) === upd.latest);
  p.textContent = working
    ? {
        downloading: `Downloading ${upd.latest}, ${Math.floor(upd.got * 100)}%`,
        checking: 'Checking the new version…',
        swapping: 'Movie Date is restarting with the new version…',
      }[upd.state]
    : upd.state === 'failed'
      ? upd.error
      : updSure
        ? 'This stops the movie for a minute. Update now?'
        : `Movie Date ${upd.latest} is ready`;
  if (upd.state === 'fetched')
    p.textContent = `Movie Date ${upd.latest} is downloaded. Open Movie Date again after installing it.`;
  go.textContent =
    upd.state === 'fetched' ? 'Install' : !upd.itself ? 'Download' : upd.state === 'failed' ? 'Try again' : 'Update';
  go.hidden = later.hidden = working;
}
function startUpdate() {
  if (!upd.latest) return;
  if (upd.state === 'fetched') return ((installing = ''), installIt());
  if (!upd.itself && phone) return phone.openLink(upd.url);
  if (upd.itself && ready && pack && !updSure) {
    updSure = true;
    return drawUpdate();
  }
  updSure = false;
  if (upd.itself) track();
  flush();
  askUpdate('go');
}
$('upd').children[1].onclick = startUpdate;
$('upd').children[2].onclick = () => {
  store.set(LATER, upd.latest);
  updSure = false;
  drawUpdate();
};
async function checkUpdate() {
  store.set(LATER, '');
  await askUpdate('check');
  toast(upd.latest ? `Movie Date ${upd.latest} is ready` : upd.error || `You have the newest version, ${upd.version}`);
}
// The menu bar's "Update" and "Check for Updates" open the page with this.
setTimeout(location.hash === '#update' ? checkUpdate : askUpdate, 1500);
