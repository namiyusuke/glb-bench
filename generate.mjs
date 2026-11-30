// GLBのバリエーションを生成するスクリプト
// 使い方: node generate.mjs models/your-model.glb
//   → variants/<モデル名>/ に各バリエーションと .gz / .br を出力
import { execFileSync } from 'node:child_process';
import { mkdirSync, copyFileSync, readFileSync, writeFileSync, statSync, existsSync, rmSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { gzipSync, brotliCompressSync, constants as zc } from 'node:zlib';

const input = process.argv[2];
if (!input || !existsSync(input)) {
  console.error('使い方: node generate.mjs <path/to/model.glb>');
  process.exit(1);
}

const name = basename(input, '.glb');
const outDir = resolve('variants', name);
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const cli = resolve('node_modules/.bin/gltf-transform');
const run = (...args) => execFileSync(cli, args, { stdio: ['ignore', 'ignore', 'inherit'] });

const hasToktx = (() => {
  try { execFileSync('toktx', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; }
})();

const tmp = (n) => join(outDir, `_tmp_${n}.glb`);

// [ファイル名, 説明, 生成関数]
const variants = [
  ['raw', '元データそのまま', (o) => copyFileSync(input, o)],
  ['webp', 'テクスチャをWebP化（転送は減るがGPUメモリは同じ）', (o) => run('webp', input, o)],
  ['draco', 'ジオメトリをDraco圧縮', (o) => run('draco', input, o)],
  ['meshopt', 'ジオメトリをMeshopt圧縮', (o) => run('meshopt', input, o)],
];

if (hasToktx) {
  variants.push(
    ['ktx2', 'テクスチャをKTX2化（法線=UASTC / 他=ETC1S）', (o) => {
      run('uastc', input, tmp('a'), '--slots', 'normalTexture', '--level', '2', '--zstd', '18');
      run('etc1s', tmp('a'), o, '--slots', '!normalTexture');
    }],
    ['meshopt-ktx2', 'Meshopt + KTX2（定番の組み合わせ）', (o) => {
      run('uastc', input, tmp('b'), '--slots', 'normalTexture', '--level', '2', '--zstd', '18');
      run('etc1s', tmp('b'), tmp('c'), '--slots', '!normalTexture');
      run('meshopt', tmp('c'), o);
    }],
  );
} else {
  console.warn('⚠ toktx が見つからないため KTX2 系はスキップします（KTX-Software をインストールすると生成されます）');
}

const manifest = { model: name, variants: [] };

for (const [id, desc, make] of variants) {
  const file = join(outDir, `${id}.glb`);
  process.stdout.write(`- ${id} ... `);
  make(file);
  const buf = readFileSync(file);
  writeFileSync(file + '.gz', gzipSync(buf, { level: 9 }));
  writeFileSync(file + '.br', brotliCompressSync(buf, { params: { [zc.BROTLI_PARAM_QUALITY]: 11 } }));
  const size = (p) => statSync(p).size;
  const entry = { id, desc, raw: size(file), gzip: size(file + '.gz'), br: size(file + '.br') };
  manifest.variants.push(entry);
  console.log(`${kb(entry.raw)} / gzip ${kb(entry.gzip)} / br ${kb(entry.br)}`);
}

for (const t of ['a', 'b', 'c']) rmSync(tmp(t), { force: true });
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`\n✔ ${outDir} に出力しました。 node server.mjs で計測ページを開けます。`);

function kb(n) { return (n / 1024).toFixed(0).padStart(6) + ' KB'; }
