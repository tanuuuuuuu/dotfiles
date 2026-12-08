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
  assert.equal(store(memory({ "timeline.items:example/1": "{壊れ" })).kept(p), null);
});

test("並び替え: 覚えた指定、何も無い・壊れている・知らない項目なら期限の早い順", () => {
  const mem = memory(), first = [{ key: "end", desc: false }];
  assert.deepEqual(store(mem).sort(), first);
  store(mem).setSort([{ key: "state", desc: false }, { key: "end", desc: true }]);
  assert.deepEqual(store(mem).sort(), [{ key: "state", desc: false }, { key: "end", desc: true }]);
  store(mem).setSort([]);
  assert.deepEqual(store(mem).sort(), []); // 札を全部外した状態も覚える
  assert.deepEqual(store(memory({ "timeline.sort": "{壊れ" })).sort(), first);
  assert.deepEqual(store(memory({ "timeline.sort": '[{"key":"知らない","desc":false}]' })).sort(), first);
});
