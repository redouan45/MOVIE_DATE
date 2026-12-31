/* ---------- reading titles, seasons and episodes out of file names ---------- */
// Reads "S01E02", "1x02", "Season 1/02 - Title", "Episode 2" and similar out of a file's path.
// No "look behind" in patterns on this page: Safari before 16.4 can't read them, and then nothing works.
const QUALITY_WORDS =
  /(^|[^a-z0-9])(2160p|1080[pi]|720p|480p|4k|uhd|web[ ._-]?(dl|rip)?|blu[ ._-]?ray|b[dr]rip|dvd(rip)?|hdtv|[xh][ ._]?26[45]|hevc|xvid|repack|proper|multi)(?![a-z0-9]).*$/i;
const tidy = x => {
  const m = QUALITY_WORDS.exec(x);
  return (m ? (x.slice(0, m.index) + m[1]).replace(/[ ._([-]+$/, '') : x)
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/^[\s-]+|[\s-]+$/g, '')
    .replace(/\s+/g, ' ');
};
function parse(f) {
  const base = f.name.replace(/\.\w+$/, ''),
    dir = f.path.slice(0, -f.name.length);
  let m,
    s = null,
    e = null,
    rest = base;
  if ((m = /(?:^|[^a-z0-9])s(\d{1,2})[ ._-]*e(\d{1,3})(?:(?:[ ._-]*e|-)(\d{1,3})(?![\dpi]))?/i.exec(base))) {
    s = +m[1];
    e = +m[2];
    rest = base.slice(m.index + m[0].length);
  } else if ((m = /(?:^|\D)(\d{1,2})x(\d{2,3})(?!\d)/i.exec(base))) {
    s = +m[1];
    e = +m[2];
    rest = base.slice(m.index + m[0].length);
  } else if (
    (m =
      /(?:^|[^a-z])(?:episode|ep?)[ ._-]*(\d{1,3})(?!\d)/i.exec(base) ||
      /^\[[^\]]*\].*? - (\d{1,3})(?!\d)/.exec(base) ||
      /^(\d{1,3})(?=[ ._-])/.exec(base))
  ) {
    e = +m[1];
    rest = base.slice(m.index + m[0].length);
  }
  if (e !== null && s === null) {
    const d = /(?:season|saison|\bs)[ ._-]*(\d{1,2})(?!\d)/i.exec(dir);
    s = d ? +d[1] : null;
  }
  return { ...f, s, e, e2: m && +m[3] > e ? +m[3] : null, title: tidy(rest) || (e === null ? base : '') };
}
const order = a =>
  a
    .map(parse)
    .sort(
      (a, b) =>
        (a.e === null) - (b.e === null) ||
        (a.s === 0 ? 999 : (a.s ?? 0)) - (b.s === 0 ? 999 : (b.s ?? 0)) ||
        (a.e ?? 0) - (b.e ?? 0) ||
        a.path.localeCompare(b.path, undefined, { numeric: true }),
    );
const label = f =>
  f.e === null
    ? f.title
    : `${f.s === null ? 'Episode ' : `S${f.s} E`}${f.e}${f.e2 ? '–' + f.e2 : ''}${f.title ? ': ' + f.title : ''}`;

/* ---------- movie or series ---------- */
const linkName = uri => {
  try {
    return new URL(uri).searchParams.get('dn') || '';
  } catch {
    return '';
  }
};
// Stricter than parse(): "12 Angry Men" isn't episode 12.
const EPISODE =
  /(^|[^a-z0-9])s\d{1,2}[ ._-]*e\d{1,3}|(^|\D)\d{1,2}x\d{2,3}(?!\d)|(^|[^a-z])(episode|ep)[ ._-]*\d{1,3}(?!\d)|^\[[^\]]*\].*? - \d{1,3}(?!\d)/i;
const SEASON = /(^|[^a-z0-9])(s\d{1,2}|(season|saison)[ ._-]*\d{1,2})(?![a-z0-9])/i;
const isSeries = x =>
  x.tv ??
  (/^S\d+ E/.test(x.ep) ||
    (/^Episode \d/.test(x.ep) && !/\b(19|20)\d\d\b/.test(x.ep)) || // numbered films usually have their year
    EPISODE.test(x.name || '') ||
    EPISODE.test(linkName(x.uri)) ||
    SEASON.test(linkName(x.uri)));
const packIsSeries = p =>
  p.vids.some(f => isSeries({ ep: p.vids.length > 1 ? label(f) : '', name: f.name, uri: p.uri }));
// "S1 E4" for an episode that came on its own.
function epName(x) {
  if (x.ep) return x.ep;
  const name = [x.name, linkName(x.uri)].find(n => EPISODE.test(n || ''));
  return name ? label(parse({ name: /\.\w{2,4}$/.test(name) ? name : name + '.mkv', path: name })) : '';
}
