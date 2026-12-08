// node --test store.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { store } from "./store.js";

// localStorage と同じ形の入れ物（node には localStorage が無い）
const memory = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
};

const note = { item: null, start: null, end: null, quote: "", text: "全体に", images: [] };

test("コメント: セッションごとのキーに、並びの JSON で覚える", () => {
  const mem = memory();
  assert.deepEqual(store(mem).comments("s1"), []);
  store(mem).setComments("s1", [note]);
  assert.equal(mem.m.get("comments:s1"), JSON.stringify([note]));
  assert.deepEqual(store(mem).comments("s1"), [note]);
  assert.deepEqual(store(mem).comments("s2"), []); // 別のセッションのものは出さない
});

test("コメント: 壊れていたり、並びでなかったりしたら、何も付けていない状態から", () => {
  assert.deepEqual(store(memory({ "comments:s1": "{壊れ" })).comments("s1"), []);
  assert.deepEqual(store(memory({ "comments:s1": "5" })).comments("s1"), []);
  assert.deepEqual(store(memory({ "comments:s1": "null" })).comments("s1"), []);
});
