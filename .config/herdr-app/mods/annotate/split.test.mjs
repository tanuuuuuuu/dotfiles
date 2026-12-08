// 実行: node --test .config/herdr-app/mods/annotate/split.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { cuts, slot, pieces, tables, sections, weights } from "./split.js";

const TEXT = [
  "最初の段落。",           // 0
  "",
  "- 項目 A",
  "- 項目 B",
  "  続きの行",
  "",
  "```",
  "code",
  "",
  "more",
  "```",
  "",
  "| 表 | 見出し |",
  "| --- | --- |",
  "| 1 | 2 |",
  "",
  "最後の段落。",
].join("\n");

const starts = (text) => cuts(text).map((at) => text.slice(at).split("\n")[0]);

test("段落・リストの項目・コード・表の頭で切れる", () => {
  assert.deepEqual(starts(TEXT), ["- 項目 A", "- 項目 B", "```", "| 表 | 見出し |", "最後の段落。"]);
});

test("コードの囲みの中の空行では切らない", () => {
  assert.ok(!starts(TEXT).includes("more"));
});

test("字下げされた続きの行では切らない", () => {
  assert.ok(!starts(TEXT).includes("  続きの行"));
});

test("差し込む位置は、選択を含むかたまりの終わり", () => {
  const end = TEXT.indexOf("最初") + 2;            // 最初の段落の中
  assert.equal(TEXT.slice(slot(TEXT, end)).split("\n")[0], "- 項目 A");
  const inB = TEXT.indexOf("続きの行") + 2;         // 項目 B の続きの行の中
  assert.equal(TEXT.slice(slot(TEXT, inB)).split("\n")[0], "```");
});

test("最後のかたまりの中の選択と、位置が分からない選択は、文章の最後に差し込む", () => {
  assert.equal(slot(TEXT, TEXT.length - 2), TEXT.length);
  assert.equal(slot(TEXT, null), TEXT.length);
});

test("文章を差し込む位置で分ける。つなげると元の文章に戻る", () => {
  const marks = [TEXT.indexOf("最初") + 2, TEXT.indexOf("項目 A") + 3, null].map((end) => ({ end }));
  const got = pieces(TEXT, marks);
  assert.equal(got.map((p) => TEXT.slice(p.from, p.to)).join(""), TEXT);
  assert.deepEqual(got.map((p) => TEXT.slice(p.from, p.to).split("\n")[0]), ["最初の段落。", "- 項目 A", "- 項目 B"]);
});

test("差し込むものが無ければ、文章は 1 つのまま", () => {
  assert.deepEqual(pieces(TEXT, []), [{ from: 0, to: TEXT.length, after: [] }]);
});

test("差し込むものは、各範囲の終わりに、渡した順で返る", () => {
  const a = { end: TEXT.indexOf("最初") + 2 };         // 最初の段落の中
  const b = { end: TEXT.indexOf("最初") + 4 };         // 同じかたまりの中（a の次）
  const c = { end: TEXT.indexOf("項目 A") + 3 };
  const last = { end: null };                          // 位置が分からない: 最後の範囲
  const got = pieces(TEXT, [b, a, c, last]);
  assert.deepEqual(got.map((p) => p.after), [[b, a], [c], [last]]);
});

const DOC = [
  "前の文章。",
  "",
  "| # | 対象 | 結果 |",
  "|---|---|---|",
  "| 1 | 返信文の **左端** | `a|b` を含む |",
  "| 2 |  | 空のセルの次 |",
  "",
  "後の文章。",
  "",
  "```",
  "| これは | コードの中 |",
  "|---|---|",
  "```",
].join("\n");

const cellTexts = (table) => table.rows.map((row) => row.map((c) => DOC.slice(c.from, c.to)));

test("表を見つけ、セルの中身の位置を返す（区切りの行は含めない）", () => {
  const found = tables(DOC);
  assert.equal(found.length, 1);
  assert.deepEqual(cellTexts(found[0]), [
    ["#", "対象", "結果"],
    ["1", "返信文の **左端**", "`a|b` を含む"],
    ["2", "", "空のセルの次"],
  ]);
});

test("表の範囲は、見出しの行から最後の行まで", () => {
  const [table] = tables(DOC);
  assert.ok(DOC.slice(table.from, table.to).startsWith("| # |"));
  assert.ok(DOC.slice(table.from, table.to).trimEnd().endsWith("空のセルの次 |"));
});

test("コードの囲みの中の | は表にしない", () => {
  assert.equal(tables("```\n| a | b |\n|---|---|\n| 1 | 2 |\n```").length, 0);
});

test("区切りの行が無ければ表にしない", () => {
  assert.equal(tables("| a | b |\n| 1 | 2 |").length, 0);
});

test("文章を、表とそれ以外に分ける。つなげると元に戻る", () => {
  const found = tables(DOC);
  const got = sections(0, DOC.length, found);
  assert.equal(got.map((s) => DOC.slice(s.from, s.to)).join(""), DOC);
  assert.deepEqual(got.map((s) => Boolean(s.table)), [false, true, false]);
});

test("表の列の幅の比は、中身の長さ（全角は 2）に下限を設けたもの", () => {
  assert.deepEqual(weights(DOC, tables(DOC)[0].rows), [4, 17, 12]);
});

test("表の列の幅の比は、リンクの URL を数えない（画面に出る文字だけ）", () => {
  const doc = "| 案 | 幅 |\n|---|---|\n| [A 現状](https://example.com/a/very/long/path#artboard-Main) | 880 |\n";
  assert.deepEqual(weights(doc, tables(doc)[0].rows), [6, 4]);
});
