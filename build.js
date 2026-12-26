// Makes the two files every version runs: dist/helper.cjs (the program) and dist/index.html (the page).
const fs = require('fs'), path = require('path');
const at = (...p) => path.join(__dirname, ...p), b64 = p => fs.readFileSync(at('node_modules', p)).toString('base64');
fs.mkdirSync(at('dist'), { recursive: true });
require('esbuild').buildSync({ entryPoints: [at('src/helper.js')], bundle: true, platform: 'node', target: 'node18', external: ['utp-native', 'bufferutil', 'utf-8-validate', 'fsevents'], outfile: at('dist/helper.cjs'), logLevel: 'warning' });
const font = (name, weight, file) => `@font-face{font-family:${name};${weight}src:url(data:font/woff2;base64,${b64(file)})}`;
const fonts = font('Limelight', '', '@fontsource/limelight/files/limelight-latin-400-normal.woff2') + font('Figtree', 'font-weight:300 900;', '@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2');
const peer = fs.readFileSync(at('node_modules/peerjs/dist/peerjs.min.js'), 'utf8').replace(/\n?\/\/# sourceMappingURL.*/, '');
const page = fs.readFileSync(at('src/page.html'), 'utf8').replace('/*FONTS*/', () => fonts).replace('/*PEERJS*/', () => '/* PeerJS 1.5.5, MIT licence, peerjs.com */\n' + peer);
fs.writeFileSync(at('dist/index.html'), page);
console.log('Built dist/helper.cjs and dist/index.html');
