// 窓に触れない「純粋な」部分（dock.js の decide と calibrate.js の findMark）の確認。
// 実行: node --test test.js（Electron は要らない。Node だけで動く）
const test = require("node:test");
const assert = require("node:assert/strict");
const { decide } = require("./dock");
const { findMark } = require("./calibrate");

// decide の材料。列は幅 600 / レイアウト上 500 なので、拡大率（zoom）は 1.2
const host = { id: 1, x: 0, y: 0, w: 2000, h: 1200 };
const slot = { visible: true, size: { width: 600, height: 1000 }, shape: "A", struct: "S", px: 500, rightPx: 400 };
const measured = { x: 1000, y: 50, width: 600, height: 1000 };

// 初めて見た Herdr の窓で 250 ms 待ち、実測し、その結果で出したところまで進める
function shownAt(t, rects = new Map()) {
  let d = decide({ hostKey: null, since: 0 }, { host, slot, now: t, rects, covered: false });
  d = decide(d.m, { host, slot, now: t + 250, rects, covered: false });
  rects.set(d.key, measured);
  return { ...decide(d.m, { host, slot, now: t + 260, rects, covered: false }), rects };
}
const resized = (px, rightPx = slot.rightPx) =>
  ({ ...slot, px, rightPx, shape: `A${px}`, size: { width: px * 1.2, height: 1000 } });

test("初めて見た窓は 250 ms 待ってから実測を頼み、実測済みなら出す", () => {
  const rects = new Map();
  const first = decide({ hostKey: null, since: 0 }, { host, slot, now: 1000, rects, covered: false });
  assert.equal(first.want, "hide");
  assert.equal(decide(first.m, { host, slot, now: 1249, rects, covered: false }).want, "hide");
  const later = decide(first.m, { host, slot, now: 1250, rects, covered: false });
  assert.equal(later.want, "measure");
  rects.set(later.key, measured);
  const d = decide(later.m, { host, slot, now: 1260, rects, covered: false });
  assert.equal(d.want, "show");
  assert.deepEqual(d.rect, measured);
});

test("Herdr の窓が動いたら 250 ms 隠し、その後は撮り直す", () => {
  const { m, rects } = shownAt(0);
  const moved = { ...host, x: 10 };
  const d = decide(m, { host: moved, slot, now: 1000, rects, covered: false });
  assert.equal(d.want, "hide");
  assert.equal(decide(d.m, { host: moved, slot, now: 1249, rects, covered: false }).want, "hide");
  assert.equal(decide(d.m, { host: moved, slot, now: 1250, rects, covered: false }).want, "measure");
});

test("列の幅だけ変わったら、右端を据え置いて計算で出す。300 ms 落ち着いたら確かめを頼む", () => {
  const { m, rects } = shownAt(0);
  const s = resized(540);
  const d = decide(m, { host, slot: s, now: 1000, rects, covered: false });
  assert.equal(d.want, "show");
  assert.deepEqual(d.rect, { x: 1600 - 648, y: 50, width: 648, height: 1000 });
  assert.equal(d.verify, false);
  assert.equal(decide(d.m, { host, slot: s, now: 1299, rects, covered: false }).verify, false);
  assert.equal(decide(d.m, { host, slot: s, now: 1300, rects, covered: false }).verify, true);
});

test("右隣の列の幅が変わったら、左端を据え置いて計算で出す", () => {
  const { m, rects } = shownAt(0);
  const d = decide(m, { host, slot: resized(460, 440), now: 1000, rects, covered: false });
  assert.equal(d.want, "show");
  assert.deepEqual(d.rect, { x: 1000, y: 50, width: 552, height: 1000 });
});

test("出ている列の顔ぶれ（struct）が変わったら、計算せずに実測する", () => {
  const { m, rects } = shownAt(0);
  const d = decide(m, { host, slot: { ...resized(540), struct: "T" }, now: 1000, rects, covered: false });
  assert.equal(d.want, "measure");
});

test("Herdr がモーダルを出している間は隠す", () => {
  const { m, rects } = shownAt(0);
  assert.equal(decide(m, { host, slot, now: 1000, rects, covered: true }).want, "hide");
  assert.equal(decide(m, { host, slot, now: 1000, rects, covered: false }).want, "show");
});

test("モーダルの有無がまだ分からない間（covered が null）も隠す", () => {
  const { m, rects } = shownAt(0);
  assert.equal(decide(m, { host, slot, now: 300, rects, covered: null }).want, "hide");
  assert.equal(decide(m, { host, slot, now: 310, rects, covered: false }).want, "show");
});

test("実測に失敗したら、次の再挑戦の時刻までは頼まず、時刻が来たらまた頼む（あきらめない）", () => {
  const rects = new Map();
  let d = decide({ hostKey: null, since: 0 }, { host, slot, now: 0, rects, covered: false });
  d = decide(d.m, { host, slot, now: 250, rects, covered: false });
  assert.equal(d.want, "measure");
  const failed = { ...d.m, failKey: d.key, fails: 99, retryAt: 5250 }; // 何度失敗していても、待つのは retryAt まで
  assert.equal(decide(failed, { host, slot, now: 5249, rects, covered: false }).want, "hide");
  assert.equal(decide(failed, { host, slot, now: 5250, rects, covered: false }).want, "measure");
});

test("findMark は目印の四角だけを返し、離れた所の同じ色の画素には引きずられない", () => {
  const width = 120, height = 90, bg = [0x10, 0x12, 0x16], mark = [0x10, 0x12, 0x17];
  const data = Buffer.alloc(width * height * 4);
  const paint = (x, y, [r, g, b]) => data.set([r, g, b, 255], (y * width + x) * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) paint(x, y, bg);
  for (let y = 10; y < 70; y++) for (let x = 20; x < 60; x++) paint(x, y, mark);
  for (const [x, y] of [[2, 2], [3, 2], [4, 2], [100, 80], [110, 5], [90, 40]]) paint(x, y, mark); // 文字のふちなどの「偶然同じ色」
  assert.deepEqual(findMark({ width, height, channels: 4, data }, "#101217"), { x: 20, y: 10, width: 40, height: 60, fill: 1 });
});
