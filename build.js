// Makes the two files every version runs: dist/helper.cjs (the program) and dist/index.html (the page).
const fs = require('fs'),
  path = require('path');
const esbuild = require('esbuild');

// Each side is one program, written in several files that share their variables. They're joined in this order.
const HELPER = [
  'setup',
  'settings',
  'library',
  'storage',
  'torrents',
  'later',
  'speed',
  'reading',
  'sent-files',
  'stream',
  'video',
  'stickers',
  'update',
  'server',
];
const PAGE = [
  'setup',
  'tvplayer',
  'connection',
  'sync',
  'memory',
  'movies',
  'details',
  'addons',
  'search',
  'titlepage',
  'titles',
  'lists',
  'home',
  'settings',
  'player',
  'subtitles',
  'files',
  'cutout',
  'stickers',
  'chat',
  'controls',
  'tv',
  'update',
  'startup',
];

const at = (...p) => path.join(__dirname, ...p),
  read = (...p) => fs.readFileSync(at(...p), 'utf8');
// The files become one script, where a second function with the same name would quietly replace the first.
const join = (folder, names) => {
  const all = names.map(n => read('src', folder, n + '.js')).join('\n'),
    called = [...all.matchAll(/^(?:async )?function\*? *(\w+)/gm)].map(x => x[1]),
    twice = called.filter((n, i) => called.indexOf(n) !== i);
  if (twice.length) throw Error(`Two functions are called ${twice.join(', ')}`);
  return all;
};
const font = (name, file, weight = '') => {
  const data = fs.readFileSync(at('node_modules', file)).toString('base64');
  return `@font-face{font-family:${name};${weight}src:url(data:font/woff2;base64,${data})}`;
};

fs.mkdirSync(at('dist'), { recursive: true });
esbuild.buildSync({
  stdin: { contents: join('helper', HELPER), resolveDir: __dirname, sourcefile: 'src/helper.js' },
  bundle: true,
  platform: 'node',
  target: 'node18',
  external: ['utp-native', 'bufferutil', 'utf-8-validate', 'fsevents'],
  outfile: at('dist/helper.cjs'),
  logLevel: 'warning',
});

// The page also has to work in an older Safari (macOS 10.15) or Android WebView, so newer spellings are translated.
// Only the spaces go: every name stays as it is, because the tests and the phone app use them.
const light = (code, loader) =>
  esbuild.transformSync(code, {
    loader,
    target: ['chrome80', 'safari13.1'],
    supported: { destructuring: true }, // esbuild avoids it for a rare Safari bug that doesn't concern this code
    minifyWhitespace: true,
    charset: 'utf8',
    logLevel: 'warning',
  }).code;

const parts = {
  FONTS:
    font('Limelight', '@fontsource/limelight/files/limelight-latin-400-normal.woff2') +
    font('Figtree', '@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2', 'font-weight:300 900;'),
  STYLE: light(read('src/page/style.css'), 'css').replace(
    'cat.png',
    'data:image/png;base64,' + fs.readFileSync(at('src/page/cat.png')).toString('base64'),
  ),
  PEERJS:
    '/* PeerJS 1.5.5, MIT licence, peerjs.com */\n' +
    read('node_modules/peerjs/dist/peerjs.min.js').replace(/\n?\/\/# sourceMappingURL.*/, ''),
  SCRIPT: `{\n${light(join('page', PAGE), 'js')}}`,
};
const page = read('src/page/index.html').replace(/\/\*(FONTS|STYLE|PEERJS|SCRIPT)\*\//g, (_, name) => parts[name]);
fs.writeFileSync(at('dist/index.html'), page);
console.log('Built dist/helper.cjs and dist/index.html');
