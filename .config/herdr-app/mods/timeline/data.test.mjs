// node --test data.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { day, today, shape, page, scope, folderName, split, span, scale, bar, period, args, checks, tree, label, holidays, offDays } from "./data.js";

const P = [
  { name: "A", owner: "org-a", number: 2, start: "開始", end: "完了", doing: ["進行中"], folders: ["客先 A"] },
  { name: "B", owner: "org-b", number: 1, start: "開始", end: "完了", folders: ["客先 B"] },
];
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

test("答えを 1 件の形に直す", () => {
  const node = { id: "i1", status: { name: "進行中" }, start: { date: "2026-12-01" }, end: null,
    content: { __typename: "Issue", number: 12, title: "題", url: "https://example.com/12", repository: { name: "repo" } } };
  assert.deepEqual(shape(P[0], node), { id: "i1", project: "A", title: "題", url: "https://example.com/12", ref: "repo#12",
    pr: false, status: "進行中", doing: true, start: "2026-12-01", end: null, issue: null, parents: [],
    progress: null, entered: false, sub: null, moved: null, blockers: [] });
  const draft = shape(P[1], { id: "i2", status: null, start: null, end: null, content: { __typename: "DraftIssue", title: "下書きの題" } });
  assert.equal(draft.ref, "下書き");
  assert.equal(draft.doing, false);
});

test("答えのページ: 続きの位置と、見つからないとき", () => {
  const json = (more) => ({ data: { repositoryOwner: { projectV2: { id: "PJ", items: { pageInfo: { hasNextPage: more, endCursor: "c" }, nodes: [1] } } } } });
  assert.deepEqual(page(json(true)), { nodes: [1], next: "c", project: "PJ" });
  assert.deepEqual(page(json(false)), { nodes: [1], next: null, project: "PJ" });
  assert.throws(() => page({ data: { repositoryOwner: { projectV2: null } }, errors: [{ message: "権限がありません" }] }), /権限がありません/);
});

test("gh の引数: 番号は数として、続きはあるときだけ", () => {
  const a = args(P[0]);
  assert.ok(a.includes("n=2") && a[a.indexOf("n=2") - 1] === "-F");
  assert.ok(a.includes("q=assignee:@me is:open"));
  assert.ok(!a.some((x) => x.startsWith("after=")));
  assert.ok(args(P[0], "cur").includes("after=cur"));
});

test("期限なしを分け、期限ありは早い順", () => {
  const { dated, undated } = split([
    item({ id: "pr", pr: true }), item({ id: "late", end: "2027-03-31" }),
    item({ id: "none" }), item({ id: "soon", end: "2026-12-11", start: "2026-12-01" }),
    item({ id: "soon-earlier", end: "2026-12-11", start: "2026-11-01" }),
  ]);
  assert.deepEqual(dated.map((i) => i.id), ["soon-earlier", "soon", "late"]);
  assert.deepEqual(undated.map((i) => i.id), ["none", "pr"]);
});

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
    { left: 20, width: 30, noStart: false, cutLeft: false, cutRight: false, late: true });
  // 期間の外へはみ出す分は端で切る
  const wide = bar(item({ start: "2026-07-01", end: "2027-06-30" }), range, 300);
  assert.deepEqual([wide.left, wide.width, wide.cutLeft, wide.cutRight, wide.late], [0, 300, true, true, false]);
  // 開始日が無ければ、期限の日だけの短い棒
  const dot = bar(item({ end: "2026-12-10" }), range, 300);
  assert.deepEqual([dot.left, dot.width, dot.noStart], [90, 10, true]);
  // 期間より前に終わったものも、左端に細く残す
  const gone = bar(item({ start: "2026-10-01", end: "2026-10-31" }), range, 300);
  assert.deepEqual([gone.left, gone.width, gone.late], [0, 4, true]);
  // 期間より後に始まるものは、右端に細く残す
  const far = bar(item({ start: "2027-02-01", end: "2027-02-28" }), range, 300);
  assert.deepEqual([far.left, far.width, far.cutRight], [296, 4, true]);
});

test("進み具合・最後に動いた日・ブロック元", () => {
  const node = (over) => ({ id: "i", updatedAt: "2026-11-01T00:00:00Z", status: null, start: null, end: null, progress: null,
    content: { __typename: "Issue", number: 1, title: "t", updatedAt: "2026-10-01T00:00:00Z", repository: { name: "r" }, ...over.content }, ...over.node });
  // 本人が入れた進捗率を、子イシューの割合より優先する
  const both = shape(P[0], node({ node: { progress: { number: 42 } }, content: { subIssuesSummary: { total: 11, completed: 11 } } }));
  assert.deepEqual([both.progress, both.entered, both.sub], [0.42, true, { total: 11, done: 11 }]);
  const kids = shape(P[0], node({ content: { subIssuesSummary: { total: 4, completed: 1 } } }));
  assert.deepEqual([kids.progress, kids.entered], [0.25, false]);
  assert.equal(shape(P[0], node({ content: { subIssuesSummary: { total: 0, completed: 0 } } })).sub, null);
  // 動いた日は、本体・項目・子のうち新しいもの
  assert.equal(shape(P[0], node({ content: {} })).moved, "2026-11-01");
  assert.equal(shape(P[0], node({ content: { subIssues: { nodes: [{ updatedAt: "2026-12-07T03:00:00Z" }, { updatedAt: "2026-09-01T00:00:00Z" }] } } })).moved, "2026-12-07");
  // 閉じたブロック元は数えない
  const b = shape(P[0], node({ content: { blockedBy: { nodes: [
    { number: 5, title: "先にやる", state: "OPEN", repository: { name: "r" } }, { number: 6, title: "済", state: "CLOSED", repository: { name: "r" } }] } } }));
  assert.deepEqual(b.blockers, [{ ref: "r#5", title: "先にやる" }]);
});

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
  ];
  const got = Object.fromEntries(checks(list, now).map((c) => [c.key, c.hits.map((h) => h.item.id)]));
  assert.deepEqual(got, { undated: ["undated"], late: ["late"], stale: ["stale"], lag: ["lag"], blocked: ["blocked"], done: ["done"] });
  const why = Object.fromEntries(checks(list, now).flatMap((c) => c.hits.map((h) => [h.item.id, h.why])));
  assert.deepEqual(why, { undated: "", late: "53日超過", stale: "47日動きなし", lag: "経過 50% · 進み 30%", blocked: "← r#5 ほか1件", done: "子 4/4 完了" });
  // しきい値は変えられる
  assert.deepEqual(checks(list, now, { staleDays: 13 }).find((c) => c.key === "stale").hits.map((h) => h.item.id), ["stale", "moved-13"]);
  assert.deepEqual(checks(list, now, { lagPoints: 5 }).find((c) => c.key === "lag").hits.map((h) => h.item.id), ["lag", "on-track"]);
});

test("親をたどった並びを、近い順に持つ", () => {
  // 親 2 は閉じていて、2 つのプロジェクトに入っている。日付は、いま読んでいるプロジェクト（PJ）のものを拾う
  const on = (project, start, end) => ({ project: { id: project }, start: { date: start }, end: { date: end } });
  const up = (n, parent) => ({ id: `I${n}`, number: n, title: `親${n}`, url: `u${n}`, state: n === 2 ? "CLOSED" : "OPEN", repository: { name: "r" }, parent,
    projectItems: { nodes: n === 2 ? [on("ほかのプロジェクト", "2026-01-01", "2026-01-31"), on("PJ", "2026-10-22", "2026-10-31")] : [] } });
  const got = shape(P[0], { id: "x", status: null, start: null, end: null,
    content: { __typename: "Issue", id: "I9", number: 9, title: "子", repository: { name: "r" }, parent: up(2, up(1, null)) } }, "PJ");
  assert.equal(got.issue, "I9");
  assert.deepEqual(got.parents, [
    { issue: "I2", title: "親2", ref: "r#2", url: "u2", closed: true, start: "2026-10-22", end: "2026-10-31" },
    { issue: "I1", title: "親1", ref: "r#1", url: "u1", closed: false, start: null, end: null }]);
});

test("親子の木: 字下げの深さ、つなぎの行、期限の近い枝が上", () => {
  const up = (issue) => ({ issue, title: `担当外 ${issue}`, ref: `r#${issue}`, url: null, closed: issue === "top", start: issue === "top" ? "2026-01-01" : null, end: issue === "top" ? "2026-01-31" : null });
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
  assert.deepEqual([top.outside, top.closed, top.title, top.ref, top.start, top.end, top.project], [true, true, "担当外 top", "r#top", "2026-01-01", "2026-01-31", "A"]);
});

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
});
