// 計測用ローカルサーバー（依存なし）
// 使い方: node server.mjs [port] [--raw-libs]  → http://localhost:5173/
//
// GLBの配信方法を ?enc= で切り替えます:
//   none   : 無圧縮のまま配信
//   gzip   : .gz を Content-Encoding: gzip で配信（ブラウザが自動で解凍）
//   br     : .br を Content-Encoding: br で配信（ブラウザが自動で解凍）
//   manual : .gz を Content-Encoding なしで配信（JS側で DecompressionStream を使って解凍）
// ?kbps= を付けると、サーバー側で帯域を制限します（例: 10000 = 約10Mbps）
//
// three.js 本体・デコーダ（/three/ 以下）は gzip（レベル9）で配信します（記事のデコーダサイズと同じ条件）。
//   --raw-libs を付けると無圧縮で配信します（記事「パターン02」の「.wasm が圧縮されずに配信されているケース」の再現）
import { createServer } from 'node:http';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, extname, resolve, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';
import { decoders, sizesOf } from './decoder-sizes.mjs';

const args = process.argv.slice(2);
const rawLibs = args.includes('--raw-libs');
const port = Number(args.find((a) => /^\d+$/.test(a)) || 5173);
const root = resolve('.');
let decoderInfo = null;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.wasm': 'application/wasm', '.json': 'application/json', '.glb': 'model/gltf-binary',
};

const safe = (base, p) => {
  const full = normalize(join(base, p));
  return full.startsWith(base) ? full : null;
};

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  try {
    if (path === '/') return send(res, readFileSync(join(root, 'bench.html')), types['.html']);

    if (path === '/api/models') {
      const dir = join(root, 'variants');
      const list = existsSync(dir)
        ? readdirSync(dir).filter((d) => existsSync(join(dir, d, 'manifest.json')))
            .map((d) => JSON.parse(readFileSync(join(dir, d, 'manifest.json'), 'utf8')))
        : [];
      return send(res, JSON.stringify(list), types['.json']);
    }

    // デコーダの転送サイズ（このサーバーの配信設定での値）。表の「デコーダ」「得した量」に使います。
    if (path === '/api/decoders') {
      decoderInfo ??= (() => {
        const pick = (files) => { const s = sizesOf(files); return rawLibs ? s.raw : s.gzip; };
        return JSON.stringify({
          libEnc: rawLibs ? 'none' : 'gzip',
          draco: pick(decoders[0][1]), meshopt: pick(decoders[4][1]), ktx2: pick(decoders[5][1]),
        });
      })();
      return send(res, decoderInfo, types['.json']);
    }

    if (path.startsWith('/variants/') && path.endsWith('.glb')) {
      const file = safe(join(root, 'variants'), path.slice('/variants/'.length));
      if (!file || !existsSync(file)) return notFound(res);
      const enc = url.searchParams.get('enc') || 'none';
      const kbps = Number(url.searchParams.get('kbps') || 0);
      let body, headers = { 'Content-Type': 'model/gltf-binary' };
      if (enc === 'gzip') { body = readFileSync(file + '.gz'); headers['Content-Encoding'] = 'gzip'; }
      else if (enc === 'br') { body = readFileSync(file + '.br'); headers['Content-Encoding'] = 'br'; }
      else if (enc === 'manual') { body = readFileSync(file + '.gz'); headers['Content-Type'] = 'application/octet-stream'; }
      else body = readFileSync(file);
      return send(res, body, null, headers, kbps);
    }

    // three.js 本体・デコーダ
    if (path.startsWith('/three/')) {
      const file = safe(join(root, 'node_modules/three'), path.slice('/three/'.length));
      if (!file || !existsSync(file) || statSync(file).isDirectory()) return notFound(res);
      const [body, headers] = compressLib(req, file);
      return send(res, body, types[extname(file)] || 'application/octet-stream', headers);
    }
    notFound(res);
  } catch (e) {
    res.writeHead(500); res.end(String(e));
  }
}).listen(port, () => console.log(`▶ http://localhost:${port}/${rawLibs ? '（デコーダは無圧縮で配信）' : ''}`));

// /three/ 以下のファイルを gzip で配信する（一般的なサーバー設定の再現）
const libCache = new Map();
function compressLib(req, file) {
  const body = readFileSync(file);
  if (rawLibs || !/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return [body, {}];
  if (!libCache.has(file)) libCache.set(file, gzipSync(body, { level: 9 }));
  return [libCache.get(file), { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }];
}

async function send(res, body, type, headers = {}, kbps = 0) {
  if (typeof body === 'string') body = Buffer.from(body);
  res.writeHead(200, {
    ...(type && { 'Content-Type': type }),
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'Timing-Allow-Origin': '*',
    ...headers,
  });
  if (!kbps) return res.end(body);
  // 帯域制限: 50msごとに分割して送る
  const bytesPerTick = Math.max(1, Math.floor((kbps * 1000 / 8) * 0.05));
  for (let i = 0; i < body.length; i += bytesPerTick) {
    if (!res.write(body.subarray(i, i + bytesPerTick))) await new Promise((r) => res.once('drain', r));
    await new Promise((r) => setTimeout(r, 50));
  }
  res.end();
}
function notFound(res) { res.writeHead(404); res.end('not found'); }
