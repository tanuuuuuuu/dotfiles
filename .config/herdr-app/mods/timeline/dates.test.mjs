// node --test dates.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { day, today, period } from "./dates.js";

const item = (over) => ({ id: "x", project: "A", title: "t", pr: false, start: null, end: null, ...over });

test("日付", () => {
  assert.equal(day("2026-12-09") - day("2026-12-08"), 1);
  assert.equal(today(new Date(2026, 11, 8, 23, 59)), "2026-12-08");
});

test("期間の文字は yy/mm/dd", () => {
  assert.deepEqual(period(item({ start: "2026-07-01", end: "2027-06-30" })), { start: "26/07/01", end: "27/06/30" });
  assert.deepEqual(period(item({ end: "2027-03-31" })), { start: null, end: "27/03/31" });
  assert.deepEqual(period(item({})), { start: null, end: null });
});
