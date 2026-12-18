// node --test store.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { store } from "./store.js";

// localStorage と同じ形の入れ物（node には localStorage が無い）
const memory = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
};

test("表示する期間: 覚えた値、古い月数からの読み替え、知らない値", () => {
  assert.equal(store(memory()).range(), "6m");
  assert.equal(store(memory({ "timeline.months": "1y" })).range(), "1y");
  assert.equal(store(memory({ "timeline.months": "3" })).range(), "3m");
  assert.equal(store(memory({ "timeline.months": "6" })).range(), "6m");
  assert.equal(store(memory({ "timeline.months": "0" })).range(), "all");
  assert.equal(store(memory({ "timeline.months": "9" })).range(), "6m");
  const mem = memory();
  store(mem).setRange("1m");
  assert.equal(mem.m.get("timeline.months"), "1m");
});

test("たたんだ行: 覚えた並び、壊れていたら全部開く", () => {
  const mem = memory();
  assert.deepEqual([...store(mem).folded()], []);
  store(mem).setFolded(new Set(["I1", "I2"]));
  assert.equal(mem.m.get("timeline.folded"), '["I1","I2"]');
  assert.deepEqual([...store(mem).folded()], ["I1", "I2"]);
  assert.deepEqual([...store(memory({ "timeline.folded": "{壊れ" })).folded()], []);
  assert.deepEqual([...store(memory({ "timeline.folded": "5" })).folded()], []); // 並びでないものも、全部開く
});

test("項目の控え: プロジェクトごとのキー、壊れていたら null", () => {
  const p = { name: "見本", owner: "example", number: 1 };
  const mem = memory();
  assert.equal(store(mem).kept(p), null);
  store(mem).keep(p, 123, [{ id: "1" }]);
  assert.equal(mem.m.get("timeline.items:example/1"), '{"at":123,"items":[{"id":"1"}]}');
  assert.deepEqual(store(mem).kept(p), { at: 123, items: [{ id: "1" }] });
  store(mem).keep(p, 124, [{ id: "1" }], { project: "P", start: "S", end: "E" }); // 日付の保存先も一緒に覚える
  assert.deepEqual(store(mem).kept(p).target, { project: "P", start: "S", end: "E" });
  assert.equal(store(memory({ "timeline.items:example/1": "{壊れ" })).kept(p), null);
});

test("出しているモードと、レビューの控え", () => {
  assert.equal(store(memory()).mode(), "projects");
  assert.equal(store(memory({ "timeline.mode": "なにか" })).mode(), "projects");
  const mem = memory();
  store(mem).setMode("reviews");
  assert.equal(store(mem).mode(), "reviews");
  assert.equal(store(mem).keptReviews(), null);
  store(mem).keepReviews({ at: 1, me: { login: "me" }, items: [{ id: "a" }], cut: false });
  assert.deepEqual(store(mem).keptReviews(), { at: 1, me: { login: "me" }, items: [{ id: "a" }], cut: false });
  // 壊れた控え・形の違う控えは捨てる
  assert.equal(store(memory({ "timeline.reviews": "{" })).keptReviews(), null);
  assert.equal(store(memory({ "timeline.reviews": "{}" })).keptReviews(), null);
});
