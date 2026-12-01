<?php
// GLB の配信方法を切り替えて返す（server.mjs の /variants/ と同じ処理の PHP 版。Xserver などのレンタルサーバー用）
// 使い方: glb.php?f=<モデル>/<バリエーション>.glb&enc=none|gzip|br|manual&kbps=<帯域>
//   none   : 無圧縮のまま配信
//   gzip   : .gz を Content-Encoding: gzip で配信（ブラウザが自動で解凍）
//   br     : .br を Content-Encoding: br で配信（ブラウザが自動で解凍）
//   manual : .gz を Content-Encoding なしで配信（JS側で DecompressionStream を使って解凍）
//   kbps   : 0 より大きければ、50ms ごとに分割して送り帯域を制限する

$f = $_GET['f'] ?? '';
// パスの書き換え（../ など）を防ぐため、<モデル>/<バリエーション>.glb の形だけ通す
if (!preg_match('#^[A-Za-z0-9_-]+/[A-Za-z0-9_-]+\.glb$#', $f)) {
  http_response_code(400);
  exit('bad f');
}
$enc = $_GET['enc'] ?? 'none';
$kbps = max(0, (int)($_GET['kbps'] ?? 0));

$file = __DIR__ . '/variants/' . $f;
$type = 'model/gltf-binary';
$contentEncoding = null;
switch ($enc) {
  case 'none': break;
  case 'gzip': $file .= '.gz'; $contentEncoding = 'gzip'; break;
  case 'br': $file .= '.br'; $contentEncoding = 'br'; break;
  case 'manual': $file .= '.gz'; $type = 'application/octet-stream'; break;
  default:
    http_response_code(400);
    exit('bad enc');
}
if (!is_file($file)) {
  http_response_code(404);
  exit('not found');
}

// サーバー側で勝手に圧縮し直させない（計測したい配信方法が変わってしまうため）
ini_set('zlib.output_compression', '0');
if (function_exists('apache_setenv')) apache_setenv('no-gzip', '1');
while (ob_get_level()) ob_end_clean();
set_time_limit(0);

header('Content-Type: ' . $type);
if ($contentEncoding) header('Content-Encoding: ' . $contentEncoding);
header('Content-Length: ' . filesize($file));
header('Cache-Control: no-store');
header('Timing-Allow-Origin: *');
// 前段の nginx にレスポンスを溜め込ませない（溜め込まれると帯域制限が効かない）
header('X-Accel-Buffering: no');

if (!$kbps) {
  readfile($file);
  exit;
}

// 帯域制限: 50ms ごとに分割して送る
$bytesPerTick = max(1, (int)floor($kbps * 1000 / 8 * 0.05));
$fp = fopen($file, 'rb');
while (!feof($fp)) {
  echo fread($fp, $bytesPerTick);
  flush();
  if (connection_aborted()) break;
  usleep(50000);
}
fclose($fp);
