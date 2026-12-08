// node --test holidays.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { day } from "./dates.js";
import { holidays, offDays } from "./holidays.js";

test("日本の祝日（公開されている一覧と 2025〜2027 年で一致することを確かめた値）", () => {
  assert.deepEqual([...holidays(2026)].sort(), ["2026-01-01", "2026-01-12", "2026-02-11", "2026-02-23", "2026-03-20", "2026-04-29",
    "2026-05-03", "2026-05-04", "2026-05-05", "2026-05-06",   // 5/3 が日曜なので、5/6 が振替休日
    "2026-07-20", "2026-08-11", "2026-09-21", "2026-09-22",   // 敬老の日と秋分の日に挟まれた 9/22 は国民の休日
    "2026-09-23", "2026-10-12", "2026-11-03", "2026-11-23"]);
  assert.ok(holidays(2027).has("2027-03-22"));                // 春分の日（3/21）が日曜なので、翌日が振替休日
  assert.equal(holidays(2027).size, 17);
});

test("休みの日は、続いた日をまとめた帯にする", () => {
  const iso = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
  const bands = offDays({ from: day("2026-12-28"), to: day("2027-01-13") }).map((b) => `${iso(b.from)}〜${iso(b.to - 1)}`);
  assert.deepEqual(bands, ["2027-01-01〜2027-01-03", "2027-01-09〜2027-01-11"]); // 元日（金）＋土日、土日＋成人の日（月）
  // 設定に書いた休み: "12-29" は毎年、"2027-01-05" はその日だけ。前後の休みとつながれば 1 本になる
  const more = offDays({ from: day("2026-12-28"), to: day("2027-01-13") }, ["12-29", "12-30", "12-31", "2027-01-05"]).map((b) => `${iso(b.from)}〜${iso(b.to - 1)}`);
  assert.deepEqual(more, ["2026-12-29〜2027-01-03", "2027-01-05〜2027-01-05", "2027-01-09〜2027-01-11"]);
  assert.equal(offDays({ from: day("2027-12-27"), to: day("2027-12-31") }, ["12-29"]).length, 1);          // 翌年の 12/29 にも効く
  assert.deepEqual(offDays({ from: day("2028-01-04"), to: day("2028-01-08") }, ["2027-01-05"]), []);        // 年つきの日付は、その年だけ
});
