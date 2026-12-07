// node --test entries.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { keycap, bindings, sheetRows, narrow, columns } from "./entries.js";
import { SHEET } from "./sheet.js";

const b = (section, keys, action) => ({ section, keys, action });

test("キーは Mac の記号で、修飾キーは ⌃⌥⇧⌘ の順", () => {
  assert.equal(keycap("cmd-alt-]"), "⌥⌘]");
  assert.equal(keycap("cmd-alt-shift-left"), "⌥⇧⌘←");
  assert.equal(keycap("ctrl-shift-tab"), "⌃⇧Tab");
  assert.equal(keycap("cmd--"), "⌘-");
  assert.equal(keycap("cmd-1–9"), "⌘1–9");
  assert.equal(keycap("shift-f2"), "⇧F2");
  assert.equal(keycap("alt-click"), "⌥クリック");
  assert.equal(keycap("j"), "J");
});

test("同じ動作のキーは 1 つにまとまり、1〜9 の並びは 1 行になる", () => {
  const map = bindings([
    b("global", "ctrl-tab", "tab.next"), b("global", "cmd-shift-]", "tab.next"),
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => b("global", `cmd-${n}`, `tab.select:${n}`)),
  ], "mine");
  assert.deepEqual(map.get("tab.next").keys, ["ctrl-tab", "cmd-shift-]"]);
  assert.deepEqual(map.get("tab.select:#").keys, ["cmd-1–9"]);
  assert.equal(map.has("tab.select:1"), false);
});

test("いまのレイアウト用の割り当てが勝ち、ほかのレイアウト用は出ない", () => {
  const map = bindings([
    b("global", "cmd-alt-]", "space.next"), b("layout:mine", "cmd-alt-]", "space-folders.next"),
    b("layout:other", "cmd-x", "tab.new"),
  ], "mine");
  assert.equal(map.has("space.next"), false);
  assert.deepEqual(map.get("space-folders.next").keys, ["cmd-alt-]"]);
  assert.equal(map.has("tab.new"), false);
});

test("入力欄の中の割り当ては、同じ mod の割り当てと重ねて数えない", () => {
  const map = bindings([b("mod:file-editor", "cmd-f", "file-editor.find"), b("mod:file-editor > Input", "cmd-f", "file-editor.find")], "mine");
  assert.deepEqual(map.get("file-editor.find").keys, ["cmd-f"]);
});

test("割り当ての無い行は出さず、表に無い動作は最後に「説明なし」で出す", () => {
  const sheet = [["移動", [{ label: "次のタブへ", actions: ["tab.next"] }, { label: "前のタブへ", actions: ["tab.prev"] }]],
    ["ブラウザの中", [{ label: "再読み込み", keys: ["cmd-r"] }]]];
  const cats = sheetRows([b("global", "ctrl-tab", "tab.next"), b("global", "cmd-y", "tab.settle"), b("mod:foo", "x", "foo.bar")], sheet, "mine");
  assert.deepEqual(cats.map((c) => c.cat), ["移動", "ブラウザの中", "説明なし", "foo の中（説明なし）"]);
  assert.deepEqual(cats[0].rows, [{ label: "次のタブへ", keys: ["ctrl-tab"] }]);
  assert.deepEqual(cats[2].rows, [{ label: "tab.settle", keys: ["cmd-y"] }]);
});

test("覚えたい行の印は、そのまま行に付く", () => {
  const sheet = [["移動", [{ label: "次のタブへ", actions: ["tab.next"], star: true }, { label: "前のタブへ", actions: ["tab.prev"] }]]];
  const [{ rows }] = sheetRows([b("global", "ctrl-tab", "tab.next"), b("global", "ctrl-shift-tab", "tab.prev")], sheet, "mine");
  assert.deepEqual(rows, [{ label: "次のタブへ", keys: ["ctrl-tab"], star: true }, { label: "前のタブへ", keys: ["ctrl-shift-tab"] }]);
});

test("絞り込みは説明・カテゴリ・キー（書き方 2 通り）のどれでも当たる", () => {
  const cats = [{ cat: "移動", rows: [{ label: "次のタブへ", keys: ["cmd-shift-]"] }] }, { cat: "アプリ", rows: [{ label: "終了", keys: ["cmd-q"] }] }];
  assert.deepEqual(narrow(cats, "タブ").map((c) => c.cat), ["移動"]);
  assert.deepEqual(narrow(cats, "アプリ").map((c) => c.cat), ["アプリ"]);
  assert.deepEqual(narrow(cats, "⌘q").map((c) => c.cat), ["アプリ"]);
  assert.deepEqual(narrow(cats, "cmd-shift").map((c) => c.cat), ["移動"]);
  assert.equal(narrow(cats, "").length, 2);
});

test("カテゴリは表の順に、短い列から積む", () => {
  const cats = ["a", "b", "c", "d"].map((cat, i) => ({ cat, rows: Array(i === 0 ? 5 : 1).fill({}) }));
  const cols = columns(cats, 2, (c) => c.rows.length);
  assert.deepEqual(cols.map((col) => col.map((c) => c.cat)), [["a"], ["b", "c", "d"]]);
});

test("いまの keys.json の割り当ては、すべて表に説明がある", () => {
  const file = JSON.parse(readFileSync(new URL("../../keys.json", import.meta.url), "utf8"));
  const bound = Object.entries(file).flatMap(([section, binds]) => Object.entries(binds).map(([keys, action]) => b(section, keys, action)));
  const cats = sheetRows(bound, SHEET, "mine");
  assert.deepEqual(cats.filter((c) => c.cat.includes("説明なし")), []);
});
