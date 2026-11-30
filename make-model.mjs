// ジオメトリ支配のテスト用GLBを生成するスクリプト
// 使い方: node make-model.mjs [三角形数] [出力名]
//   例: node make-model.mjs 300000        → models/blob-300k.glb
//
// Draco / Meshopt の差を見るためのモデルなので、
//   - 三角形を多く（デフォルト30万）
//   - テクスチャは256pxを1枚だけ（ファイルの1%未満。これでファイル全体がほぼ頂点データになる）
// という構成にしています。
// 形状はfBmノイズで変位させたトーラス。実データに近いなめらかな曲面で、
// 頂点が格子順に並ぶため、どちらのコーデックにも公平です（乱数の点群だと圧縮が効かず不当に不利になる）。
import { Document, NodeIO } from '@gltf-transform/core';
import { mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import sharp from 'sharp';

const targetTris = Number(process.argv[2] || 300000);
if (!Number.isFinite(targetTris) || targetTris < 100) {
  console.error('使い方: node make-model.mjs [三角形数] [出力名]');
  process.exit(1);
}

// 格子 W×H → 三角形は 2*W*H、頂点は (W+1)*(H+1)（UVの継ぎ目用に端を重複させる）
const W = Math.max(4, Math.round(Math.sqrt(targetTris / 2)));
const H = W;
const tris = 2 * W * H;
const name = process.argv[3] || `blob-${Math.round(tris / 1000)}k`;

// ---------- 形状 ----------
const R = 1.0;   // トーラスの主半径
const r = 0.4;   // 管の半径
const AMP = 0.14, FREQ = 2.6, OCTAVES = 5;

const TAU = Math.PI * 2;

// 整数ハッシュによる値ノイズ（再現性のためMath.randomは使わない）
function hash(x, y, z) {
  let n = (x | 0) * 1619 + (y | 0) * 31337 + (z | 0) * 6971;
  n = (n << 13) ^ n;
  return 1 - ((n * (n * n * 15731 + 789221) + 1376312589) & 0x7fffffff) / 1073741824;
}
const fade = (t) => t * t * (3 - 2 * t);
function noise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = fade(x - xi), yf = fade(y - yi), zf = fade(z - zi);
  const lerp = (a, b, t) => a + (b - a) * t;
  const c = (i, j, k) => hash(xi + i, yi + j, zi + k);
  return lerp(
    lerp(lerp(c(0, 0, 0), c(1, 0, 0), xf), lerp(c(0, 1, 0), c(1, 1, 0), xf), yf),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), xf), lerp(c(0, 1, 1), c(1, 1, 1), xf), yf),
    zf);
}
function fbm(x, y, z) {
  let sum = 0, amp = 1, f = 1, norm = 0;
  for (let o = 0; o < OCTAVES; o++) {
    sum += amp * noise(x * f, y * f, z * f);
    norm += amp; amp *= 0.5; f *= 2;
  }
  return sum / norm;
}

// (u, v) → 変位後の座標。u=トーラスの周回、v=管の断面。どちらも[0,1]で一周。
function surface(u, v, out) {
  const a = u * TAU, b = v * TAU;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  // 管の中心から外向きの単位ベクトル
  const dx = ca * cb, dy = sb, dz = sa * cb;
  // 変位は未変位の座標で評価する（u,v空間ではなく3D空間で連続にするため）
  const px = (R + r * cb) * ca, py = r * sb, pz = (R + r * cb) * sa;
  const d = r + AMP * fbm(px * FREQ, py * FREQ, pz * FREQ);
  out[0] = R * ca + dx * d;
  out[1] = dy * d;
  out[2] = R * sa + dz * d;
  return out;
}

// 法線は有限差分で求める。u,vとも周回するので継ぎ目の陰影が割れない。
const EPS = 1e-4;
const pa = [0, 0, 0], pb = [0, 0, 0], pc = [0, 0, 0], pd = [0, 0, 0];
function normalAt(u, v, out) {
  surface(u + EPS, v, pa); surface(u - EPS, v, pb);
  surface(u, v + EPS, pc); surface(u, v - EPS, pd);
  const tux = pa[0] - pb[0], tuy = pa[1] - pb[1], tuz = pa[2] - pb[2];
  const tvx = pc[0] - pd[0], tvy = pc[1] - pd[1], tvz = pc[2] - pd[2];
  let nx = tuy * tvz - tuz * tvy, ny = tuz * tvx - tux * tvz, nz = tux * tvy - tuy * tvx;
  const len = Math.hypot(nx, ny, nz) || 1;
  out[0] = nx / len; out[1] = ny / len; out[2] = nz / len;
  return out;
}

// ---------- 頂点バッファの組み立て ----------
const vertCount = (W + 1) * (H + 1);
const position = new Float32Array(vertCount * 3);
const normal = new Float32Array(vertCount * 3);
const uv = new Float32Array(vertCount * 2);
const indices = new Uint32Array(tris * 3);

process.stdout.write(`頂点を計算中（${vertCount.toLocaleString()}頂点 / ${tris.toLocaleString()}三角形）… `);
const p = [0, 0, 0], n = [0, 0, 0];
for (let j = 0; j <= H; j++) {
  for (let i = 0; i <= W; i++) {
    const vi = j * (W + 1) + i;
    const u = i / W, v = j / H;
    surface(u, v, p); normalAt(u, v, n);
    position[vi * 3] = p[0]; position[vi * 3 + 1] = p[1]; position[vi * 3 + 2] = p[2];
    normal[vi * 3] = n[0]; normal[vi * 3 + 1] = n[1]; normal[vi * 3 + 2] = n[2];
    // UVは0〜1に収める。範囲外にするとmeshoptの量子化が効かず（f32のまま残る）
    // Dracoとの比較が不公平になるため。
    uv[vi * 2] = u; uv[vi * 2 + 1] = v;
  }
}
let k = 0;
for (let j = 0; j < H; j++) {
  for (let i = 0; i < W; i++) {
    const a = j * (W + 1) + i, b = a + 1, c = a + (W + 1), d = c + 1;
    indices[k++] = a; indices[k++] = c; indices[k++] = b;
    indices[k++] = b; indices[k++] = c; indices[k++] = d;
  }
}
console.log('完了');

// ---------- 小さいテクスチャ（ファイル全体の1%未満に収める） ----------
const TEX = 256;
const texRaw = Buffer.alloc(TEX * TEX * 3);
for (let y = 0; y < TEX; y++) {
  for (let x = 0; x < TEX; x++) {
    const s = 0.5 + 0.5 * fbm(x / 16, y / 16, 0);
    const o = (y * TEX + x) * 3;
    texRaw[o] = Math.round(190 * s + 40);
    texRaw[o + 1] = Math.round(150 * s + 50);
    texRaw[o + 2] = Math.round(120 * s + 60);
  }
}
const png = await sharp(texRaw, { raw: { width: TEX, height: TEX, channels: 3 } })
  .png({ compressionLevel: 9 }).toBuffer();

// ---------- glTFドキュメント ----------
const doc = new Document();
doc.createBuffer();
const buffer = doc.getRoot().listBuffers()[0];
const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);

const texture = doc.createTexture('surface').setImage(png).setMimeType('image/png');
const material = doc.createMaterial('surface')
  .setBaseColorTexture(texture).setMetallicFactor(0.1).setRoughnessFactor(0.6);

const prim = doc.createPrimitive()
  .setAttribute('POSITION', acc('VEC3', position))
  .setAttribute('NORMAL', acc('VEC3', normal))
  .setAttribute('TEXCOORD_0', acc('VEC2', uv))
  .setIndices(acc('SCALAR', indices))
  .setMaterial(material);

const mesh = doc.createMesh(name).addPrimitive(prim);
const node = doc.createNode(name).setMesh(mesh);
doc.createScene('Scene').addChild(node);

mkdirSync(resolve('models'), { recursive: true });
const out = join(resolve('models'), `${name}.glb`);
await new NodeIO().write(out, doc);

const geomBytes = position.byteLength + normal.byteLength + uv.byteLength + indices.byteLength;
console.log(`
✔ ${out}
   頂点データ ${mb(geomBytes)} / テクスチャ ${mb(png.length)}（全体の ${(png.length / (geomBytes + png.length) * 100).toFixed(1)}%）

次: node generate.mjs ${out}`);

function mb(n) { return (n / 1048576).toFixed(2) + ' MB'; }
