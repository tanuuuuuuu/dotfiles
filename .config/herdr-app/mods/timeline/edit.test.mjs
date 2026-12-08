// node --test edit.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { grips, hold, pulled, follow, typed, changed, changeText } from "./edit.js";
import { PULL_MIN } from "./look.js";

test("掴む場所: 左端・中・右端。切れている側の端は掴めない", () => {
  const whole = grips({ left: 100, width: 60 });
  assert.deepEqual(whole.map((g) => g.what), ["start", "move", "end"]);
  // 3 つの場所はすき間なく並び、両端は棒の外へ少しはみ出す
  assert.equal(whole[0].left + whole[0].width, whole[1].left);
  assert.equal(whole[1].left + whole[1].width, whole[2].left);
  assert.ok(whole[0].left < 100 && whole[2].left + whole[2].width > 160);
  assert.deepEqual(grips({ left: 0, width: 60, cutLeft: true }).map((g) => g.what), ["move", "end"]);
  assert.deepEqual(grips({ left: 100, width: 60, cutRight: true }).map((g) => g.what), ["start", "move"]);
  assert.deepEqual(grips({ left: 0, width: 60, cutLeft: true, cutRight: true }), [{ what: "move", left: 0, width: 60 }]);
});

test("掴む場所: 開始日の無い棒は、左半分が開始日、右半分が期限", () => {
  const g = grips({ left: 100, width: 4, noStart: true });
  assert.deepEqual(g.map((x) => x.what), ["start", "end"]);
  assert.equal(g[0].left + g[0].width, g[1].left);
});

test("引いたぶんの日付: 1 日ごとに止まる", () => {
  const g = (what) => ({ what, start: "2026-12-01", end: "2026-12-20", per: 10 });
  assert.deepEqual(pulled(g("move"), 30), { start: "2026-12-04", end: "2026-12-23" });
  assert.deepEqual(pulled(g("move"), -14), { start: "2026-11-30", end: "2026-12-19" });
  assert.deepEqual(pulled(g("move"), 4), { start: "2026-12-01", end: "2026-12-20" }); // 半日に満たない動きは、動かさない
  assert.deepEqual(pulled(g("end"), 40), { start: "2026-12-01", end: "2026-12-24" });
  assert.deepEqual(pulled(g("start"), 20), { start: "2026-12-03", end: "2026-12-20" });
});

test("引いたぶんの日付: 開始日と期限は入れ替わらない。年もまたぐ", () => {
  const g = (what) => ({ what, start: "2026-12-01", end: "2026-12-20", per: 10 });
  assert.deepEqual(pulled(g("end"), -900), { start: "2026-12-01", end: "2026-12-01" });
  assert.deepEqual(pulled(g("start"), 900), { start: "2026-12-20", end: "2026-12-20" });
  assert.deepEqual(pulled(g("move"), 200), { start: "2026-12-21", end: "2027-01-09" });
});

test("引いたぶんの日付: 開始日が無いもの", () => {
  const g = (what) => ({ what, start: null, end: "2026-12-20", per: 10 });
  assert.deepEqual(pulled(g("start"), -30), { start: "2026-12-17", end: "2026-12-20" }); // 左へ引くと、開始日が入る
  assert.deepEqual(pulled(g("start"), 30), { start: null, end: "2026-12-20" });         // 右へ引いても、入らない
  assert.deepEqual(pulled(g("end"), -50), { start: null, end: "2026-12-15" });           // 期限は、どちらへも動く
  assert.deepEqual(pulled(g("move"), 20), { start: null, end: "2026-12-22" });
});

test("引いたぶんの日付: 棒の無い行は、押した日から、いまの日まで（表示する期間の外へは出ない）", () => {
  const from = 20789, g = { what: "create", start: null, end: null, per: 10, at: 25, from, to: from + 30 }; // 20789 = 2026-12-02
  assert.deepEqual(pulled(g, 4), { start: "2026-12-04", end: "2026-12-04" });   // 同じ日の中なら 1 日だけ
  assert.deepEqual(pulled(g, 30), { start: "2026-12-04", end: "2026-12-07" });
  assert.deepEqual(pulled(g, -20), { start: "2026-12-02", end: "2026-12-04" }); // 左へ引けば、押した日が期限
  assert.deepEqual(pulled(g, -900), { start: "2026-12-02", end: "2026-12-04" });
  assert.deepEqual(pulled(g, 900), { start: "2026-12-04", end: "2026-12-31" });
  assert.deepEqual(pulled({ ...g, start: "2026-11-01" }, 30), { start: "2026-12-04", end: "2026-12-07" }); // 開始日だけあったものも、引いた範囲で入れ直す
});

test("掴んだときに覚えておく値: 棒の無い行は、押した位置が分からなければ掴まない", () => {
  const item = { id: "x", project: "A", title: "t", start: "2026-12-01", end: "2026-12-20" };
  const ax = { per: 10, from: 20786, to: 20877 };
  assert.deepEqual(hold(item, "end", ax, null, 200),
    { id: "x", project: "A", what: "end", per: 10, from: 20786, to: 20877, at: null, x0: 200, start: "2026-12-01", end: "2026-12-20", moved: false, now: null });
  assert.equal(hold({ ...item, start: null, end: null }, "create", ax, null, 200), null);
  assert.equal(hold({ ...item, start: null, end: null }, "create", ax, 35, 200).at, 35);
});

test("引いている最中に描き直す日付: 小さな動きは引いたことにせず、同じ日付なら描き直さない", () => {
  const g = { what: "end", start: "2026-12-01", end: "2026-12-20", per: 10, moved: false, now: null };
  assert.equal(follow(g, PULL_MIN - 1), null);
  assert.equal(follow(g, -(PULL_MIN - 1)), null);
  // PULL_MIN 動かせば、日付が元のままでも引いたことになる（元の位置の枠を出すため、描き直す）
  assert.deepEqual(follow(g, PULL_MIN), { start: "2026-12-01", end: "2026-12-20" });
  // 引いたことになった後は、小さな動きでも追う。日付が変わらなければ null
  const held = { ...g, moved: true, now: { start: "2026-12-01", end: "2026-12-22" } };
  assert.equal(follow(held, 20), null);
  assert.equal(follow(held, 24), null);
  assert.deepEqual(follow(held, 1), { start: "2026-12-01", end: "2026-12-20" });
  assert.deepEqual(follow(held, 30), { start: "2026-12-01", end: "2026-12-23" });
});

test("打った日付: 保存する日付と、保存できない形", () => {
  const item = { start: "2026-12-01", end: "2026-12-20" };
  assert.deepEqual(typed(item, "end", "26/12/24"), { start: "2026-12-01", end: "2026-12-24" });
  assert.deepEqual(typed(item, "start", " 26/12/05 "), { start: "2026-12-05", end: "2026-12-20" });
  // 空は、その日付だけを消す
  assert.deepEqual(typed(item, "start", ""), { start: null, end: "2026-12-20" });
  assert.deepEqual(typed(item, "end", ""), { start: "2026-12-01", end: null });
  // 形が違う・暦に無い
  assert.equal(typed(item, "end", "12/24"), null);
  assert.equal(typed(item, "end", "26/02/30"), null);
  // 開始日が期限より後になるもの（同じ日はよい）
  assert.equal(typed(item, "start", "26/12/21"), null);
  assert.equal(typed(item, "end", "26/11/30"), null);
  assert.deepEqual(typed(item, "start", "26/12/20"), { start: "2026-12-20", end: "2026-12-20" });
  // 片方しか無ければ、前後は比べない
  assert.deepEqual(typed({ start: null, end: "2026-12-20" }, "end", "27/01/01"), { start: null, end: "2027-01-01" });
  assert.deepEqual(typed({ start: null, end: null }, "start", "27/01/01"), { start: "2027-01-01", end: null });
});

test("変える前との差: 変わった日付だけを、start・end の順に", () => {
  const before = { start: "2026-12-01", end: "2026-12-20" };
  assert.deepEqual(changed(before, { start: "2026-12-01", end: "2026-12-24" }), { end: "2026-12-24" });
  assert.deepEqual(changed(before, { start: null, end: "2026-12-20" }), { start: null });
  assert.deepEqual(Object.keys(changed(before, { end: "2026-12-24", start: "2026-12-03" })), ["start", "end"]);
  assert.equal(changed(before, { ...before }), null);
  assert.equal(changed({ start: null, end: null }, { start: null, end: null }), null);
});

test("変えた中身の言葉", () => {
  const before = { start: "2026-12-01", end: "2026-12-20" };
  assert.equal(changeText(before, { start: "2026-12-01", end: "2026-12-24" }), "期限 26/12/20 → 26/12/24");
  assert.equal(changeText(before, { start: "2026-12-03", end: "2026-12-20" }), "開始日 26/12/01 → 26/12/03");
  assert.equal(changeText(before, { start: "2026-12-03", end: "2026-12-22" }), "期間 26/12/01 – 26/12/20 → 26/12/03 – 26/12/22");
  assert.equal(changeText({ start: null, end: "2026-12-20" }, { start: "2026-12-17", end: "2026-12-20" }), "開始日 なし → 26/12/17");
  assert.equal(changeText(before, before), "");
  assert.equal(changeText({ start: null, end: null }, before), "期間 26/12/01 – 26/12/20");
  assert.equal(changeText(before, { start: null, end: null }), "期間 26/12/01 – 26/12/20 → なし");
});
