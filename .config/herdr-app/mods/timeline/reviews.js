// レビュー（自分に来ている依頼・自分がレビューを返して相手の反応を待っている PR・自分が出している PR）の問い合わせと、その答えの整理
// （画面の部品もアプリの機能も使わない。node --test で試せる）。
//   - 問い合わせ文（QUERY）と gh に渡す引数（args）
//   - 答えを 1 件ずつの形に直す処理（parse・shape）。次に動くのが誰かは、ここの turnOfMine・turnOfTheirs だけで決める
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
// reviewDecision は、レビューを必須にしていないリポジトリでは空なので、補助にだけ使う（turnOfMine）。
// 「待ち」の日数の起点にするため、レビューを依頼した・下書きを外した、の出来事も読む（turnOfMine・turnOfTheirs）。
// コメント・レビュー・コミット・強制プッシュも読む: 自分に来ている依頼に、自分がコメントで返したあと、
// 作成者が動いたかどうかを見分けるため（turnOfTheirs）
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

// 時刻の小道具。出来事（コメント・レビュー・コミットなど）から時刻を取り出す。stamps は古い順に並べる
const stampOf = (e) => e.createdAt ?? e.submittedAt ?? e.commit?.committedDate ?? null;
const stamps = (events) => events.map(stampOf).filter(Boolean).sort();
const newest = (list) => list.at(-1) ?? null;

// 自分が出した PR で、次に動くのは誰か: { kind, at }。
//   kind  次にやること。finish 仕上げる（下書き）/ fix 直す（修正依頼がある）/ wait 返事待ち（まだ返事の無いレビュアーがいる）/
//         merge マージする（承認されていて、残りの返事待ちが無い）/ ask 依頼する（レビュアーがいない、か、承認が足りない）
//   at    その番になった時刻（下書きや、分からないときは null）
//         fix 修正依頼が返ってきた時 / merge 承認された時 / wait 最後にレビューを依頼した時 /
//         ask 下書きを外した時と最後にレビューが返った時のうち新しいほう
// 修正依頼は、返事待ちより先に見る（1 人でも直せと言っていれば、次に動くのは自分）
function turnOfMine(node, reviewers) {
  if (node.isDraft) return { kind: "finish", at: null };
  const events = node.timelineItems?.nodes ?? [];
  const has = (verdict) => reviewers.some((r) => r.verdict === verdict);
  // その判定を返したレビュアー（verdict を省くと、判定の出ている全員）の、返した時刻。出来事と同じ形にして stamps に渡す
  const answers = (verdict) => reviewers.filter((r) => !verdict || r.verdict === verdict).map((r) => ({ createdAt: r.at }));
  const asks = events.filter((e) => e.__typename === "ReviewRequestedEvent");
  const ready = events.filter((e) => e.__typename === "ReadyForReviewEvent");
  if (has("changes")) return { kind: "fix", at: newest(stamps(answers("changes"))) };
  if (has("pending")) return { kind: "wait", at: newest(stamps(asks)) };
  if (has("approved") && node.reviewDecision !== "REVIEW_REQUIRED") return { kind: "merge", at: newest(stamps(answers("approved"))) };
  return { kind: "ask", at: newest(stamps([...ready, ...answers()])) };
}

// ほかの人の PR で、次に動くのは誰か: { kind, at }。
//   kind  review レビューする（まだ返していない、か、返したあとに作成者が動いた）/ wait 相手の反応を待つ
//   at    review（まだ返していない）自分宛ての最新の依頼の時（自分宛てが無ければ、最新の依頼の時。どちらも無ければ null）
//         review（作成者が動いた）自分の最後の返事のあと、作成者が最初に動いた時
//         wait 自分の最後の返事（コメントかレビュー）の時
// 作成者が動いた = 作成者のコメント・レビューへの返信、コミット・強制プッシュ・依頼のし直し（この 3 つは誰のものでも数える）。
// GitHub は、正式なレビューを出すまで依頼を残す。ふつうのコメントで指摘を返しただけだと「依頼あり」のままなので、ここで見分ける
function turnOfTheirs(node, me) {
  const events = node.timelineItems?.nodes ?? [];
  const said = (e) => e.__typename === "IssueComment" || e.__typename === "PullRequestReview";
  const replied = newest(stamps(events.filter((e) => said(e) && e.author?.login === me.login)));
  if (!replied) {
    const asks = events.filter((e) => e.__typename === "ReviewRequestedEvent");
    return { kind: "review", at: newest(stamps(asks.filter((e) => e.requestedReviewer?.login === me.login))) ?? newest(stamps(asks)) };
  }
  const moved = stamps(events.filter((e) => (said(e) ? e.author?.login === node.author?.login
    : ["PullRequestCommit", "HeadRefForcePushedEvent", "ReviewRequestedEvent"].includes(e.__typename))));
  const back = moved.find((stamp) => stamp > replied);
  return back ? { kind: "review", at: back } : { kind: "wait", at: replied };
}

// 1 件の形。mine は自分が出した PR か（偽なら、自分に来ている依頼）。
//   kind      次にやること（turnOfMine / turnOfTheirs）。ほかの人の PR は review か wait
//   team      自分に来ている依頼のうち、自分の名指しではなくチーム宛てのとき、そのチームの名前（名指しなら null）
//   author    作成者 / reviewers レビュアーの並び（自分に来ている依頼では、自分だけ）
//   ci        pass（通過）/ fail（失敗）/ running（実行中）/ null（チェックが無い）
//   since     「待ち」の起点の日（"2026-12-18"）: その番になった日（at）。分からなければ PR を作った日。下書きは、誰も待っていないので null
export function shape(node, me, mine) {
  const all = reviewersOf(node);
  const turn = mine ? turnOfMine(node, all) : turnOfTheirs(node, me);
  const named = all.some((r) => !r.team && r.login === me.login);
  const since = turn.kind === "finish" ? null : turn.at ?? node.createdAt;
  return {
    id: node.id, kind: turn.kind, mine,
    team: mine || named ? null : all.find((r) => r.team)?.login ?? null,
    title: node.title ?? "(題名なし)", url: node.url ?? null,
    ref: `${node.repository?.name ?? ""}#${node.number}`,
    author: node.author?.login ? person(node.author) : null,
    reviewers: mine ? all.map(({ at, ...r }) => r) : [{ login: me.login, avatar: me.avatar, verdict: "pending" }],
    ci: CI[node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state] ?? null,
    add: node.additions ?? 0, del: node.deletions ?? 0,
    since: since ? today(new Date(since)) : null,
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
