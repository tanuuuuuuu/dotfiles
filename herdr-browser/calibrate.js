// 「ブラウザを置く四角」の位置を、Herdr の画面写真から実測する。
// Herdr の mod（browser-pane）は、ブラウザ用の列を目印の色 #101217 で塗っている（普段の背景 #101216 と 1 だけ違うので目には見えない）。
// 写真の中からその色の四角を探せば、列の正確な位置がわかる。計算で求めないのは、
// Herdr の内部の余白や境界線の太さまで再現するのが難しく、少しでもずれると見た目で気づくから。
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const zlib = require("node:zlib");

// PNG を「1 画素 = 4 バイト（RGBA）」の生データに戻す。npm の部品を入れない方針なので自前で書く。
// Electron の nativeImage でも読めるが、色の補正（カラープロファイル）がかかって画素の値が 1 ずれると
// 「ちょうど #101217 の画素」を数える方法が壊れるので、値をそのまま取り出せる自前の方法にしている。
function decodePng(buf) {
  let pos = 8, width = 0, height = 0, channels = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString("ascii", pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      const depth = body[8], color = body[9], interlace = body[12];
      if (depth !== 8 || interlace !== 0 || (color !== 6 && color !== 2)) throw new Error(`未対応の PNG 形式 (depth ${depth}, color ${color})`);
      channels = color === 6 ? 4 : 3;
    } else if (type === "IDAT") idat.push(body);
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  // PNG は行ごとに「上や左の画素との差」で圧縮されている（フィルタ）。それを元に戻す
  const stride = width * channels, out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride, up = row - stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? out[row + i - channels] : 0, b = y > 0 ? out[up + i] : 0;
      const c = i >= channels && y > 0 ? out[up + i - channels] : 0;
      let v = raw[src + i];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[row + i] = v & 255;
    }
  }
  return { width, height, channels, data: out };
}

// 目印の色の画素を「縦の列ごと」「横の行ごと」に数え、多い所が続く範囲を四角とみなす。
// 単純に「目印の色の画素を全部囲む四角」にしないのは、文字のふちなどに偶然同じ色の画素が
// 少しだけ混ざっていて、それを拾うと四角が大きく外れるから。
function findMark(img, hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const { width, height, channels, data } = img;
  const cols = new Uint32Array(width), rows = new Uint32Array(height);
  for (let y = 0; y < height; y++) {
    let p = y * width * channels;
    for (let x = 0; x < width; x++, p += channels) {
      if (data[p] === r && data[p + 1] === g && data[p + 2] === b) { cols[x]++; rows[y]++; }
    }
  }
  const x = run(cols), y = run(rows);
  if (!x || !y) return null;
  // 確認用: 見つけた四角の中が本当に目印の色で埋まっている割合
  let hit = 0;
  for (let yy = y[0]; yy < y[1]; yy++) for (let xx = x[0]; xx < x[1]; xx++) {
    const p = (yy * width + xx) * channels;
    if (data[p] === r && data[p + 1] === g && data[p + 2] === b) hit++;
  }
  return { x: x[0], y: y[0], width: x[1] - x[0], height: y[1] - y[0], fill: hit / ((x[1] - x[0]) * (y[1] - y[0])) };
}

// 一番多い所から左右へ「最大の半分より多い」間だけ広げる。終わりは含まない [start, end)。
// 列の角が丸くても、角の数画素ぶん数が減るだけで半分を割ることはないので、四角は角まで含めた大きさになる
function run(counts) {
  let best = 0;
  for (let i = 1; i < counts.length; i++) if (counts[i] > counts[best]) best = i;
  if (counts[best] === 0) return null;
  const half = counts[best] / 2;
  let s = best, e = best + 1;
  while (s > 0 && counts[s - 1] > half) s--;
  while (e < counts.length && counts[e] > half) e++;
  return [s, e];
}

// herdr-app shot で Herdr 自身の画面だけを撮り、四角を探して画面上の位置（ポイント）に直す。
// 自分の窓が列を覆っていても、Herdr が別のデスクトップにいても撮れるのがこの方法の強み。
// 写真は実際の画素（Retina なら 2 倍）なので、host（tracker が知らせる Herdr の窓。単位はポイント）の幅との比で割って戻す。
async function measure({ herdrApp, file, host, slot }) {
  const t0 = Date.now();
  await new Promise((ok, ng) => execFile(herdrApp, ["shot", file], { timeout: 5000 }, (e) => (e ? ng(e) : ok())));
  const t1 = Date.now();
  const img = decodePng(fs.readFileSync(file));
  const t2 = Date.now();
  const mark = findMark(img, slot.mark || "#101217"); // 予備の値は browser-pane の mod の MARK と同じ
  const timing = { shotMs: t1 - t0, decodeMs: t2 - t1, findMs: Date.now() - t2 };
  const scale = img.width / host.w;
  // 失敗するのは、たとえば列が描かれる前や大きさが変わる途中に撮ったとき。dock.js が少し待って撮り直す
  if (!mark) return { ok: false, reason: "目印が見つからない", timing };
  const want = { width: slot.size.width * scale, height: slot.size.height * scale };
  if (Math.abs(mark.width - want.width) > 2 || Math.abs(mark.height - want.height) > 2) {
    return { ok: false, reason: "大きさが slot.size と合わない", mark, want, timing };
  }
  // 全画面でないときは窓の上にタイトルバーがあり、写真は「中身の部分」だけなので、その高さ分ずらす
  const titleBar = host.h - img.height / scale;
  const rect = { x: host.x + mark.x / scale, y: host.y + titleBar + mark.y / scale, width: mark.width / scale, height: mark.height / scale };
  // 列の角が丸いとき、見つけた四角の左下の隅の画素は丸みの外側にあり、Herdr が「角の外側の色」で塗っている。
  // ブラウザの下の角を丸く見せるための小さな覆い（tabs.js）が、この色を使う（左右とも同じ色とみなす）。
  // 角が丸くないときは目印の色そのものが取れるが、そのときは丸みが 0 なので覆いは出ない
  const p = ((mark.y + mark.height - 1) * img.width + mark.x) * img.channels;
  const outside = "#" + [0, 1, 2].map((i) => img.data[p + i].toString(16).padStart(2, "0")).join("");
  return { ok: true, rect, mark, scale, outside, timing };
}

module.exports = { measure, decodePng, findMark };
