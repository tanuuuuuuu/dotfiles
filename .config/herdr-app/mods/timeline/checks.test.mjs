// node --test checks.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { checks } from "./checks.js";

const item = (over) => ({ id: "x", project: "A", title: "t", pr: false, start: null, end: null, ...over });

test("注意の判定", () => {
  const now = "2026-12-08";
  const base = { doing: false, moved: now, progress: null, entered: false, sub: null, blockers: [], start: "2026-12-01", end: "2026-12-31" };
  const list = [
    item({ ...base, id: "ok" }),
    item({ ...base, id: "undated", start: null, end: null }),
    item({ ...base, id: "late", start: "2026-09-15", end: "2026-10-16" }),
    item({ ...base, id: "stale", doing: true, moved: "2026-10-22" }),
    item({ ...base, id: "quiet-but-todo", moved: "2026-08-01" }),            // 進行中でなければ、動きなしには入れない
    item({ ...base, id: "moved-13", doing: true, moved: "2026-11-25" }),      // 13 日前はまだ入れない
    item({ ...base, id: "lag", start: "2026-10-01", end: "2027-02-12", progress: 0.3 }),
    item({ ...base, id: "on-track", start: "2026-10-01", end: "2027-02-12", progress: 0.45 }),
    item({ ...base, id: "blocked", blockers: [{ ref: "r#5", title: "a" }, { ref: "r#6", title: "b" }] }),
    item({ ...base, id: "done", sub: { total: 4, done: 4 }, progress: 1 }),
    item({ ...base, id: "kids-done-but-ongoing", sub: { total: 11, done: 11 }, progress: 0.42, entered: true }),
    item({ id: "old-cache", end: "2027-01-01" }),                             // 控えに残った古い形
    item({ ...base, id: "bundle", start: null, end: null, sub: { total: 10, done: 8 } }),          // 子イシューを束ねるだけの項目は、期限なしに数えない
    item({ ...base, id: "bundle-started", end: null, sub: { total: 2, done: 0 } }),                 // 開始日が入っていれば、入れ物ではない（期限なしに数える）
  ];
  const got = Object.fromEntries(checks(list, now).map((c) => [c.key, c.hits.map((h) => h.item.id)]));
  assert.deepEqual(got, { undated: ["undated", "bundle-started"], late: ["late"], stale: ["stale"], lag: ["lag"], blocked: ["blocked"], done: ["done"] });
  const why = Object.fromEntries(checks(list, now).flatMap((c) => c.hits.map((h) => [h.item.id, h.why])));
  assert.deepEqual(why, { undated: "", "bundle-started": "", late: "53日超過", stale: "47日動きなし", lag: "経過 50% · 進み 30%", blocked: "← r#5 ほか1件", done: "子 4/4 完了" });
  // しきい値は変えられる
  assert.deepEqual(checks(list, now, { staleDays: 13 }).find((c) => c.key === "stale").hits.map((h) => h.item.id), ["stale", "moved-13"]);
  assert.deepEqual(checks(list, now, { lagPoints: 5 }).find((c) => c.key === "lag").hits.map((h) => h.item.id), ["lag", "on-track"]);
});
