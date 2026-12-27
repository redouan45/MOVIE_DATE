/* ---------- home ---------- */
const rows = new Map();
// Rows are updated in place, so a button never disappears from under your finger while numbers change.
function row(box, id, shape, build) {
  let r = rows.get(id);
  if (!r || r.shape !== shape) {
    const el = make('div', { className: 'item' }),
      set = build(el);
    r?.el.replaceWith(el);
    rows.set(id, (r = { el, set, shape }));
  }
  return r;
}
function lay(box, list) {
  const els = list.map(r => r.el);
  if (els.length !== box.childElementCount || els.some((e, i) => box.children[i] !== e)) box.replaceChildren(...els);
}
const line = (h, title, ep) => {
  h.textContent = ep ? `${title}: ${ep}` : title;
  h.dir = 'auto';
};
let homeTab = 'recent';
function drawHome() {
  if (view !== 'home') return;
  const here = !!conn?.open;
  const seat = mem.us?.seat ? 2 : 1,
    other = 3 - seat;
  $('w' + seat).classList.add('here');
  $('w' + other).classList.toggle('here', here);
  $('n' + seat).textContent = myName.slice(0, 9);
  $('n' + other).textContent = them.known ? them.name.slice(0, 9) : '';
  $('hi').textContent = here ? `${them.name} is here` : them.known ? `Waiting for ${them.name}` : 'Your room is ready';
  $('hisub').textContent = here
    ? 'Pick something, and you’ll start at the same second.'
    : them.known
      ? 'You can get a movie ready while you wait.'
      : `Your partner joins with the code ${pretty(room)}`;
  const plan = live().sort((a, b) => b.at - a.at),
    rec = mem.recent
      .filter(r => !r.end || r.next)
      .filter(r => !(pack?.hash === r.hash && ready))
      .slice(0, 8);
  const cur =
    pack && ready
      ? [
          row($('recent'), 'now', pack.hash + chosen, el => {
            const h = make('h3'),
              p = make('p'),
              g = make('progress', { max: 1 });
            el.append(
              h,
              p,
              g,
              make(
                'div',
                { className: 'act' },
                make('button', { className: 'main', textContent: 'Back to movie', onclick: () => setView('watch') }),
              ),
            );
            return () => {
              line(h, pack.title, show() ? label(pack.vids.find(f => f.i === chosen)) : '');
              p.textContent = `Open now, at ${fmt(here1())}`;
              g.value = here1() / (dur() || 1);
            };
          }),
        ]
      : [];
  const later = plan.map(x => {
    const mine = local.get(x.k),
      t = theirs.get(x.k),
      shape = [!!mine, x.ep, x.title].join();
    const r = row($('later'), 'p' + x.k, shape, el => {
      const h = make('h3'),
        p = make('p'),
        two = make('div', { className: 'two' }),
        mk = () => [make('span'), make('progress', { max: 100 }), make('span')],
        a = mk(),
        b = mk();
      two.append(...a, ...b);
      line(h, x.title, x.ep);
      el.append(
        h,
        p,
        two,
        make(
          'div',
          { className: 'act' },
          ...(mine ? [] : [make('button', { textContent: 'Download here', onclick: () => dl(x, true) })]),
          make('button', { className: 'main', textContent: 'Watch', onclick: () => open(x.uri, x.i) }),
          make('button', {
            className: 'quiet icon',
            ariaLabel: `Remove ${x.title}`,
            title: 'Remove for both of you',
            innerHTML: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
            onclick: () => planDrop(x.k),
          }),
        ),
      );
      return (x, m, t) => {
        const pct = m ? Math.floor(m.got * 100) : 0,
          both = pct === 100 && t === 100;
        p.textContent = both
          ? 'Ready on both sides'
          : m && pct < 100
            ? m.looking
              ? `${gb(x.size)}, looking for people sharing it…`
              : m.waiting
                ? `${gb(x.size)}, waits while you watch`
                : `${gb(x.size)}${m.down > 2e4 ? `, ${speedOf(m.down)}${eta((x.size * (1 - m.got)) / m.down)}` : m.peers ? '' : ', nobody is sharing it right now'}`
            : gb(x.size);
        two.hidden = both;
        for (const [q, name, n] of [
          [a, 'You', m ? pct : null],
          [b, them.name, t ?? null],
        ]) {
          q[0].textContent = name;
          q[1].value = n || 0;
          q[1].className = n === 100 ? 'full' : '';
          q[2].textContent = n === null ? '–' : n === 100 ? 'Ready' : `${n}%`;
        }
      };
    });
    r.set(x, mine, t);
    return r;
  });
  const old = rec.map(x => {
    const r = row($('recent'), 'r' + x.hash, [x.end, x.i, x.ep, x.next?.i].join(), el => {
      const h = make('h3'),
        p = make('p'),
        g = make('progress', { max: 1 });
      line(h, x.title, x.end ? x.next.ep : x.ep);
      el.append(
        h,
        p,
        g,
        make(
          'div',
          { className: 'act' },
          make('button', {
            className: 'main',
            textContent: x.end ? 'Next episode' : 'Continue',
            onclick: () => open(x.uri, x.end ? x.next.i : x.i),
          }),
          make('button', {
            className: 'quiet icon',
            ariaLabel: `Forget ${x.title}`,
            title: 'Remove from this list',
            innerHTML: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
            onclick: () => {
              mem.recent = mem.recent.filter(r => r.hash !== x.hash);
              keep('recent');
              drawHome();
            },
          }),
        ),
      );
      return x => {
        p.textContent = x.end ? `You finished ${x.ep}` : `Stopped at ${fmt(x.pos)}, ${fmt(x.dur - x.pos)} left`;
        g.hidden = x.end;
        g.value = x.pos / (x.dur || 1);
      };
    });
    r.set(x);
    return r;
  });
  // Finished movies in the folder that aren't already listed above.
  const kept = shelf
    .filter(x => !plan.some(y => y.k === x.k))
    .sort((a, b) => b.at - a.at)
    .map(x => {
      const r = row($('saved'), 's' + x.k, 'saved', el => {
        const h = make('h3'),
          p = make('p'),
          f = parse({ name: x.name, path: x.path }),
          nm = tidy((x.many ? x.title : x.name.replace(/\.\w+$/, '')) || '') || x.name;
        line(h, x.many ? nm.replace(/[ (]*\bS\d{1,2}\b.*$/i, '') || nm : nm, x.many ? label(f) : '');
        p.textContent = gb(x.size);
        el.append(
          h,
          p,
          make(
            'div',
            { className: 'act' },
            make('button', { className: 'main', textContent: 'Watch', onclick: () => open(x.uri, x.i) }),
            make('button', {
              textContent: 'Delete',
              onclick: e => {
                const b = e.target;
                if (b.dataset.sure) {
                  if (pack?.vids.find(f => f.i === chosen)?.src === x.k) {
                    track();
                    if (going()) commit(false, here());
                    stopTorrent();
                    pack = null;
                    chosen = -1;
                    ready = false;
                    sendInfo();
                  }
                  shelf = shelf.filter(y => y.k !== x.k);
                  return dl(x, false);
                }
                b.dataset.sure = 1;
                b.textContent = 'Tap again to delete';
                setTimeout(() => {
                  delete b.dataset.sure;
                  b.textContent = 'Delete';
                }, 4000);
              },
            }),
          ),
        );
        return () => {};
      });
      return r;
    });
  const wl = liveWatch()
    .filter(x => !plan.some(p => p.hash === x.k))
    .sort((a, b) => b.at - a.at)
    .map(x => {
      const r = row($('later'), 'w' + x.k, x.single + x.title, el => {
        const h = make('h3');
        el.append(
          h,
          make('p', { textContent: x.single ? 'Ready when you are' : 'Pick an episode' }),
          make(
            'div',
            { className: 'act' },
            make('button', { className: 'main', textContent: 'Watch', onclick: () => openWatch(x) }),
            make('button', {
              className: 'quiet icon',
              ariaLabel: `Remove ${x.title}`,
              title: 'Remove for both of you',
              innerHTML: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
              onclick: () => watchDrop(x.k),
            }),
          ),
        );
        line(h, x.title, '');
        return () => {};
      });
      return r;
    });
  const hist = mem.history
    .filter(h => !h.gone)
    .sort((a, b) => b.at - a.at)
    .slice(0, 40)
    .map(x => {
      const r = row($('hist'), 'h' + x.k, 'hist', el => {
        const h = make('h3'),
          p = make('p', { className: 'whose' }),
          mine = make('button', { className: 'heart', textContent: '\u2665' }),
          them2 = make('span', { className: 'heart them', textContent: '\u2665', hidden: true }),
          note = make('input', { className: 'note', maxLength: 16, placeholder: 'add a note' });
        mine.setAttribute('aria-label', 'I liked this');
        note.setAttribute('aria-label', 'Your one-word note');
        mine.onclick = () => histMark(x.k, 'heart', !mem.history.find(h => h.k === x.k)?.heart[mySeat()]);
        note.oninput = () => {
          clearTimeout(note._t);
          note._t = setTimeout(() => histMark(x.k, 'note', note.value.trim()), 600);
        };
        note.onblur = () => histMark(x.k, 'note', note.value.trim());
        el.append(
          h,
          make('div', { className: 'hist-r' }, mine, them2, note),
          p,
          make(
            'div',
            { className: 'act' },
            make('button', { className: 'main', textContent: 'Watch again', onclick: () => open(x.uri, x.i) }),
            make('button', {
              className: 'quiet icon',
              ariaLabel: `Remove ${x.title}`,
              title: 'Remove from history',
              innerHTML: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
              onclick: () => histForget(x.k),
            }),
          ),
        );
        return y => {
          line(h, y.title, y.ep);
          const si = mySeat(),
            o = 1 - si;
          mine.classList.toggle('on', y.heart?.[si] === true);
          them2.hidden = y.heart?.[o] !== true;
          if (document.activeElement !== note) note.value = y.note?.[si] || '';
          const tn = y.note?.[o];
          p.textContent = tn
            ? `${them.name}: \u201c${tn}\u201d`
            : y.heart?.[o] === true
              ? `${them.name} liked this`
              : '';
          p.hidden = !p.textContent;
        };
      });
      r.set(x);
      return r;
    });
  lay($('nowbox'), cur);
  for (const r of cur) r.set();
  lay($('later'), [...wl, ...later]);
  lay($('recent'), old);
  lay($('hist'), hist);
  lay($('saved'), kept);
  const tabs = [
    ['recent', 'Continue', old.length],
    ['later', 'Watch later', wl.length + later.length],
    ['hist', 'History', hist.length],
    ['saved', 'Saved', kept.length],
  ].filter(t => t[2]);
  if (!tabs.some(t => t[0] === homeTab)) homeTab = tabs[0] ? tabs[0][0] : 'recent';
  $('tabs').hidden = tabs.length < 2;
  $('tabs').replaceChildren(
    ...tabs.map(([id, lbl, n]) => {
      const b = make('button', {
        type: 'button',
        textContent: n > 1 ? `${lbl} \u00b7 ${n}` : lbl,
        onclick: () => {
          homeTab = id;
          drawHome();
        },
      });
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', id === homeTab ? 'true' : 'false');
      return b;
    }),
  );
  for (const id of ['recent', 'later', 'hist', 'saved']) $('p-' + id).hidden = id !== homeTab;
  $('empty').hidden = tabs.length > 0 || cur.length > 0;
}
const here1 = () => here(),
  speedOf = n => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB/s` : `${Math.round(n / 1e3)} KB/s`),
  eta = s =>
    s < 90
      ? ', almost done'
      : s < 5400
        ? `, about ${Math.round(s / 60)} min left`
        : s < 2e5
          ? `, about ${Math.round(s / 3600)} hours left`
          : '';
