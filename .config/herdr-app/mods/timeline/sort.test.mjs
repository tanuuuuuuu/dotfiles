// node --test sort.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SORT, added, flipped, removed, unused, valid } from "./sort.js";
import { tree } from "./tree.js";

const mine = (id, over) => ({ id, issue: id, project: "A", title: id, parents: [], start: null, end: null, doing: false, moved: null, ...over });
const order = (items, sort) => tree(items, new Set(), sort).map((r) => `${"  ".repeat(r.depth)}${r.item.id}`);
const by = (key, desc = false) => ({ key, desc });

const ITEMS = [
  mine("a", { end: "2027-03-31", start: "2026-10-15", doing: true, moved: "2026-10-01" }),
  mine("b", { end: "2026-12-20", start: "2026-12-10", moved: "2026-11-01" }),
  mine("b-kid", { end: "2027-06-30", start: "2026-11-01", doing: true, moved: "2026-12-08", parents: [{ issue: "b" }] }),
  mine("b-kid-2", { end: "2027-01-15", parents: [{ issue: "b" }] }),
  mine("c", {}),
];

test("並び替え: 木は保ち、兄弟どうしを並べる。親は枝の代表値で比べる", () => {
  // 何も指定しなければ、期限の早い順（値の無いものは最後）
  assert.deepEqual(order(ITEMS), ["b", "  b-kid-2", "  b-kid", "a", "c"]);
  assert.deepEqual(order(ITEMS, DEFAULT_SORT), order(ITEMS));
  // 逆順: 枝の中でいちばん遅い期限で比べる（b の枝は、子の 2027-06-30）。値の無いものは、逆順でも最後
  assert.deepEqual(order(ITEMS, [by("end", true)]), ["b", "  b-kid", "  b-kid-2", "a", "c"]);
  // 開始日: b の枝の代表値は、早い順なら子の 2026-11-01、逆順なら b 自身の 2026-12-10
  assert.deepEqual(order(ITEMS, [by("start")]), ["a", "b", "  b-kid", "  b-kid-2", "c"]);
  assert.deepEqual(order(ITEMS, [by("start", true)]), ["b", "  b-kid", "  b-kid-2", "a", "c"]);
  // 動いた日: 早い順は、長く動いていないものが上。逆順は、最近動いた子（2026-12-08）を持つ b の枝が上
  assert.deepEqual(order(ITEMS, [by("moved")]), ["a", "b", "  b-kid", "  b-kid-2", "c"]);
  assert.deepEqual(order(ITEMS, [by("moved", true)]), ["b", "  b-kid", "  b-kid-2", "a", "c"]);
  // 題名は、その行自身の値で比べる
  assert.deepEqual(order(ITEMS, [by("title", true)]), ["c", "b", "  b-kid-2", "  b-kid", "a"]);
});

test("並び替え: 複数の項目（同じ値どうしを、次の項目で比べる）", () => {
  const items = [
    mine("todo-soon", { end: "2026-12-10" }),
    mine("doing-late", { end: "2027-02-01", doing: true }),
    mine("doing-soon", { end: "2026-12-20", doing: true }),
    mine("todo-late", { end: "2027-01-10" }),
  ];
  // 進行中を先に、その中では期限の早い順
  assert.deepEqual(order(items, [by("state"), by("end")]), ["doing-soon", "doing-late", "todo-soon", "todo-late"]);
  // 順を入れ替えると、期限が先に効く
  assert.deepEqual(order(items, [by("end"), by("state")]), ["todo-soon", "doing-soon", "todo-late", "doing-late"]);
  // まだ始めていないものを先に、その中では期限の遅い順
  assert.deepEqual(order(items, [by("state", true), by("end", true)]), ["todo-late", "todo-soon", "doing-late", "doing-soon"]);
  // 何も選んでいなければ、題名の順
  assert.deepEqual(order(items, []), ["doing-late", "doing-soon", "todo-late", "todo-soon"]);
});

test("並び替え: つなぎの行（担当外の親）の日付は使わず、下の自分の担当分で決まる", () => {
  const up = { issue: "old", title: "閉じた親", ref: "r#1", url: null, closed: true, start: "2020-01-01", end: "2020-01-31" };
  const items = [mine("soon", { end: "2026-12-10" }), mine("later", { end: "2027-01-10", parents: [up] })];
  assert.deepEqual(order(items, [by("end")]), ["soon", "outside:old", "  later"]);
});

test("並び替えの指定を直す", () => {
  const sort = [by("end"), by("state")];
  assert.deepEqual(added(sort, "title"), [by("end"), by("state"), by("title")]);
  assert.equal(added(sort, "end"), sort);       // もう選んでいる項目は足さない
  assert.equal(added(sort, "知らない"), sort);
  assert.deepEqual(flipped(sort, "state"), [by("end"), by("state", true)]);
  assert.deepEqual(removed(sort, "end"), [by("state")]);
  // 足せる項目: まだ選んでいないもの。プロジェクトは、複数を混ぜて出しているときだけ
  assert.deepEqual(unused(sort, false).map((f) => f.key), ["start", "moved", "title"]);
  assert.deepEqual(unused(sort, true).map((f) => f.key), ["start", "moved", "title", "project"]);
  // 覚えていた値の確かめ
  assert.deepEqual(valid([{ key: "end", desc: true, extra: 1 }]), [by("end", true)]);
  assert.deepEqual(valid([]), []);
  for (const bad of [null, "end", [{ key: "知らない", desc: false }], [{ key: "end" }], [by("end"), by("end", true)]]) assert.equal(valid(bad), null);
});
