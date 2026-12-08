// node --test tree.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { tree } from "./tree.js";

const item = (over) => ({ id: "x", project: "A", title: "t", pr: false, start: null, end: null, ...over });

test("親子の木: 字下げの深さ、つなぎの行、期限の近い枝が上", () => {
  const up = (issue) => ({ issue, title: `担当外 ${issue}`, ref: `r#${issue}`, url: null, closed: issue === "top", doing: issue === "mid", who: issue === "mid" ? [{ login: "someone", avatar: null }] : undefined, start: issue === "top" ? "2026-01-01" : null, end: issue === "top" ? "2026-01-31" : null });
  const mine = (id, over) => item({ id, issue: id, title: id, parents: [], ...over });
  const rows = tree([
    mine("root-late", { end: "2027-06-30" }),
    mine("kid-undated", { parents: [{ issue: "root-late" }] }),
    mine("kid-soon", { end: "2026-12-11", parents: [{ issue: "root-late" }] }),
    mine("alone", { end: "2027-01-10" }),
    // 自分の担当でない親 2 段の下にある孫。同じ「つなぎ」を 2 人の子が共有する
    mine("deep", { end: "2027-01-29", parents: [up("mid"), up("top")] }),
    mine("deep-2", { parents: [up("mid"), up("top")] }),
    mine("never", {}),
    item({ id: "draft", title: "下書き", issue: null }),
  ]);
  assert.deepEqual(rows.map((r) => `${"  ".repeat(r.depth)}${r.item.id}`), [
    "root-late",        // いちばん早い期限（12/11 の子）を含む枝が先頭
    "  kid-soon",
    "  kid-undated",
    "alone",
    "outside:top",
    "  outside:mid",
    "    deep",
    "    deep-2",
    "never",            // 期限の無いものは最後（同じなら題名の順）
    "draft",
  ]);
  const top = rows.find((r) => r.item.id === "outside:top").item;
  // 閉じた親は期間を持つ。ただし、その古い期限で枝が上に来ることはない（並びは上のとおり）
  assert.deepEqual([top.outside, top.closed, top.doing, top.title, top.ref, top.start, top.end, top.project], [true, true, false, "担当外 top", "r#top", "2026-01-01", "2026-01-31", "A"]);
  // 開いている担当外の親は、進行中か（その親の Status）も持つ
  const mid = rows.find((r) => r.item.id === "outside:mid").item;
  assert.deepEqual([mid.doing, mid.who], [true, [{ login: "someone", avatar: null }]]);
  assert.equal(top.who, null); // 担当者を読んでいない控えは null（「担当なし」とは区別する）
});

test("親子の木: たたんだ行の下は出さず、隠した項目を数える", () => {
  const mine = (id, over) => item({ id, issue: id, title: id, parents: [], ...over });
  const items = [
    mine("root", { end: "2027-06-30" }),
    mine("kid", { end: "2026-12-11", parents: [{ issue: "root" }] }),
    mine("grandkid", { parents: [{ issue: "kid" }, { issue: "root" }] }),
    mine("alone", { end: "2027-01-10" }),
  ];
  const show = (rows) => rows.map((r) => `${"  ".repeat(r.depth)}${r.item.id}${r.kids ? (r.open ? " ▾" : ` ▸ +${r.hidden.length}`) : ""}`);
  assert.deepEqual(show(tree(items)), ["root ▾", "  kid ▾", "    grandkid", "alone"]);
  assert.deepEqual(show(tree(items, new Set(["kid"]))), ["root ▾", "  kid ▸ +1", "alone"]);
  assert.deepEqual(show(tree(items, new Set(["root"]))), ["root ▸ +2", "alone"]);      // 孫まで数える
  assert.deepEqual(tree(items, new Set(["root"]))[0].hidden.sort(), ["grandkid", "kid"]);
  assert.deepEqual(show(tree(items, new Set(["root", "kid", "もう無いイシュー"]))), ["root ▸ +2", "alone"]);
  assert.deepEqual(tree(items).filter((r) => r.kids).map((r) => r.key), ["root", "kid"]);   // 開閉できる行の名前
  // たたんで隠しているタスク（子を持たない行）。途中の親（kid）は入らない。開いている行は空
  assert.deepEqual(tree(items, new Set(["root"]))[0].inside.map((i) => i.id), ["grandkid"]);
  assert.deepEqual(tree(items, new Set(["kid"])).map((r) => r.inside.map((i) => i.id)), [[], ["grandkid"], []]);
  // 並びの順（期限の早い順）で持つ
  const more = [...items, mine("late-task", { end: "2027-03-01", parents: [{ issue: "root" }] }), mine("soon-task", { end: "2026-12-20", parents: [{ issue: "root" }] })];
  assert.deepEqual(tree(more, new Set(["root"]))[0].inside.map((i) => i.id), ["grandkid", "soon-task", "late-task"]);
});

test("親子の木: 親の位置は、下にあるタスク（子を持たない行）の期限で決まる", () => {
  const mine = (id, over) => item({ id, issue: id, title: id, parents: [], ...over });
  const order = (items) => tree(items).map((r) => `${"  ".repeat(r.depth)}${r.item.id}`);
  const under = (issue) => [{ issue }];
  // 親自身の期限は使わない: 期限が古いまま残った親（12/01）でも、下のタスク（3/01）の位置に並ぶ
  assert.deepEqual(order([
    mine("parent", { end: "2026-12-01" }), mine("task", { end: "2027-03-01", parents: under("parent") }), mine("solo", { end: "2027-01-01" }),
  ]), ["solo", "parent", "  task"]);
  // 下のタスクのうち、いちばん早い期限。途中の親（mid）の期限も使わない
  assert.deepEqual(order([
    mine("top", { end: "2027-06-30" }), mine("mid", { end: "2026-12-05", parents: under("top") }),
    mine("late", { end: "2027-02-01", parents: [{ issue: "mid" }, { issue: "top" }] }), mine("soon", { end: "2027-01-20", parents: [{ issue: "mid" }, { issue: "top" }] }),
    mine("solo", { end: "2027-01-10" }),
  ]), ["solo", "top", "  mid", "    soon", "    late"]);
  // 下のタスクに期限が 1 つも無い親だけは、自身の期限で代える
  assert.deepEqual(order([
    mine("dated", { end: "2026-12-10" }), mine("undated", { parents: under("dated") }), mine("solo", { end: "2027-01-01" }),
  ]), ["dated", "  undated", "solo"]);
  // 子が無くなった親（子が全部閉じた）は、自身がタスクとして並ぶ
  assert.deepEqual(order([mine("parent", { end: "2027-03-31" }), mine("a", { end: "2027-03-25" }), mine("b", { end: "2027-04-10" })]), ["a", "parent", "b"]);
  // つなぎの行は、自身の期限では代えない: 閉じた親の古い期限があっても、下のタスクが期限なしなら最後
  const up = { issue: "old", title: "閉じた親", ref: "r#1", url: null, closed: true, start: "2020-01-01", end: "2020-01-31" };
  assert.deepEqual(order([mine("kid", { parents: [up] }), mine("solo", { end: "2027-01-01" })]), ["solo", "outside:old", "  kid"]);
});
