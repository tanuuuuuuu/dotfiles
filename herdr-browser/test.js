// 窓に触れない「純粋な」部分（dock.js の decide、calibrate.js の findMark、sessions.js、present.js）の確認。
// 実行: node --test test.js（Electron は要らない。Node だけで動く）
const test = require("node:test");
const assert = require("node:assert/strict");
const { decide, coveredBy } = require("./dock");
const { findMark } = require("./calibrate");
const { createSessions } = require("./sessions");
const { sameAddress, toUrl } = require("./tabs");
const { createPresenter } = require("./present");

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

test("別のセッションに切り替えて列を畳んでいる途中（blocked）は、列が残っていても隠す", () => {
  const { m, rects } = shownAt(0);
  assert.equal(decide(m, { host, slot, now: 1000, rects, covered: false, blocked: true }).want, "hide");
  assert.equal(decide(m, { host, slot, now: 1000, rects, covered: false, blocked: false }).want, "show");
});

// sessions.js の相手役。tabs はセッションごとのタブの枚数だけを持ち、pane は頼まれた出し入れを記録する。
// 本物と同じく、頼まれた出し入れは少し遅れて paneChanged として返ってくるので、それは settle() で起こす
function sessionsRig(counts = {}) {
  const calls = [], blocks = [];
  const rig = { calls, blocks, counts, clock: 0, scope: null };
  const tabs = { count: (id) => counts[id] ?? 0, setScope: (id) => { rig.scope = id; }, prune: (live) => { rig.pruned = live; } };
  rig.s = createSessions({ tabs, pane: (v) => calls.push(v), setBlocked: (b) => blocks.push(b), now: () => rig.clock });
  rig.settle = () => rig.s.paneChanged(calls.at(-1));
  return rig;
}

test("セッション: ページを開いたセッションでは列を出し、別のセッションに切り替えたら畳み、戻ったら出し直す", () => {
  const r = sessionsRig({ A: 1 });
  r.s.want("A");
  assert.equal(r.s.enter("A"), true);
  assert.deepEqual(r.calls, [true]);
  r.settle();
  assert.equal(r.s.enter("B"), true);
  assert.equal(r.scope, "B");
  assert.deepEqual(r.calls, [true, false]);
  assert.equal(r.blocks.at(-1), true); // 列が消えるまでの間、前のセッションのページを見せない
  r.settle();
  assert.equal(r.blocks.at(-1), false);
  assert.equal(r.s.waiting(), true); // A に戻ったら出すブラウザが残っている
  r.s.enter("A");
  assert.deepEqual(r.calls, [true, false, true]);
});

test("セッション: 今見ていないセッションにページが開かれても列は出さず、そのセッションに入ったときに出す", () => {
  const r = sessionsRig({ B: 1 });
  r.s.enter("A");
  r.s.want("B");
  r.s.enter("A");
  assert.deepEqual(r.calls, []);
  r.s.enter("B");
  assert.deepEqual(r.calls, [true]);
});

test("セッション: 人が列を畳んだセッションは、戻っても出さない。人が出したセッションは、戻ったら出す", () => {
  const r = sessionsRig({ A: 1, B: 1 });
  r.s.want("A");
  r.s.enter("A");
  r.settle();
  r.s.paneChanged(false); // 人がキーで畳んだ（自分は頼んでいない）
  r.s.enter("B");
  r.s.paneChanged(true);  // 人がキーで出した
  r.s.enter("A");
  assert.deepEqual(r.calls, [true, false]); // A では畳む
  r.settle();
  r.s.enter("B");
  assert.deepEqual(r.calls, [true, false, true]); // B では出し直す
});

test("セッション: 自分が頼んだ出し入れは、人の操作として覚えない。頼みが通らなければ 2 秒後に頼み直せる", () => {
  const r = sessionsRig({ A: 1 });
  r.s.want("A");
  r.s.enter("A");
  r.settle();
  r.s.enter("B");          // 畳むよう頼む
  r.s.paneChanged(false);  // 頼んだとおり畳まれた。B の希望としては覚えない（＝もともと希望なし）
  r.s.enter("A");          // 出すよう頼む
  r.s.enter("A");          // 反映を待っている間は、重ねて頼まない
  assert.deepEqual(r.calls, [true, false, true]);
  r.clock = 2000;          // 反映されないまま 2 秒たった
  r.s.enter("A");
  assert.deepEqual(r.calls, [true, false, true, true]);
});

test("セッション: 閉じられたセッションの記憶は捨てる（今見ているセッションは残す）", () => {
  const r = sessionsRig({ A: 1, B: 1 });
  r.s.want("A");
  r.s.want("B");
  r.s.enter("A");
  r.settle();
  r.counts.B = 0; // tabs.prune が B のタブを閉じたあとの状態
  r.s.forget(new Set(["C"]));
  assert.deepEqual([...r.pruned], ["C"]);
  assert.equal(r.s.waiting(), true); // A は残っている
  r.s.enter("B");
  assert.deepEqual(r.calls, [true, false]); // B はもう出さない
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

// ---- tabs.js の sameAddress（open が「もう表示しているか」を決める比べ方）----
test("同じ場所: 末尾の / の違いだけなら同じ、ページ内の位置（#）や問い合わせ（?）が違えば別", () => {
  assert.equal(sameAddress("https://example.com/a", "https://example.com/a/"), true);
  assert.equal(sameAddress("https://example.com/a#x", "https://example.com/a#x"), true);
  assert.equal(sameAddress("https://example.com/a#x", "https://example.com/a#y"), false);
  assert.equal(sameAddress("https://example.com/a", "https://example.com/a/b"), false);
  assert.equal(sameAddress("https://example.com/a?p=1", "https://example.com/a?p=2"), false);
});

test("同じ場所: まだ何も表示していないタブ（URL が空）は、どの URL とも同じにならない", () => {
  assert.equal(sameAddress("", "https://example.com/"), false);
  assert.equal(sameAddress(null, "https://example.com/"), false);
});

// ---- present.js（見えるタブを入れ替える手順）----
// 相手役。ページは名前だけの文字列で、頼まれた操作を順に記録する。「描けた」は paint(名前) で起こす
function presenterRig() {
  const calls = [], waiting = new Map();
  const rig = { calls, settled: 0 };
  rig.p = createPresenter({
    show: (t) => calls.push(`show ${t}`), hide: (t) => calls.push(`hide ${t}`), raise: (t) => calls.push(`raise ${t}`),
    painted: (t) => new Promise((done) => waiting.set(t, done)),
    onSettled: () => { rig.settled++; },
  });
  rig.paint = async (t) => { waiting.get(t)(); await null; await null; };
  return rig;
}

test("入れ替え: 次のページは今のページの下で表示にし、描けてから上に出して、前のページを下げる", async () => {
  const r = presenterRig();
  r.p.want("A");
  await r.paint("A");
  r.calls.length = 0;
  r.p.want("B");
  assert.deepEqual(r.calls, ["show B", "raise A"]); // B は表示にするが、A を手前に出し直すので見えない
  assert.equal(r.p.settled(), false);
  assert.equal(r.p.front(), "A");
  await r.paint("B");
  assert.deepEqual(r.calls, ["show B", "raise A", "raise B", "hide A"]);
  assert.equal(r.p.settled(), true);
  assert.equal(r.p.front(), "B");
});

test("入れ替え: 何も出ていないときも、描けるまでは「まだ」（窓を隠している間に始まったら、描けるまで窓を出さない）", async () => {
  const r = presenterRig();
  assert.equal(r.p.settled(), true); // 出すページが無いなら、待つものも無い
  r.p.want("A");
  assert.deepEqual(r.calls, ["show A"]);
  assert.equal(r.p.settled(), false);
  await r.paint("A");
  assert.equal(r.p.settled(), true);
  assert.equal(r.settled, 1);
});

test("入れ替え: 待っている間に別のページへ切り替えたら、前の準備は捨てる。遅れて届いた「描けた」は無視する", async () => {
  const r = presenterRig();
  r.p.want("A");
  await r.paint("A");
  r.p.want("B");
  r.p.want("C");
  r.calls.length = 0;
  await r.paint("B"); // もう要らないページが描けた
  assert.deepEqual(r.calls, []);
  assert.equal(r.p.front(), "A");
  await r.paint("C");
  assert.deepEqual(r.calls, ["raise C", "hide A"]);
});

test("入れ替え: 待っている間に元のページへ戻したら、準備していたページを下げるだけで済む", async () => {
  const r = presenterRig();
  r.p.want("A");
  await r.paint("A");
  r.p.want("B");
  r.calls.length = 0;
  r.p.want("A");
  assert.deepEqual(r.calls, ["hide B"]);
  assert.equal(r.p.settled(), true);
  await r.paint("B");
  assert.equal(r.p.front(), "A");
});

test("入れ替え: 出すページが無くなったら、今のページをすぐ下げる。同じ頼みを重ねても何も起きない", async () => {
  const r = presenterRig();
  r.p.want("A");
  await r.paint("A");
  r.calls.length = 0;
  r.p.want("A");
  assert.deepEqual(r.calls, []);
  r.p.want(null);
  r.p.want(null);
  assert.deepEqual(r.calls, ["hide A"]);
  assert.equal(r.p.front(), null);
  assert.equal(r.p.settled(), true);
});

test("入れ替え: 閉じられたページ（drop）には、もう何も頼まない", async () => {
  const r = presenterRig();
  r.p.want("A");
  await r.paint("A");
  r.p.want("B");
  r.calls.length = 0;
  r.p.drop("B"); // 準備中のページが閉じられた
  r.p.drop("A"); // 出ていたページも閉じられた
  r.p.want("C");
  await r.paint("B");
  await r.paint("C");
  assert.deepEqual(r.calls, ["show C", "raise C"]);
  assert.equal(r.p.front(), "C");
});

// ---- tabs.js の toUrl（アドレス欄に打った文字を URL にする）----
test("アドレス欄: 手元のファイルの場所はそのファイルを開く。URL らしい文字は https、そうでなければ検索", () => {
  assert.equal(toUrl("/Users/x/repos/a b/hunt.html", true), "file:///Users/x/repos/a%20b/hunt.html");
  assert.equal(toUrl("~/hunt.html", true), `file://${require("node:os").homedir()}/hunt.html`);
  assert.equal(toUrl("example.com/a", true), "https://example.com/a");
  assert.equal(toUrl("localhost:3000", true), "http://localhost:3000");
  assert.equal(toUrl("東京 天気", true), "https://www.google.com/search?q=" + encodeURIComponent("東京 天気"));
});

// ---- dock.js の coveredBy（Herdr のオーバーレイのうち、ブラウザを隠す理由になるものがあるか）----
test("左下の通知（my-toast）だけならブラウザを隠さない。モーダルや同梱の通知（右下に出る）があれば隠す", () => {
  assert.equal(coveredBy([]), false);
  assert.equal(coveredBy(undefined), false);
  assert.equal(coveredBy(["my-toast"]), false);
  assert.equal(coveredBy(["my-toast", "my-toast"]), false);
  assert.equal(coveredBy(["toast"]), true);
  assert.equal(coveredBy(["my-toast", "issues"]), true);
});
