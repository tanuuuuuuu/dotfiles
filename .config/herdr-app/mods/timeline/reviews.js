// レビュー（自分に来ている依頼・自分がレビューを返して相手の反応を待っている PR・自分が出している PR）の問い合わせと、その答えの整理
// （画面の部品もアプリの機能も使わない。node --test で試せる）。
//   - 問い合わせ文（QUERY）と gh に渡す引数（args）
//   - 答えを 1 件ずつの形に直す処理（parse・shape）。次に動くのが誰かは、ここの kindOf だけで決める
//   - 画面の 2 つの段（To do・Waiting）への振り分けと並び（board）
import { today, day } from "./dates.js";

// 探す範囲: GitHub 全体の、開いている PR（アーカイブしたリポジトリは除く）。プロジェクトやフォルダでは絞らない
export const SEARCH = {
  incoming: "is:open is:pr review-requested:@me archived:false", // 自分（か、自分のチーム）がレビュアーに指定されている
  outgoing: "is:open is:pr author:@me archived:false",           // 自分が出した
  // 自分が正式なレビューを返した、ほかの人の PR。GitHub は、レビューを返すと依頼を外すので、incoming には入らなくなる。
  // 相手の反応を待っている PR を忘れないために読む（自分が承認したものは、もう待つものが無いので出さない: parse）
  reviewed: "is:open is:pr reviewed-by:@me -author:@me archived:false",
};
export const MAX = 50; // 1 回で読む件数（それぞれ）。超えた分は出さない（parse の cut で知らせる）

// 3 つの検索を 1 回の問い合わせで読む。
// レビュアーごとの判定は latestReviews（1 人につき最後の 1 件）、まだ返事の無い人は reviewRequests。
// reviewDecision は、レビューを必須にしていないリポジトリでは空なので、補助にだけ使う（kindOf）。
// 「待ち」の日数の起点にするため、レビューを依頼した・下書きを外した、の出来事も読む（sinceOf）。
// コメント・レビュー・コミット・強制プッシュも読む: 自分に来ている依頼に、自分がコメントで返したあと、
// 作成者が動いたかどうかを見分けるため（replyOf）
export const QUERY = `query($in:String!,$out:String!,$reviewed:String!){
  viewer{ login avatarUrl(size:64) }
  incoming: search(query:$in, type:ISSUE, first:${MAX}){ issueCount nodes{ ...PR } }
  outgoing: search(query:$out, type:ISSUE, first:${MAX}){ issueCount nodes{ ...PR } }
  reviewed: search(query:$reviewed, type:ISSUE, first:${MAX}){ issueCount nodes{ ...PR } } }
fragment PR on PullRequest{ id number title url isDraft createdAt additions deletions reviewDecision
  repository{ name }
  author{ login avatarUrl(size:64) }
  reviewRequests(first:20){ nodes{ requestedReviewer{ __typename
    ... on User{ login avatarUrl(size:64) } ... on Bot{ login avatarUrl(size:64) } ... on Team{ slug } } } }
  latestReviews(first:20){ nodes{ state submittedAt author{ login avatarUrl(size:64) } } }
  latestOpinionatedReviews(first:20){ nodes{ state author{ login } } }
  commits(last:1){ nodes{ commit{ statusCheckRollup{ state } } } }
  timelineItems(last:50, itemTypes:[REVIEW_REQUESTED_EVENT, READY_FOR_REVIEW_EVENT, ISSUE_COMMENT, PULL_REQUEST_REVIEW, PULL_REQUEST_COMMIT, HEAD_REF_FORCE_PUSHED_EVENT]){ nodes{ __typename
    ... on ReviewRequestedEvent{ createdAt requestedReviewer{ __typename ... on User{ login } ... on Team{ slug } } }
    ... on ReadyForReviewEvent{ createdAt }
    ... on IssueComment{ createdAt author{ login } }
    ... on PullRequestReview{ submittedAt author{ login } }
    ... on PullRequestCommit{ commit{ committedDate } }
    ... on HeadRefForcePushedEvent{ createdAt } } } }`;

export const args = () => ["api", "graphql", "-f", `query=${QUERY}`, "-f", `in=${SEARCH.incoming}`, "-f", `out=${SEARCH.outgoing}`, "-f", `reviewed=${SEARCH.reviewed}`];

// 答えの全体: { me, items, cut }。me は自分（{ login, avatar }）、cut は MAX を超えて出していない分があるか。
// 読めなかったときは理由を投げる
export function parse(json) {
  const d = json?.data;
  if (!d?.incoming || !d?.outgoing || !d?.reviewed) throw new Error(json?.errors?.[0]?.message ?? "レビューを読めませんでした");
  const me = { login: d.viewer?.login ?? null, avatar: d.viewer?.avatarUrl ?? null };
  const nodes = (found) => (found.nodes ?? []).filter((n) => n?.id);
  // レビューを返した PR のうち、出すもの: もう一度依頼が来ているもの（incoming にある）と、自分が承認したものは除く。
  // 承認かどうかは、コメントだけのレビューを除いた、自分の最後のレビューで見る（承認のあとにコメントを足しても、承認のまま）
  const asked = new Set(nodes(d.incoming).map((n) => n.id));
  const approved = (n) => (n.latestOpinionatedReviews?.nodes ?? []).some((r) => r.author?.login === me.login && r.state === "APPROVED");
  const waiting = nodes(d.reviewed).filter((n) => !asked.has(n.id) && !approved(n));
  return {
    me,
    items: [...nodes(d.incoming), ...waiting].map((n) => shape(n, me, false)).concat(nodes(d.outgoing).map((n) => shape(n, me, true))),
    cut: [d.incoming, d.outgoing, d.reviewed].some((found) => (found.issueCount ?? 0) > (found.nodes ?? []).length),
  };
}

const person = (a) => ({ login: a.login, avatar: a.avatarUrl ?? null });
const VERDICT = { APPROVED: "approved", CHANGES_REQUESTED: "changes", COMMENTED: "commented" };
const CI = { SUCCESS: "pass", FAILURE: "fail", ERROR: "fail", PENDING: "running", EXPECTED: "running" };

// レビュアーの並び: [{ login, avatar, verdict, team? }]。verdict は approved（承認）/ changes（修正依頼）/
// commented（コメントだけ）/ pending（まだ返事が無い）。判定の出ている人を先に、返事待ちの人を後に並べる。
//   - もう一度依頼した人は、前の判定が残っていても返事待ちにする（直して依頼し直したら、次に動くのは相手なので）
//   - PR を出した本人のコメントも「レビュー」として返ってくるので、除く
//   - チームへの依頼は team: true（顔の画像が無い。login にはチームの名前を入れる）
function reviewersOf(node) {
  const asked = (node.reviewRequests?.nodes ?? []).map((r) => r.requestedReviewer).filter((r) => r?.login || r?.slug)
    .map((r) => (r.slug ? { login: r.slug, avatar: null, team: true, verdict: "pending" } : { ...person(r), verdict: "pending" }));
  const again = new Set(asked.map((r) => r.login));
  const answered = (node.latestReviews?.nodes ?? [])
    .filter((r) => r.author?.login && VERDICT[r.state] && r.author.login !== node.author?.login && !again.has(r.author.login))
    .map((r) => ({ ...person(r.author), verdict: VERDICT[r.state], at: r.submittedAt ?? null }));
  return [...answered, ...asked];
}

// 次にやること（自分が出した PR について）:
//   finish 仕上げる（下書き）/ fix 直す（修正依頼がある）/ wait 返事待ち（まだ返事の無いレビュアーがいる）/
//   merge マージする（承認されていて、残りの返事待ちが無い）/ ask 依頼する（レビュアーがいない、か、承認が足りない）
// 修正依頼は、返事待ちより先に見る（1 人でも直せと言っていれば、次に動くのは自分）
function kindOf(node, reviewers) {
  if (node.isDraft) return "finish";
  const has = (verdict) => reviewers.some((r) => r.verdict === verdict);
  if (has("changes")) return "fix";
  if (has("pending")) return "wait";
  if (has("approved") && node.reviewDecision !== "REVIEW_REQUIRED") return "merge";
  return "ask";
}

// ほかの人の PR に、自分が返した最後の返事と、そのあとの作成者の動き: { at, back }（どちらも時刻。無ければ null）。
//   at    自分の最後のコメント（かレビュー）。1 度も返していなければ null
//   back  そのあと、作成者が最初に動いた時刻（コメント・レビューへの返信・コミット・強制プッシュ・依頼のし直し）。動いていなければ null
// at があって back が無ければ、相手の反応を待っている。
// GitHub は、正式なレビューを出すまで依頼を残す。ふつうのコメントで指摘を返しただけだと「依頼あり」のままなので、ここで見分ける
function replyOf(node, me) {
  const events = node.timelineItems?.nodes ?? [];
  const said = (e) => e.__typename === "IssueComment" || e.__typename === "PullRequestReview";
  const stamps = (list) => list.map((e) => e.createdAt ?? e.submittedAt ?? e.commit?.committedDate).filter(Boolean).sort();
  const at = stamps(events.filter((e) => said(e) && e.author?.login === me.login)).pop() ?? null;
  if (!at) return { at: null, back: null };
  const theirs = stamps(events.filter((e) => (said(e) ? e.author?.login === node.author?.login
    : ["PullRequestCommit", "HeadRefForcePushedEvent", "ReviewRequestedEvent"].includes(e.__typename))));
  return { at, back: theirs.find((stamp) => stamp > at) ?? null };
}

// 「待ち」の起点の日（"2026-12-18"。下書きは、誰も待っていないので null）: 最後に、次に動く人が替わった日。
//   review 自分に依頼が来た日（自分宛てが見つからなければ、最後の依頼の日）
//   fix    修正依頼が返ってきた日 / merge 承認された日 / wait 最後にレビューを依頼した日
//   ask    下書きを外した日・最後にレビューが返った日・PR を作った日のうち、いちばん新しいもの
// どれも、分からなければ PR を作った日
function sinceOf(node, kind, reviewers, me) {
  if (kind === "finish") return null;
  const events = node.timelineItems?.nodes ?? [];
  const asks = events.filter((e) => e.__typename === "ReviewRequestedEvent");
  const last = (stamps) => stamps.filter(Boolean).sort().pop() ?? null;
  const answers = (verdict) => reviewers.filter((r) => !verdict || r.verdict === verdict).map((r) => r.at);
  const stamp = {
    review: () => last(asks.filter((e) => e.requestedReviewer?.login === me.login).map((e) => e.createdAt)) ?? last(asks.map((e) => e.createdAt)),
    fix: () => last(answers("changes")),
    merge: () => last(answers("approved")),
    wait: () => last(asks.map((e) => e.createdAt)),
    ask: () => last([...events.filter((e) => e.__typename === "ReadyForReviewEvent").map((e) => e.createdAt), ...answers()]),
  }[kind]() ?? node.createdAt;
  return stamp ? today(new Date(stamp)) : null;
}

// 1 件の形。mine は自分が出した PR か（偽なら、自分に来ている依頼）。
//   kind      次にやること: ほかの人の PR は review（レビューする）か、もう返事をして相手の反応を待っていれば wait（replyOf）。
//             自分が出した PR は kindOf の 5 つ
//   team      自分に来ている依頼のうち、自分の名指しではなくチーム宛てのとき、そのチームの名前（名指しなら null）
//   author    作成者 / reviewers レビュアーの並び（自分に来ている依頼では、自分だけ）
//   ci        pass（通過）/ fail（失敗）/ running（実行中）/ null（チェックが無い）
export function shape(node, me, mine) {
  const all = reviewersOf(node);
  const reply = mine ? { at: null, back: null } : replyOf(node, me);
  const kind = mine ? kindOf(node, all) : reply.at && !reply.back ? "wait" : "review";
  const named = all.some((r) => !r.team && r.login === me.login);
  return {
    id: node.id, kind, mine,
    team: mine || named ? null : all.find((r) => r.team)?.login ?? null,
    title: node.title ?? "(題名なし)", url: node.url ?? null,
    ref: `${node.repository?.name ?? ""}#${node.number}`,
    author: node.author?.login ? person(node.author) : null,
    reviewers: mine ? all.map(({ at, ...r }) => r) : [{ login: me.login, avatar: me.avatar, verdict: "pending" }],
    ci: CI[node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state] ?? null,
    add: node.additions ?? 0, del: node.deletions ?? 0,
    // 返事をして待っているなら、その返事の日から。返事のあと相手が動いたなら、相手が動いた日から
    since: reply.at ? today(new Date(reply.back ?? reply.at)) : sinceOf(node, kind, all, me),
  };
}

export const WAIT_DAYS = 3; // これ以上待っている（待たせている）行は、日数を目立たせる。設定の limits.reviewWaitDays で変えられる

// 画面の 2 つの段: { todo, waiting }。行は { item, days, long }（days は待ちの日数。起点が無ければ null。long は目立たせるか）。
// todo は自分が動くもの、waiting は相手の返事を待つもの（kind が wait。自分が出した PR も、自分が返事をしたほかの人の PR も入る）。どちらも待ちの長い順で、日数の無いもの（下書き）は最後。
// now は今日（"2026-12-18"）
export function board(items, now, limits = {}) {
  const limit = limits.reviewWaitDays ?? WAIT_DAYS;
  const rows = items.map((item) => {
    const days = item.since ? Math.max(0, day(now) - day(item.since)) : null;
    return { item, days, long: days != null && days >= limit };
  }).sort((a, b) => (b.days ?? -1) - (a.days ?? -1));
  return { todo: rows.filter((r) => r.item.kind !== "wait"), waiting: rows.filter((r) => r.item.kind === "wait") };
}
