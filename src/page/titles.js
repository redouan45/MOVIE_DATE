/* ---------- reading titles, seasons and episodes out of file names ---------- */
// Reads "S01E02", "1x02", "Season 1/02 - Title", "Episode 2" and similar out of a file's path.
const tidy = x =>
  x
    .replace(
      /[ ._([-]*(?<![a-z0-9])(2160p|1080[pi]|720p|480p|4k|uhd|web[ ._-]?(dl|rip)?|blu[ ._-]?ray|b[dr]rip|dvd(rip)?|hdtv|[xh][ ._]?26[45]|hevc|xvid|repack|proper|multi)(?![a-z0-9]).*$/i,
      '',
    )
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/^[\s-]+|[\s-]+$/g, '')
    .replace(/\s+/g, ' ');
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
