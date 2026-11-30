// デコーダの転送サイズを計測するスクリプト（記事「パターン02」のデコーダの表を再現します）
// 使い方: node decoder-sizes.mjs
//   gzip はレベル9、br は品質11 で圧縮したサイズを KB で出力します。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync, brotliCompressSync, constants as zc } from 'node:zlib';

const libs = resolve('node_modules/three/examples/jsm/libs');

// 記事の表と同じ並び。ページが実際に読み込むファイルの組み合わせごとに合計します。
export const decoders = [
  ['**WASM版・glTF専用**（`draco/gltf/` の wrapper.js＋.wasm）', ['draco/gltf/draco_wasm_wrapper.js', 'draco/gltf/draco_decoder.wasm']],
  ['WASM版・汎用（`draco/` の wrapper.js＋.wasm）', ['draco/draco_wasm_wrapper.js', 'draco/draco_decoder.wasm']],
  ['JS版・glTF専用（`draco/gltf/draco_decoder.js`）', ['draco/gltf/draco_decoder.js']],
  ['JS版・汎用（`draco/draco_decoder.js`）', ['draco/draco_decoder.js']],
  ['参考：Meshoptのデコーダ（`meshopt_decoder.module.js`）', ['meshopt_decoder.module.js']],
  ['参考：KTX2のトランスコーダ（`basis/` の .js＋.wasm）', ['basis/basis_transcoder.js', 'basis/basis_transcoder.wasm']],
];

export function sizesOf(files) {
  const sum = { raw: 0, gzip: 0, br: 0 };
  for (const f of files) {
    const buf = readFileSync(resolve(libs, f));
    sum.raw += buf.length;
    sum.gzip += gzipSync(buf, { level: 9 }).length;
    sum.br += brotliCompressSync(buf, { params: { [zc.BROTLI_PARAM_QUALITY]: 11 } }).length;
  }
  return sum;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const kb = (n) => (n / 1024).toFixed(1);
  const { version } = JSON.parse(readFileSync(resolve('node_modules/three/package.json'), 'utf8'));
  console.log(`three.js ${version}\n`);
  console.log('| 読み込まれるもの | 元のサイズ (KB) | gzip (KB) | br (KB) |');
  console.log('| --- | --- | --- | --- |');
  for (const [label, files] of decoders) {
    const s = sizesOf(files);
    console.log(`| ${label} | ${kb(s.raw)} | ${kb(s.gzip)} | ${kb(s.br)} |`);
  }
}
