// node --test github.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { shape, page, args, saveArgs, failure } from "./github.js";

const P = [
  { name: "A", owner: "org-a", number: 2, start: "開始", end: "完了", doing: ["進行中"], folders: ["客先 A"] },
  { name: "B", owner: "org-b", number: 1, start: "開始", end: "完了", folders: ["客先 B"] },
];

test("答えを 1 件の形に直す", () => {
  const node = { id: "i1", status: { name: "進行中" }, start: { date: "2026-12-01" }, end: null,
    content: { __typename: "Issue", number: 12, title: "題", url: "https://example.com/12", repository: { name: "repo" } } };
  assert.deepEqual(shape(P[0], node), { id: "i1", project: "A", title: "題", url: "https://example.com/12", ref: "repo#12",
    pr: false, status: "進行中", doing: true, start: "2026-12-01", end: null, issue: null, parents: [], who: [],
    progress: null, entered: false, sub: null, moved: null, blockers: [] });
  const draft = shape(P[1], { id: "i2", status: null, start: null, end: null, content: { __typename: "DraftIssue", title: "下書きの題" } });
  assert.equal(draft.ref, "下書き");
  assert.equal(draft.doing, false);
});

test("答えのページ: 続きの位置と、見つからないとき", () => {
  const json = (more) => ({ data: { viewer: { login: "me" }, repositoryOwner: { projectV2: { id: "PJ", startField: { id: "FS" }, endField: {}, items: { pageInfo: { hasNextPage: more, endCursor: "c" }, nodes: [1] } } } } });
  assert.deepEqual(page(json(true)), { nodes: [1], next: "c", project: "PJ", me: "me", fields: { start: "FS", end: null } });
  assert.deepEqual(page(json(false)), { nodes: [1], next: null, project: "PJ", me: "me", fields: { start: "FS", end: null } });
  assert.throws(() => page({ data: { repositoryOwner: { projectV2: null } }, errors: [{ message: "権限がありません" }] }), /権限がありません/);
});

test("gh の引数: 番号は数として、続きはあるときだけ", () => {
  const a = args(P[0]);
  assert.ok(a.includes("n=2") && a[a.indexOf("n=2") - 1] === "-F");
  assert.ok(a.includes("q=assignee:@me is:open"));
  assert.ok(!a.some((x) => x.startsWith("after=")));
  assert.ok(args(P[0], "cur").includes("after=cur"));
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

test("担当者の並び: 自分がいれば、いちばん先", () => {
  const who = (...logins) => ({ nodes: logins.map((login) => ({ login, avatarUrl: `https://example.com/${login}.png` })) });
  const node = (content) => ({ id: "x", status: null, start: null, end: null, content: { __typename: "Issue", id: "I9", number: 9, title: "題", repository: { name: "r" }, ...content } });
  const names = (list) => list.map((p) => p.login);
  // 自分を先頭へ。ほかの人の順は変えない。親の担当者も同じ
  const got = shape(P[0], node({ assignees: who("b", "me", "a"), parent: { id: "I1", number: 1, title: "親", state: "OPEN", repository: { name: "r" }, assignees: who("c", "me") } }), "PJ", "me");
  assert.deepEqual(names(got.who), ["me", "b", "a"]);
  assert.deepEqual(names(got.parents[0].who), ["me", "c"]);
  assert.equal(got.who[0].avatar, "https://example.com/me.png");
  // 自分がいなければ、そのまま
  assert.deepEqual(names(shape(P[0], node({ assignees: who("b", "a") }), "PJ", "me").who), ["b", "a"]);
});

test("親をたどった並びを、近い順に持つ", () => {
  // 親 2 は閉じていて、2 つのプロジェクトに入っている。日付と Status は、いま読んでいるプロジェクト（PJ）のものを拾う。
  // 親 1 は開いていて進行中（ほかのプロジェクトでの Status は見ない）
  const on = (project, start, end, status = null) => ({ project: { id: project }, status: status && { name: status }, start: start && { date: start }, end: end && { date: end } });
  const up = (n, parent) => ({ id: `I${n}`, number: n, title: `親${n}`, url: `u${n}`, state: n === 2 ? "CLOSED" : "OPEN", repository: { name: "r" }, parent,
    assignees: { nodes: n === 1 ? [{ login: "someone", avatarUrl: "https://example.com/a.png" }] : [] },
    projectItems: { nodes: n === 2 ? [on("ほかのプロジェクト", "2026-01-01", "2026-01-31", "進行中"), on("PJ", "2026-10-22", "2026-10-31", "完了")] : [on("PJ", null, "2027-03-31", "進行中")] } });
  const got = shape(P[0], { id: "x", status: null, start: null, end: null,
    content: { __typename: "Issue", id: "I9", number: 9, title: "子", repository: { name: "r" }, parent: up(2, up(1, null)) } }, "PJ");
  assert.equal(got.issue, "I9");
  assert.deepEqual(got.parents, [
    { issue: "I2", title: "親2", ref: "r#2", url: "u2", closed: true, doing: false, who: [], start: "2026-10-22", end: "2026-10-31" },
    { issue: "I1", title: "親1", ref: "r#1", url: "u1", closed: false, doing: true, who: [{ login: "someone", avatar: "https://example.com/a.png" }], start: null, end: "2027-03-31" }]);
});

test("保存の引数: 変える日付だけを書き換え、null は空にする", () => {
  const target = { project: "PJ", start: "FS", end: "FE" };
  const one = saveArgs(target, "IT", { end: "2026-12-24" });
  const query = one[one.indexOf("-f") + 1];
  assert.match(query, /^query=mutation\(\$project:ID!,\$item:ID!,\$endField:ID!,\$end:Date!\)/);
  assert.match(query, /end: updateProjectV2ItemFieldValue\(input:\{projectId:\$project,itemId:\$item,fieldId:\$endField,value:\{date:\$end\}\}\)/);
  assert.ok(!query.includes("startField"));
  for (const v of ["project=PJ", "item=IT", "endField=FE", "end=2026-12-24"]) assert.ok(one.includes(v), v);
  const both = saveArgs(target, "IT", { start: null, end: "2026-12-24" });
  assert.match(both[both.indexOf("-f") + 1], /start: clearProjectV2ItemFieldValue\(input:\{projectId:\$project,itemId:\$item,fieldId:\$startField\}\)/);
  assert.ok(both.includes("startField=FS") && !both.some((x) => x.startsWith("start=")));
});

test("gh が失敗したときの理由: エラー出力の最後の行。空なら終了コード", () => {
  assert.equal(failure({ code: 1, stderr: "warning: 何か\nGraphQL: 権限がありません\n" }), "GraphQL: 権限がありません");
  assert.equal(failure({ code: 4, stderr: "" }), "gh が失敗しました（4）");
  assert.equal(failure({ code: 2, stderr: "  \n " }), "gh が失敗しました（2）");
});
