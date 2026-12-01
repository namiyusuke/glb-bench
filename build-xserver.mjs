// Xserver などのレンタルサーバー（Apache + PHP）用のアップロード一式を dist-xserver/ に書き出すスクリプト
// 使い方: node build-xserver.mjs [モデル名 ...]   （省略時: DamagedHelmet blob-300k）
//   先に node generate.mjs で variants/<モデル名>/ を作っておいてください。
//   できた dist-xserver/ の中身を、FTP などでサーバーの公開フォルダ（例: public_html/glb-bench/）にアップロードします。
//
// node server.mjs と同じく、配信方法（none / gzip / br / manual）と帯域制限がすべて使えます（glb.php が処理）。
// three.js とデコーダもサーバーから配信するので、そのサーバーで .js / .wasm が圧縮されるかも計測に反映されます。
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { decoders, sizesOf } from './decoder-sizes.mjs';

const models = process.argv.slice(2).length ? process.argv.slice(2) : ['DamagedHelmet', 'blob-300k'];
const out = resolve('dist-xserver');
const three = resolve('node_modules/three');
const { version } = JSON.parse(readFileSync(join(three, 'package.json'), 'utf8'));

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// 1) ページ本体：importmap を ./three/ に向け、Xserver モードの設定を埋め込む
let html = readFileSync('bench.html', 'utf8').replaceAll('"/three/', '"./three/');
html = html.replace('<script type="importmap">',
  `<script>window.BENCH_CONFIG = { mode: "xserver", lib: "./three/" };</script>\n<script type="importmap">`);
writeFileSync(join(out, 'index.html'), html);
copyFileSync('xserver/glb.php', join(out, 'glb.php'));
copyFileSync('xserver/.htaccess', join(out, '.htaccess'));

// 2) three.js：ページが使うファイルだけコピーする（import をたどって依存ファイルを集める）
const entries = [
  'build/three.module.js',
  'examples/jsm/loaders/GLTFLoader.js',
  'examples/jsm/loaders/DRACOLoader.js',
  'examples/jsm/loaders/KTX2Loader.js',
  'examples/jsm/libs/meshopt_decoder.module.js',
  'examples/jsm/environments/RoomEnvironment.js',
];
// 実行時に Worker が読み込むデコーダ本体
const runtime = [...decoders[0][1], ...decoders[5][1]].map((f) => `examples/jsm/libs/${f}`);
const seen = new Set();
const visit = (rel) => {
  if (seen.has(rel)) return;
  seen.add(rel);
  const src = readFileSync(join(three, rel), 'utf8');
  for (const [, spec] of src.matchAll(/(?:from|import)\s*['"]([^'"]+)['"]/g)) {
    if (spec === 'three') visit('build/three.module.js');
    else if (spec.startsWith('three/addons/')) visit('examples/jsm/' + spec.slice('three/addons/'.length));
    else if (spec.startsWith('.')) visit(join(dirname(rel), spec));
  }
};
entries.forEach(visit);
for (const rel of [...seen, ...runtime]) {
  mkdirSync(join(out, 'three', dirname(rel)), { recursive: true });
  copyFileSync(join(three, rel), join(out, 'three', rel));
}

// 3) モデル：全バリエーションと .gz / .br をコピーする
const list = [];
for (const name of models) {
  const src = resolve('variants', name);
  if (!existsSync(join(src, 'manifest.json'))) {
    console.error(`variants/${name}/ がありません。先に node generate.mjs models/${name}.glb を実行してください。`);
    process.exit(1);
  }
  mkdirSync(join(out, 'variants', name), { recursive: true });
  for (const f of readdirSync(src)) if (/\.glb(\.gz|\.br)?$/.test(f)) copyFileSync(join(src, f), join(out, 'variants', name, f));
  const manifest = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));
  list.push(manifest);
  console.log(`✔ ${name}: ${manifest.variants.map((v) => v.id).join(', ')}`);
}
writeFileSync(join(out, 'models.json'), JSON.stringify(list));

// 4) デコーダの転送サイズ（.htaccess で gzip 配信する前提の参考値）
const gz = (i) => sizesOf(decoders[i][1]).gzip;
writeFileSync(join(out, 'decoders.json'),
  JSON.stringify({ libEnc: 'gzip（.htaccess）・サイズは参考値', draco: gz(0), meshopt: gz(4), ktx2: gz(5) }));

console.log(`→ dist-xserver/ に書き出しました（three.js ${version}、ファイル ${seen.size + runtime.length} 個）`);
console.log('  中身をサーバーの公開フォルダ（例: public_html/glb-bench/）にアップロードしてください。');
