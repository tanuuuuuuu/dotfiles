// node --test axis.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { day } from "./dates.js";
import { span, scale, bar } from "./axis.js";

const item = (over) => ({ id: "x", project: "A", title: "t", pr: false, start: null, end: null, ...over });

test("横軸の期間", () => {
  const iso = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
  const dated = [item({ start: "2026-07-01", end: "2027-09-30" }), item({ end: "2026-06-15" })];
  const got = (key, now = "2026-12-08", list = dated) => { const r = span(list, now, key); return [iso(r.from), iso(r.to)]; };
  // 2026-12-08 は火曜。短い期間は月曜で区切る
  assert.deepEqual(got("1m"), ["2026-11-30", "2027-01-11"]);   // 1 週間前の週の月曜 〜 1 か月先（1/8）を含む週の終わり
  assert.deepEqual(got("3m"), ["2026-11-23", "2027-03-15"]);   // 2 週間前の週の月曜 〜 3 か月先（3/10）を含む週の終わり
  assert.deepEqual(got("6m"), ["2026-11-01", "2027-07-01"]);
  assert.deepEqual(got("1y"), ["2026-11-01", "2028-01-01"]);
  // 全期間: いちばん早い開始日（無ければ期限）から、いちばん遅い期限まで
  assert.deepEqual(got("all"), ["2026-06-01", "2027-10-01"]);
  assert.deepEqual(got("all", "2026-12-20", []), ["2026-12-01", "2027-04-01"]); // 何も無くても 3 か月先までは描く
});

test("横軸の期間: 期限の無い項目が混ざっていても、結果は同じ", () => {
  const dated = [item({ start: "2026-07-01", end: "2027-09-30" }), item({ end: "2026-06-15" })];
  const undated = [item({ start: "2020-01-01" }), item({ id: "none" })];
  for (const key of ["1m", "3m", "6m", "1y", "all"]) {
    assert.deepEqual(span([...dated, ...undated], "2026-12-08", key), span(dated, "2026-12-08", key));
  }
});

test("横軸の見出し: 1 日が広いときは毎日の数字、線は週の頭、休みの日に帯", () => {
  const r = span([], "2026-12-08", "1m");           // 11/30（月）〜 1/10（日）の 42 日
  const s = scale(r, 42 * 40);                      // 1 日 40px
  assert.equal(s.step, 1);
  assert.deepEqual(s.days.slice(0, 4).map((d) => [d.label, d.x]), [["30", 20], ["1", 60], ["2", 100], ["3", 140]]);
  assert.deepEqual(s.days.filter((d) => d.today).map((d) => d.label), ["8"]);
  assert.deepEqual(s.days.filter((d) => d.off).slice(0, 3).map((d) => d.label), ["5", "6", "12"]);
  // 月の名前: 左端の 11 月は 1 日しか無く 12 月の名前と重なるので出さない
  assert.deepEqual(s.months, [{ x: 40, label: "2026/12" }, { x: 32 * 40, label: "2027/01" }]);
  assert.deepEqual(s.lines, [0, 40, 280, 560, 840, 1120, 1280, 1400]);       // 月曜ごとと、月の頭（12/1・1/1）
  assert.deepEqual(s.starts, [40, 1280]);                                    // 見出しまで伸ばすのは月の頭だけ
  assert.deepEqual(s.bands.slice(0, 2), [{ x: 200, width: 80 }, { x: 480, width: 80 }]); // 土日
  assert.deepEqual(s.bands[4], { x: 32 * 40, width: 120 });                  // 元日（金）と土日は 1 本
  assert.equal(s.today, 8 * 40 + 20);                                        // 今日の真ん中
});

test("横軸の見出し: 狭くなるにつれ、数字は毎週の月曜・隔週になり、線は月の頭になる", () => {
  const r = span([], "2026-12-08", "3m");           // 11/23 〜 3/14 の 112 日
  const weekly = scale(r, 112 * 15);
  assert.equal(weekly.step, 7);
  assert.deepEqual(weekly.days.slice(0, 4).map((d) => d.label), ["23", "30", "7", "14"]);
  // 左端の 11 月は 8 日ぶん（120px）あって名前が入るので、左端に出す
  assert.deepEqual(weekly.months.map((m) => [m.label, m.x]), [["2026/11", 0], ["2026/12", 120], ["2027/01", 585], ["2027/02", 1050], ["2027/03", 1470]]);
  assert.deepEqual(weekly.starts, weekly.lines);                             // 毎日の数字でなければ、線は月の頭だけ
  assert.deepEqual(weekly.lines.map(Math.round), [8 * 15, 39 * 15, 70 * 15, 98 * 15]); // 12/1・1/1・2/1・3/1
  assert.ok(weekly.bands.length > 0);
  const year = span([], "2026-12-08", "1y");        // 11/1 〜 12/31 の 426 日
  const sparse = scale(year, 426 * 3);              // 1 日 3px
  assert.equal(sparse.step, 14);
  assert.deepEqual(sparse.days.slice(0, 4).map((d) => d.label), ["2", "16", "30", "14"]); // 隔週の月曜
  assert.equal(sparse.months[0].label, "2026/11"); // 月の頭から始まるので、左端の月も出す
  assert.deepEqual(sparse.bands, []);               // 細かすぎるので帯は出さない
});

test("横棒の位置", () => {
  const range = { from: day("2026-12-01"), to: day("2026-12-31"), today: day("2026-12-08") }; // 30 日を 300px = 1 日 10px
  assert.deepEqual(bar(item({ start: "2026-12-03", end: "2026-12-05" }), range, 300),
    { left: 20, width: 30, noStart: false, cutLeft: false, cutRight: false });
  // 期間の外へはみ出す分は端で切る（切った側が分かる）
  const wide = bar(item({ start: "2026-07-01", end: "2027-06-30" }), range, 300);
  assert.deepEqual([wide.left, wide.width, wide.cutLeft, wide.cutRight], [0, 300, true, true]);
  const tail = bar(item({ start: "2026-11-20", end: "2026-12-05" }), range, 300);   // 前から続いてきて、期間の中で終わる
  assert.deepEqual([tail.left, tail.width, tail.cutLeft, tail.cutRight], [0, 50, true, false]);
  const head = bar(item({ start: "2026-12-21", end: "2027-01-10" }), range, 300);   // 期間の中で始まって、先へ続く
  assert.deepEqual([head.left, head.width, head.cutLeft, head.cutRight], [200, 100, false, true]);
  // ちょうど期間の端で始まる・終わるものは、切っていない
  const exact = bar(item({ start: "2026-12-01", end: "2026-12-30" }), range, 300);
  assert.deepEqual([exact.left, exact.width, exact.cutLeft, exact.cutRight], [0, 300, false, false]);
  // 開始日が無ければ、期限の日だけの短い棒
  const dot = bar(item({ end: "2026-12-10" }), range, 300);
  assert.deepEqual([dot.left, dot.width, dot.noStart], [90, 10, true]);
  // 期間より前に終わったものも、左端に細く残す
  const gone = bar(item({ start: "2026-10-01", end: "2026-10-31" }), range, 300);
  assert.deepEqual([gone.left, gone.width, gone.cutLeft, gone.cutRight], [0, 4, true, false]);
  // 期間より後に始まるものは、右端に細く残す
  const far = bar(item({ start: "2027-02-01", end: "2027-02-28" }), range, 300);
  assert.deepEqual([far.left, far.width, far.cutLeft, far.cutRight], [296, 4, false, true]);
});
