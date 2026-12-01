# GLB ロード／描画ベンチマーク

「配信方法（gzip / br / JSで解凍）」と「データ自体の圧縮（Draco / Meshopt / WebP / KTX2）」が、

- ダウンロード
- 解凍
- パース
- 初回描画（シェーダのコンパイル＋GPUへの転送）
- 表示後の描画（フレーム時間・FPS）
- GPUメモリ

のそれぞれにどれだけ効くかを比べるためのキットです。
記事「WebGLで3Dモデルを早く読み込むには？案件で調べたこと」の数値は、このキットで計測しています。

## 記事との対応

| 記事 | このキットでの確認方法 |
|---|---|
| パターン01：Gzip / br / JSで解凍 | ページの「配信方法」（none / gzip / br / manual） |
| パターン02：Draco | バリエーション `draco`。デコーダの表は `node decoder-sizes.mjs` |
| パターン02：.wasm が無圧縮で配信されるケース | `node server.mjs --raw-libs` で起動 |
| パターン02の「得した量」の計算 | 結果表の「デコーダ」「得した量」列 |
| パターン03：Meshopt | バリエーション `meshopt` |
| パターン04：WebP / KTX2 | バリエーション `webp` / `ktx2` / `meshopt-ktx2`（KTX2 は `toktx` が必要） |

記事の数値は、Khronos の DamagedHelmet（3.7MB）と three.js r187、帯域制限 20000kbps で計測したものです。
同じ条件で再現するには次を実行します。

```bash
curl -L -o models/DamagedHelmet.glb \
  https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/DamagedHelmet/glTF-Binary/DamagedHelmet.glb
node generate.mjs models/DamagedHelmet.glb
node server.mjs
```

ページを開くと DamagedHelmet が最初に選ばれます。

## ブラウザですぐ試す（GitHub Pages版）

インストールなしで試せる機能限定版を `docs/` に置いています（GitHub Pages で公開）。

- 使える：パターン02〜04の比較（Draco / Meshopt / WebP のパース・初回描画・FPS・GPUメモリ）と、配信方法の `none` / `manual`（.gz を JS で解凍）
- 使えない：配信方法の `gzip` / `br` と帯域制限（静的ホスティングではレスポンスヘッダーを切り替えられないため）。回線を絞るときは Chrome DevTools の Network タブ →「Throttling」を使ってください
- 収録モデル：DamagedHelmet（記事で使用）、blob-300k（ジオメトリ支配のモデル）
- three.js とデコーダは CDN（jsDelivr）から読み込みます

`docs/` は次のコマンドで作り直せます。

```bash
node build-pages.mjs                  # DamagedHelmet と blob-300k を収録
node build-pages.mjs DamagedHelmet    # モデルを指定する場合
```

DamagedHelmet: © 2016 ctxwing / theblueturtle_（[Khronos glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/DamagedHelmet)）、[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

## レンタルサーバーに置く（Xserver など、Apache + PHP）

`node server.mjs` と同じく全機能（配信方法 none / gzip / br / manual と帯域制限）が使えます。
配信の切り替えは `glb.php` が担当し、three.js とデコーダもそのサーバーから配信するので、
サーバーの設定で `.js` / `.wasm` が圧縮されるかも計測に反映されます。

```bash
node build-xserver.mjs                # → dist-xserver/（DamagedHelmet と blob-300k を収録）
```

`dist-xserver/` の**中身**を、FTP などで公開フォルダ（例：`public_html/glb-bench/`）にアップロードしてください。
`.htaccess`（ドットで始まるファイル）も忘れずに含めます。

- `.htaccess` で `.js` / `.wasm` を gzip 配信にしています。記事パターン02の「.wasm が無圧縮で配信されるケース」と比べたいときは、`<IfModule mod_deflate.c>` のブロックをコメントアウトしてください
- 帯域制限は PHP で 50ms ごとに分割して送る方式です。サーバー側でレスポンスが溜め込まれると効かないので、DL時間が想定より短いときは Chrome DevTools の「Throttling」を併用してください
- 元にしたファイルは `xserver/`（`glb.php` と `.htaccess`）にあります

## セットアップ

```bash
npm install
```

KTX2 も比べたい場合は [KTX-Software](https://github.com/KhronosGroup/KTX-Software/releases)（`toktx`）をインストールしてください。
Mac なら `brew install ktx` で入ります。入っていない場合、KTX2 系のバリエーションは自動でスキップされます。

## 使い方

```bash
# 1. 検証したいGLBを置いて、バリエーションを生成
node generate.mjs models/your-model.glb

# 2. サーバーを起動して、Chromeで開く
node server.mjs
# → http://localhost:5173/

# デコーダ（three.js の libs）の転送サイズを表で出す
node decoder-sizes.mjs
```

three.js 本体とデコーダ（`/three/` 以下）は gzip（レベル9）で配信します。
`node server.mjs --raw-libs` で起動すると無圧縮で配信し、「デコーダ」列もその値になります。

モデルは複数生成しておけば、ページ上のプルダウンで切り替えられます。

### ジオメトリ圧縮（Draco / Meshopt）を比べたいとき

**何を計測したいかでモデルを選んでください。** Draco と Meshopt はジオメトリしか触らないので、
テクスチャが重いモデル（例：`suzanne.glb` は1.78MBのうち1.19MBがPNG）だと、
どちらもファイル全体の差が数%にしかならず、計測結果がほぼ並びます。

ジオメトリ支配のモデルを作るスクリプトを同梱しています。

```bash
node make-model.mjs 300000          # → models/blob-300k.glb（30万三角形）
node generate.mjs models/blob-300k.glb
```

ノイズで変位させたトーラスを生成します。テクスチャは256pxを1枚だけ（ファイルの0.05%）なので、
ほぼ全部が頂点データです。三角形数は引数で変えられます（10万〜100万くらいが扱いやすい）。

## 生成されるバリエーション

| id | 内容 |
|---|---|
| raw | 元データ |
| webp | テクスチャを WebP に変換（転送は減るが、GPUメモリは変わらない） |
| draco | ジオメトリを Draco で圧縮 |
| meshopt | ジオメトリを Meshopt で圧縮 |
| ktx2 | テクスチャを KTX2 に変換（法線＝UASTC、それ以外＝ETC1S） |
| meshopt-ktx2 | Meshopt＋KTX2 |

どれも `.gz` と `.br` を合わせて生成します。

## 配信方法（ページで選べます）

| enc | 内容 |
|---|---|
| none | 無圧縮で配信 |
| gzip / br | `Content-Encoding` を付けて配信（ブラウザが自動で解凍する、一般的な方法） |
| manual | `.gz` を `Content-Encoding` なしで配信し、JS の `DecompressionStream` で解凍する |

## 計測のコツ

- **帯域制限**：サーバー側で絞れます。目安は 4G ≒ 10000〜20000kbps、遅い回線 ≒ 2000〜5000kbps です。
  ローカルだと一瞬でダウンロードが終わるので、ダウンロードの差を見たいときは必ず設定してください。
- **複製数**：表示後の描画の差を見たいときに増やします（25〜100 など）。
  複製はジオメトリとテクスチャを共有するので、GPUメモリは増えず、ドローコールと描画負荷だけが増えます。
- **FPS** はモニタのリフレッシュレートが上限です。差を見るときは「フレーム(sync)」の列を見てください。
- 実際のスマホで計測するなら、PCと同じLANにつないで `http://<PCのIP>:5173/` を開いてください。
- GPUメモリはジオメトリとテクスチャの合計から計算した**推定値**です（ミップマップ込み、レンダーターゲットなどは含みません）。
- 「得した量」は、同じ配信方法の raw の行がある場合だけ出ます。raw も選んで計測してください。
- 「ウォームアップ」ONだと、デコーダのダウンロードと初期化は計測時間に入りません（転送サイズは「デコーダ」列で別に見ます）。
  デコードの初期化コストも含めて見たいときはOFFにして、ページを再読み込みしてから計測してください。

## 予想される結果

- gzip / br：**転送サイズとダウンロード時間だけ**が変わります。パース以降は raw と同じです。
- manual：転送は gzip と同じです。そのうえで JS での解凍時間がかかります。
- テクスチャを多く含むGLBでは、gzip の効果は小さくなります（JPEG/PNG はもともと圧縮済みのため）。
- webp：転送は大きく減りますが、GPUメモリは減りません。
- ktx2：ファイルサイズは JPEG と同じくらい、場合によっては大きくなります。その代わり **GPUメモリが大きく減ります**。
- 表示後のフレーム時間は、ジオメトリの圧縮ではほぼ変わりません（デコードすると同じ頂点データに戻るため）。
- draco / meshopt：**テクスチャが重いモデルでは差が出ません**。ジオメトリ支配のモデルで比べてください。
  - 無圧縮配信なら Draco が圧勝しますが、**br を掛けると逆転することがあります**。
    Draco はすでにエントロピー符号化済みなので br がほぼ効かず、Meshopt は br 前提の設計で後段の圧縮がよく効くためです。
  - GPUメモリは Meshopt のほうが小さくなります（量子化した i16 / i8 のまま保持する。Draco は f32 に戻す）。
  - 一方デコードは Draco のほうが重く、ウォームアップOFFだと WASM の初期化コストも乗ります。
