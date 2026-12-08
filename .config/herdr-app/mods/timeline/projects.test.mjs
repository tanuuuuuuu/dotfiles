// node --test projects.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { scope, folderName, label } from "./projects.js";

const P = [
  { name: "A", owner: "org-a", number: 2, start: "開始", end: "完了", doing: ["進行中"], folders: ["客先 A"] },
  { name: "B", owner: "org-b", number: 1, start: "開始", end: "完了", folders: ["客先 B"] },
];

test("出すプロジェクトは、開いたスペースのフォルダで決まる", () => {
  assert.deepEqual(scope(P, "客先 A").map((p) => p.name), ["A"]);
  assert.deepEqual(scope(P, "客先 B").map((p) => p.name), ["B"]);
  assert.deepEqual(scope(P, "Private").map((p) => p.name), ["A", "B"]);
  assert.deepEqual(scope(P, null).map((p) => p.name), ["A", "B"]);
});

test("見出しの呼び名は「フォルダ名 (プロジェクト名)」", () => {
  assert.equal(label(P[0]), "客先 A (A)");
  assert.equal(label({ name: "B" }), "B");
  assert.equal(label({ name: "B", folders: [] }), "B");
});

test("スペースからフォルダの名前を引く", () => {
  const folders = { list: [{ id: "f1", name: "客先 A" }], of: { sp1: "f1", sp2: "消えたフォルダ" } };
  assert.equal(folderName(folders, "sp1"), "客先 A");
  assert.equal(folderName(folders, "sp2"), null);
  assert.equal(folderName(folders, "sp3"), null);
  assert.equal(folderName(undefined, "sp1"), null);
});
