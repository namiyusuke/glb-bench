// GitHub Pages 用の静的版を docs/ に書き出すスクリプト
// 使い方: node build-pages.mjs [モデル名 ...]   （省略時: DamagedHelmet blob-300k）
//   先に node generate.mjs で variants/<モデル名>/ を作っておいてください。
//
// 静的ホスティングでは Content-Encoding と帯域を切り替えられないため、配信方法は
//   none（GitHub Pages の配信のまま）と manual（.gz を JS で解凍）だけになります。
// three.js とデコーダは CDN（jsDelivr）から、node_modules と同じバージョンを読み込みます。
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { decoders, sizesOf } from './decoder-sizes.mjs';

const models = process.argv.slice(2).length ? process.argv.slice(2) : ['DamagedHelmet', 'blob-300k'];
const out = resolve('docs');
const { version } = JSON.parse(readFileSync('node_modules/three/package.json', 'utf8'));
const lib = `https://cdn.jsdelivr.net/npm/three@${version}/`;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// 1) ページ本体：importmap を CDN に向け、静的モードのフラグを埋め込む
let html = readFileSync('bench.html', 'utf8').replaceAll('"/three/', `"${lib}`);
html = html.replace('<script type="importmap">',
  `<script>window.BENCH_CONFIG = { mode: "pages", lib: ${JSON.stringify(lib)} };</script>\n<script type="importmap">`);
writeFileSync(join(out, 'index.html'), html);

// 2) モデル：.glb（none 用）と .glb.gz（manual 用）だけコピーする
const list = [];
for (const name of models) {
  const src = resolve('variants', name);
  if (!existsSync(join(src, 'manifest.json'))) {
    console.error(`variants/${name}/ がありません。先に node generate.mjs models/${name}.glb を実行してください。`);
    process.exit(1);
  }
  const manifest = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));
  const raw = manifest.variants.find((v) => v.id === 'raw');
  // テクスチャがほぼ無いモデルでは WebP 化しても縮まないので、容量節約のため省く
  manifest.variants = manifest.variants.filter((v) => !(v.id === 'webp' && raw && v.raw >= raw.raw * 0.95));
  mkdirSync(join(out, 'variants', name), { recursive: true });
  for (const v of manifest.variants) {
    for (const ext of ['.glb', '.glb.gz']) copyFileSync(join(src, v.id + ext), join(out, 'variants', name, v.id + ext));
  }
  list.push(manifest);
  console.log(`✔ ${name}: ${manifest.variants.map((v) => v.id).join(', ')}`);
}
writeFileSync(join(out, 'models.json'), JSON.stringify(list));

// 3) デコーダの転送サイズ（gzip 配信時の参考値。実際は CDN の配信設定による）
const gz = (i) => sizesOf(decoders[i][1]).gzip;
writeFileSync(join(out, 'decoders.json'),
  JSON.stringify({ libEnc: `CDN（jsDelivr）・サイズはgzipの参考値`, draco: gz(0), meshopt: gz(4), ktx2: gz(5) }));

// Jekyll の処理を止める（そのまま配信させる）
writeFileSync(join(out, '.nojekyll'), '');
console.log(`→ docs/ に書き出しました（three.js ${version} / ${lib}）`);
