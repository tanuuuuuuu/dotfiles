// node --test model.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { shownOf, typed, drafted, committed, removed, blocks, notes, widened, cellMin, tailed } from "./model.js";
import { CELL_PX, CELL_FLOOR, CELL_UNIT } from "./look.js";

const item = (id, text) => ({ id, role: "assistant", text });
// 発言 it の中の文字 quote へのコメント
const at = (it, quote, text = "c") => {
  const start = it.text.indexOf(quote);
  return { item: it.id, start, end: start + quote.length, quote, text, images: [] };
};
const note = (text = "全体") => ({ item: null, start: null, end: null, quote: "", text, images: [] });

test("会話の目印: セッション・範囲の頭・数・最後の発言とその長さ", () => {
  const data = { session: "s1", first: 3, total: 9, items: [item("a", "x"), item("b", "はい。")] };
  assert.equal(shownOf(data), "s1|3|9|b|3");
  // 最後の返事が伸びたら、目印も変わる（書いている途中の返事も描き直す）
  assert.notEqual(shownOf({ ...data, items: [item("a", "x"), item("b", "はい。続き")] }), shownOf(data));
  assert.equal(shownOf({ session: null, first: 0, total: 0, items: [] }), "null|0|0|undefined|undefined");
});

test("欄の文字: Enter で入った改行だけを取り除き、前後の空白を落とす", () => {
  assert.equal(typed("  abc \n", null), "abc");       // ボタンで追加: 前後の空白を落とすだけ
  assert.equal(typed("abc\n", 4), "abc");             // 末尾で Enter
  assert.equal(typed("ab\ncd", 3), "abcd");           // 途中で Enter: カーソルの直前の改行だけ
  assert.equal(typed("a\nb\ncd", 4), "a\nbcd");       // ほかの改行（Shift+Enter で入れたもの）は残す
  assert.equal(typed("ab\ncd", 2), "ab\ncd");         // カーソルの直前が改行でなければ、そのまま
  assert.equal(typed("\n", 1), "");
});

test("確定するコメント: 付ける先と、中身が無いとき", () => {
  const pending = { item: "a", start: 1, end: 3, quote: "xy" };
  const images = ["1.png"];
  const c = drafted("inline", pending, "直して", images);
  assert.deepEqual(c, { ...pending, text: "直して", images: ["1.png"] });
  assert.notEqual(c.images, images); // 書きかけの画像の並びとは別のもの（あとで書きかけを空にしても消えない）
  // 全体へのコメントは、選んだ箇所があってもどこにも付けない
  assert.deepEqual(drafted("note", pending, "全体", []), note());
  // 画像だけでもよい。文字も画像も無い・箇所を選んでいないときは作らない
  assert.deepEqual(drafted("note", null, "", ["2.png"]), { ...note(""), images: ["2.png"] });
  assert.equal(drafted("inline", pending, "", []), null);
  assert.equal(drafted("inline", null, "直して", []), null);
});

test("コメントの確定・消す", () => {
  const a = note("a"), b = note("b"), c = note("c");
  assert.deepEqual(committed([a, b], c, null), [a, b, c]);  // 新しいものは末尾
  const got = committed([a, b], c, a);                       // 書き直しは同じ場所に
  assert.equal(got[0], c);
  assert.equal(got[1], b);
  assert.deepEqual(removed([a, b, c], b), [a, c]);
});

test("返事を描く並び: コメントの札とコメント欄は、選んだ箇所を含むかたまりのすぐ下", () => {
  const it = item("a", "前の段落。\n\n後の段落。");
  assert.deepEqual(blocks(it, [], null, null).rows, [{ kind: "prose", from: 0, to: it.text.length }]);
  const c = at(it, "前の"), other = at(item("b", "前の"), "前の");
  const split = it.text.indexOf("後");
  const r = blocks(it, [other, c], null, null);
  assert.deepEqual(r.marks, [c]); // ほかの発言へのコメントは入らない
  assert.equal(r.pending, null);
  assert.deepEqual(r.rows, [
    { kind: "prose", from: 0, to: split }, { kind: "card", comment: c, n: 1 }, { kind: "prose", from: split, to: it.text.length },
  ]);
  // 選んでいる箇所にはコメント欄。書き直している最中のコメントは、札も印も出さない（コメント欄で出す）
  const pending = { item: "a", start: split, end: split + 2, quote: "後の" };
  const e = blocks(it, [c], c, pending);
  assert.deepEqual(e.marks, [pending]);
  assert.equal(e.pending, pending);
  assert.deepEqual(e.rows.map((x) => x.kind), ["prose", "box"]);
  // ほかの発言で選んでいる箇所は、この返事には出さない
  assert.equal(blocks(it, [], null, { ...pending, item: "b" }).pending, null);
  // 位置の分からないコメントは、返事の最後
  const lost = { ...c, start: null, end: null };
  assert.deepEqual(blocks(it, [lost], null, null).rows.map((x) => x.kind), ["prose", "card"]);
});

test("返事を描く並び: 表は自前で描き、空白だけの範囲は描かない", () => {
  const it = item("t", "表です。\n\n| a | b |\n|---|---|\n| 1 | 2 |\n");
  const rows = blocks(it, [], null, null).rows;
  assert.deepEqual(rows.map((x) => x.kind), ["prose", "table"]);
  assert.deepEqual(rows[1].table.rows.length, 2);
  // 表のあとに空白しか残らないとき、その範囲は描かない
  assert.equal(blocks(item("u", "| a |\n|---|\n| 1 |\n\n  "), [], null, null).rows.length, 1);
});

test("全体へのコメントの札: 書き直している最中のものを除き、番号は全体の中の位置", () => {
  const a = note("a"), b = note("b");
  const inline = at(item("x", "あ"), "あ");
  assert.deepEqual(notes([inline, a, b], null), [{ comment: a, n: 1 }, { comment: b, n: 2 }]);
  assert.deepEqual(notes([inline, a, b], a), [{ comment: b, n: 2 }]);
});

test("吹き出しの幅の決め打ちと、表のセルの幅の下限", () => {
  assert.equal(widened("はい。"), false);
  assert.equal(widened("はい。\n"), false); // 末尾の改行だけなら 1 行
  assert.equal(widened("1 行目\n2 行目"), true);
  // 左右の余白 + 線の 1px + 比 × CELL_UNIT。比は CELL_FLOOR で頭打ち（長い列は、残りの幅を分け合う）。
  // 寸法は look.js の値で確かめる（寸法を変えても、このテストは直さなくてよい）
  assert.equal(cellMin(4), CELL_PX * 2 + 1 + 4 * CELL_UNIT);
  assert.equal(cellMin(CELL_FLOOR), CELL_PX * 2 + 1 + CELL_FLOOR * CELL_UNIT);
  assert.equal(cellMin(48), cellMin(CELL_FLOOR));
});

test("しっぽは、同じ話し手の発言が続くうちの、いちばん下の 1 つだけに付ける", () => {
  const items = ["user", "assistant", "assistant", "assistant", "user", "user", "assistant"].map((role) => ({ role }));
  assert.deepEqual(items.map((_, n) => tailed(items, n)), [true, false, false, true, false, true, true]);
});
