// node --test reviews.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { args, parse, shape, board, SEARCH, MAX } from "./reviews.js";

const ME = { login: "me", avatar: "https://example.com/me.png" };
const user = (login) => ({ __typename: "User", login, avatarUrl: `https://example.com/${login}.png` });
const asked = (...who) => ({ nodes: who.map((requestedReviewer) => ({ requestedReviewer })) });
const reviewed = (...list) => ({ nodes: list.map(([login, state, submittedAt]) => ({ state, submittedAt, author: user(login) })) });
const requestedAt = (who, createdAt) => ({ __typename: "ReviewRequestedEvent", createdAt, requestedReviewer: who });
// 時刻は昼にしておく（日付に直すとき、その人の時計を使うので、日付の変わり目を避ける）
const pr = (more = {}) => ({ id: "PR1", number: 7, title: "題", url: "https://example.com/7", isDraft: false, createdAt: "2026-12-01T03:00:00Z",
  additions: 10, deletions: 2, reviewDecision: null, repository: { name: "repo" }, author: user("me"), ...more });

test("gh に渡す引数: 3 つの検索を 1 回で読む", () => {
  const a = args();
  assert.deepEqual(a.slice(0, 2), ["api", "graphql"]);
  assert.ok(a.includes(`in=${SEARCH.incoming}`));
  assert.ok(a.includes(`out=${SEARCH.outgoing}`));
  assert.ok(a.includes(`reviewed=${SEARCH.reviewed}`));
});

test("自分に来ている依頼: レビューする。名指しか、チーム宛てか", () => {
  const named = shape(pr({ author: user("kana"), reviewRequests: asked(user("me"), user("other")) }), ME, false);
  assert.equal(named.kind, "review");
  assert.equal(named.mine, false);
  assert.equal(named.team, null);
  assert.deepEqual(named.author, { login: "kana", avatar: "https://example.com/kana.png" });
  assert.deepEqual(named.reviewers, [{ login: "me", avatar: ME.avatar, verdict: "pending" }]); // 出すのは自分だけ
  assert.equal(named.ref, "repo#7");
  const team = shape(pr({ author: user("kana"), reviewRequests: asked({ __typename: "Team", slug: "data-eng" }) }), ME, false);
  assert.equal(team.team, "data-eng");
});

test("自分に来ている依頼: コメントで返事をして、作成者が動いていなければ、返事待ち", () => {
  const said = (login, createdAt) => ({ __typename: "IssueComment", createdAt, author: { login } });
  const commit = (committedDate) => ({ __typename: "PullRequestCommit", commit: { committedDate } });
  const ask = requestedAt(user("me"), "2026-12-03T03:00:00Z");
  const got = (...after) => {
    const item = shape(pr({ author: user("kana"), reviewRequests: asked(user("me")), timelineItems: { nodes: [commit("2026-12-02T03:00:00Z"), ask, ...after] } }), ME, false);
    return [item.kind, item.since];
  };
  assert.deepEqual(got(), ["review", "2026-12-03"]);
  assert.deepEqual(got(said("me", "2026-12-05T03:00:00Z")), ["wait", "2026-12-05"]); // 待ちは、返事をした日から
  assert.deepEqual(got({ __typename: "PullRequestReview", submittedAt: "2026-12-05T03:00:00Z", author: { login: "me" } }), ["wait", "2026-12-05"]);
  // 作成者が動いたら（コメント・レビューへの返信・コミット・強制プッシュ・依頼のし直し）、また自分の番。待ちは、相手が最初に動いた日から
  assert.deepEqual(got(said("me", "2026-12-05T03:00:00Z"), said("kana", "2026-12-06T03:00:00Z"), commit("2026-12-08T03:00:00Z")), ["review", "2026-12-06"]);
  assert.deepEqual(got(said("me", "2026-12-05T03:00:00Z"), { __typename: "PullRequestReview", submittedAt: "2026-12-06T03:00:00Z", author: { login: "kana" } })[0], "review");
  assert.deepEqual(got(said("me", "2026-12-05T03:00:00Z"), commit("2026-12-06T03:00:00Z"))[0], "review");
  assert.deepEqual(got(said("me", "2026-12-05T03:00:00Z"), { __typename: "HeadRefForcePushedEvent", createdAt: "2026-12-06T03:00:00Z" })[0], "review");
  assert.deepEqual(got(said("me", "2026-12-05T03:00:00Z"), requestedAt(user("me"), "2026-12-06T03:00:00Z")), ["review", "2026-12-06"]);
  // ほかの人のコメントでは、戻らない。作成者のコメントが自分の返事より前でも、戻らない
  assert.deepEqual(got(said("kana", "2026-12-04T03:00:00Z"), said("me", "2026-12-05T03:00:00Z"), said("other", "2026-12-06T03:00:00Z"))[0], "wait");
});

test("自分が出した PR: 次にやること", () => {
  const kind = (more) => shape(pr(more), ME, true).kind;
  assert.equal(kind({ isDraft: true, reviewRequests: asked(user("a")) }), "finish");
  assert.equal(kind({}), "ask"); // レビュアーがいない
  assert.equal(kind({ reviewRequests: asked(user("a")) }), "wait");
  assert.equal(kind({ latestReviews: reviewed(["a", "APPROVED", "2026-12-05T03:00:00Z"]) }), "merge");
  assert.equal(kind({ latestReviews: reviewed(["a", "CHANGES_REQUESTED", "2026-12-05T03:00:00Z"]) }), "fix");
  // 1 人でも修正依頼があれば、ほかに返事待ちがいても、次に動くのは自分
  assert.equal(kind({ reviewRequests: asked(user("b")), latestReviews: reviewed(["a", "CHANGES_REQUESTED", "2026-12-05T03:00:00Z"]) }), "fix");
  // 承認があっても、まだ返事の無い人がいれば待つ
  assert.equal(kind({ reviewRequests: asked(user("b")), latestReviews: reviewed(["a", "APPROVED", "2026-12-05T03:00:00Z"]) }), "wait");
  // 修正依頼をくれた人に依頼し直したら、返事待ち
  assert.equal(kind({ reviewRequests: asked(user("a")), latestReviews: reviewed(["a", "CHANGES_REQUESTED", "2026-12-05T03:00:00Z"]) }), "wait");
  // 承認が足りない（GitHub が、まだレビューが要ると言っている）
  assert.equal(kind({ reviewDecision: "REVIEW_REQUIRED", latestReviews: reviewed(["a", "APPROVED", "2026-12-05T03:00:00Z"]) }), "ask");
  // コメントだけ返ってきた
  assert.equal(kind({ latestReviews: reviewed(["a", "COMMENTED", "2026-12-05T03:00:00Z"]) }), "ask");
});

test("レビュアーの並び: 判定の出ている人が先。本人のコメントは除く。チームは team", () => {
  const item = shape(pr({
    reviewRequests: asked(user("b"), { __typename: "Team", slug: "data-eng" }, { __typename: "Mannequin" }),
    latestReviews: reviewed(["a", "APPROVED", "2026-12-05T03:00:00Z"], ["me", "COMMENTED", "2026-12-06T03:00:00Z"], ["c", "DISMISSED", "2026-12-06T03:00:00Z"]),
  }), ME, true);
  assert.deepEqual(item.reviewers, [
    { login: "a", avatar: "https://example.com/a.png", verdict: "approved" },
    { login: "b", avatar: "https://example.com/b.png", verdict: "pending" },
    { login: "data-eng", avatar: null, team: true, verdict: "pending" },
  ]);
});

test("待ちの起点の日", () => {
  const since = (more, mine = true) => shape(pr(more), ME, mine).since;
  assert.equal(since({ isDraft: true }), null); // 下書きは、誰も待っていない
  assert.equal(since({}), "2026-12-01");        // 分からなければ、PR を作った日
  // 自分に来ている依頼: 自分に依頼が来た日（ほかの人への依頼は見ない）
  const events = { nodes: [requestedAt(user("me"), "2026-12-03T03:00:00Z"), requestedAt(user("other"), "2026-12-09T03:00:00Z")] };
  assert.equal(since({ author: user("kana"), reviewRequests: asked(user("me")), timelineItems: events }, false), "2026-12-03");
  // チーム宛て: 自分宛ての依頼が無いので、最後の依頼の日
  const toTeam = { nodes: [requestedAt({ __typename: "Team", slug: "data-eng" }, "2026-12-04T03:00:00Z")] };
  assert.equal(since({ author: user("kana"), reviewRequests: asked({ __typename: "Team", slug: "data-eng" }), timelineItems: toTeam }, false), "2026-12-04");
  // 返事待ち: 最後に依頼した日
  assert.equal(since({ reviewRequests: asked(user("other")), timelineItems: events }), "2026-12-09");
  // 直す・マージする: その判定が返ってきた日
  assert.equal(since({ latestReviews: reviewed(["a", "APPROVED", "2026-12-02T03:00:00Z"], ["b", "CHANGES_REQUESTED", "2026-12-06T03:00:00Z"]) }), "2026-12-06");
  assert.equal(since({ latestReviews: reviewed(["a", "APPROVED", "2026-12-02T03:00:00Z"], ["b", "APPROVED", "2026-12-07T03:00:00Z"]) }), "2026-12-07");
  // 依頼する: 下書きを外した日
  assert.equal(since({ timelineItems: { nodes: [{ __typename: "ReadyForReviewEvent", createdAt: "2026-12-08T03:00:00Z" }] } }), "2026-12-08");
});

test("CI と差分", () => {
  const ci = (state) => shape(pr({ commits: { nodes: [{ commit: { statusCheckRollup: state && { state } } }] } }), ME, true).ci;
  assert.deepEqual(["SUCCESS", "FAILURE", "ERROR", "PENDING", null].map(ci), ["pass", "fail", "fail", "running", null]);
  const item = shape(pr(), ME, true);
  assert.deepEqual([item.add, item.del], [10, 2]);
});

test("答えの全体: 自分・項目・読み切れなかったか・読めなかったとき", () => {
  const mine = (state) => ({ latestOpinionatedReviews: { nodes: [{ state, author: { login: "me" } }, { state: "APPROVED", author: { login: "other" } }] },
    timelineItems: { nodes: [{ __typename: "PullRequestReview", submittedAt: "2026-12-05T03:00:00Z", author: { login: "me" } }] } });
  const json = (count, reviewedCount = 4) => ({ data: { viewer: { login: "me", avatarUrl: "u" },
    incoming: { issueCount: count, nodes: [pr({ id: "IN", author: user("kana"), reviewRequests: asked(user("me")) }), {}] },
    outgoing: { issueCount: 1, nodes: [pr({ id: "OUT" })] },
    reviewed: { issueCount: reviewedCount, nodes: [
      pr({ id: "IN", author: user("kana") }),                                  // もう一度依頼が来ている: 来ている依頼として 1 回だけ出す
      pr({ id: "APPROVED", author: user("kana"), ...mine("APPROVED") }),       // 自分が承認した: 出さない
      pr({ id: "CHANGES", author: user("kana"), ...mine("CHANGES_REQUESTED") }), // 修正依頼を返して、相手が動いていない: 返事待ち
      pr({ id: "COMMENT", author: user("kana"), timelineItems: mine().timelineItems }), // コメントだけのレビューを返した: 返事待ち
    ] } } });
  const got = parse(json(1));
  assert.deepEqual(got.me, { login: "me", avatar: "u" });
  assert.deepEqual(got.items.map((i) => [i.id, i.mine, i.kind]), // 空の項目は捨てる
    [["IN", false, "review"], ["CHANGES", false, "wait"], ["COMMENT", false, "wait"], ["OUT", true, "ask"]]);
  assert.equal(got.items[1].since, "2026-12-05"); // 待ちは、レビューを返した日から
  assert.equal(got.cut, false);
  assert.equal(parse(json(MAX + 1)).cut, true);
  assert.equal(parse(json(1, MAX + 1)).cut, true);
  assert.throws(() => parse({ errors: [{ message: "理由" }] }), /理由/);
  assert.throws(() => parse({}), /読めませんでした/);
});

test("2 つの段: 返事待ちだけ Waiting。待ちの長い順で、下書きは最後", () => {
  const item = (id, kind, since) => ({ id, kind, since });
  const b = board([item("draft", "finish", null), item("new", "review", "2026-12-17"), item("old", "fix", "2026-12-10"),
    item("wait", "wait", "2026-12-15"), item("edge", "merge", "2026-12-15"), item("future", "ask", "2026-12-19")], "2026-12-18");
  assert.deepEqual(b.todo.map((r) => [r.item.id, r.days, r.long]),
    [["old", 8, true], ["edge", 3, true], ["new", 1, false], ["future", 0, false], ["draft", null, false]]);
  assert.deepEqual(b.waiting.map((r) => [r.item.id, r.days, r.long]), [["wait", 3, true]]);
  // 目立たせる日数は、設定で変えられる
  assert.equal(board([item("a", "review", "2026-12-17")], "2026-12-18", { reviewWaitDays: 1 }).todo[0].long, true);
});
