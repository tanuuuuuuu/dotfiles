// GitHub への問い合わせ（画面の部品もアプリの機能も使わない。node --test で試せる）。
//   - 問い合わせ文（QUERY）と gh に渡す引数
//   - その答えを、1 ページ分・1 件ずつの形に直す処理と、失敗したときの理由
import { today } from "./dates.js";

// プロジェクトの項目のうち、絞り込み（$q）に当たるものを 100 件ずつ読む。
// 日付と進捗率のフィールドの名前はプロジェクトごとに違うので、変数（$s / $e / $p）で渡す
// （進捗率のフィールドが無いプロジェクトは空の名前を渡す。答えは null になる）。
// 子イシューの更新日も読む: 親のイシュー自体は動いていなくても、子が動いていれば「動きなし」ではないため。
// 親は 3 つ上まで読む（実際の深さは最大 4 階層だった。それより上があっても、読んだところを根として出すだけ）。
// 親については、同じプロジェクトでの日付と Status も読む（自分の担当ではない親を、期間と状態の色つきで出すため）。
// 担当者（丸アイコンで出す）は、項目にも親にも読む。下書きは Assignable ではないので、W を使わずに同じ中身を直に書く。
// 自分のログイン名（viewer）も読む: 担当者の並びで、自分をいちばん先に出すため。
// 開始日と期限のフィールドの ID も読む（startField / endField）: 画面で引いて変えた日付を保存するとき、名前ではなく ID で指すため。
export const QUERY = `query($o:String!,$n:Int!,$q:String!,$s:String!,$e:String!,$p:String!,$after:String){
  viewer{ login }
  repositoryOwner(login:$o){ ... on ProjectV2Owner{ projectV2(number:$n){ id
    startField: field(name:$s){ ... on ProjectV2FieldCommon{ id } } endField: field(name:$e){ ... on ProjectV2FieldCommon{ id } }
    items(first:100, after:$after, query:$q){ pageInfo{ hasNextPage endCursor } nodes{ id updatedAt
      status: fieldValueByName(name:"Status"){ ... on ProjectV2ItemFieldSingleSelectValue{ name } }
      start: fieldValueByName(name:$s){ ... on ProjectV2ItemFieldDateValue{ date } }
      end: fieldValueByName(name:$e){ ... on ProjectV2ItemFieldDateValue{ date } }
      progress: fieldValueByName(name:$p){ ... on ProjectV2ItemFieldNumberValue{ number } }
      content{ __typename
        ... on Issue{ id number title url updatedAt repository{ name } ...W
          parent{ ...P parent{ ...P parent{ ...P } } }
          subIssuesSummary{ total completed }
          subIssues(first:100){ nodes{ updatedAt } }
          blockedBy(first:10){ nodes{ number title state repository{ name } } } }
        ... on PullRequest{ id number title url updatedAt repository{ name } ...W }
        ... on DraftIssue{ title updatedAt assignees(first:10){ nodes{ login avatarUrl(size:64) } } } } } } } } } }
fragment W on Assignable{ assignees(first:10){ nodes{ login avatarUrl(size:64) } } }
fragment P on Issue{ id number title url state repository{ name } ...W
  projectItems(first:10){ nodes{ project{ id }
    status: fieldValueByName(name:"Status"){ ... on ProjectV2ItemFieldSingleSelectValue{ name } }
    start: fieldValueByName(name:$s){ ... on ProjectV2ItemFieldDateValue{ date } }
    end: fieldValueByName(name:$e){ ... on ProjectV2ItemFieldDateValue{ date } } } } }`;

// gh に渡す引数。after は 2 ページ目以降の続きの位置
export function args(project, after) {
  return ["api", "graphql", "-f", `query=${QUERY}`, "-f", `o=${project.owner}`, "-F", `n=${project.number}`,
    "-f", `q=${project.filter ?? "assignee:@me is:open"}`, "-f", `s=${project.start}`, "-f", `e=${project.end}`, "-f", `p=${project.progress ?? ""}`,
    ...(after ? ["-f", `after=${after}`] : [])];
}

// 答えの 1 ページ分。project はプロジェクトの ID（親イシューの日付を、同じプロジェクトのものから拾うのに使う）、me は自分のログイン名、
// fields は開始日と期限のフィールドの ID（{ start, end }。見つからなければ null。保存に使う）。
// プロジェクトが見つからない（番号ちがい・権限なし）ときは理由を投げる
export function page(json) {
  const items = json?.data?.repositoryOwner?.projectV2?.items;
  if (!items) throw new Error(json?.errors?.[0]?.message ?? "プロジェクトが見つかりません");
  const project = json.data.repositoryOwner.projectV2;
  return { nodes: items.nodes ?? [], next: items.pageInfo?.hasNextPage ? items.pageInfo.endCursor : null, project: project.id ?? null, me: json.data.viewer?.login ?? null,
    fields: { start: project.startField?.id ?? null, end: project.endField?.id ?? null } };
}

// 日付を保存する gh の引数。target は保存先（{ project, start, end }: プロジェクトの ID と、開始日・期限のフィールドの ID）、
// item は項目の ID、changes は変える日付だけ（{ start?, end? }。"2026-12-24" か、空にするなら null）。
// 変えるフィールドごとに 1 つの書き換えを、1 回の問い合わせにまとめる（空にするのは、期間の欄で日付を消したとき）
export function saveArgs(target, item, changes) {
  const list = Object.entries(changes);
  const vars = list.flatMap(([key, date]) => [`$${key}Field:ID!`, ...(date ? [`$${key}:Date!`] : [])]);
  const body = list.map(([key, date]) => {
    const input = `projectId:$project,itemId:$item,fieldId:$${key}Field`;
    return date ? `${key}: updateProjectV2ItemFieldValue(input:{${input},value:{date:$${key}}}){ clientMutationId }`
      : `${key}: clearProjectV2ItemFieldValue(input:{${input}}){ clientMutationId }`;
  });
  return ["api", "graphql", "-f", `query=mutation($project:ID!,$item:ID!,${vars.join(",")}){ ${body.join(" ")} }`,
    "-f", `project=${target.project}`, "-f", `item=${item}`,
    ...list.flatMap(([key, date]) => ["-f", `${key}Field=${target[key]}`, ...(date ? ["-f", `${key}=${date}`] : [])])];
}

// gh が失敗したとき（r は exec の結果）の理由: エラー出力の最後の行。エラー出力が空なら、終了コード
export const failure = (r) => r.stderr.trim().split("\n").pop() || `gh が失敗しました（${r.code}）`;

// 担当者の並び: [{ login, avatar }]（avatar は画像の URL）。自分（me）が入っていれば、いちばん先に出す（ほかの人の順は GitHub のまま）
const people = (c, me) => (c.assignees?.nodes ?? []).map((a) => ({ login: a.login, avatar: a.avatarUrl ?? null }))
  .sort((a, b) => (b.login === me) - (a.login === me));

const refOf = (c) => (c.number ? `${c.repository?.name ?? ""}#${c.number}` : "下書き");

export function shape(project, node, projectId = null, me = null) {
  const c = node.content ?? {};
  const status = node.status?.name ?? null;
  const sub = c.subIssuesSummary?.total ? { total: c.subIssuesSummary.total, done: c.subIssuesSummary.completed } : null;
  // 進み具合（0〜1）。本人が入れた進捗率（0〜100 の数）があればそれ、無ければ子イシューの完了の割合。
  // 両方あると大きく食い違うことがある（子は数で数えるだけなので）。本人の見立てを優先する
  const entered = node.progress?.number;
  const progress = entered != null ? Math.min(1, Math.max(0, entered / 100)) : sub ? sub.done / sub.total : null;
  // 親をたどった並び（近い順）。自分の担当でない親も入る
  const parents = [];
  for (let up = c.parent; up; up = up.parent) {
    const on = (up.projectItems?.nodes ?? []).find((x) => x.project?.id === projectId); // 同じプロジェクトでの、その親の項目
    parents.push({ issue: up.id, title: up.title, ref: refOf(up), url: up.url, closed: up.state === "CLOSED",
      doing: (project.doing ?? []).includes(on?.status?.name ?? null),
      who: people(up, me), start: on?.start?.date ?? null, end: on?.end?.date ?? null });
  }
  // 最後に動いた日: イシュー本体・プロジェクトの項目（日付や Status の変更）・子イシューのうち、いちばん新しいもの
  const stamps = [c.updatedAt, node.updatedAt, ...(c.subIssues?.nodes ?? []).map((k) => k.updatedAt)].filter(Boolean).sort();
  return {
    id: node.id, project: project.name,
    issue: c.id ?? null, parents,
    title: c.title ?? "(題名なし)", url: c.url ?? null,
    ref: refOf(c), who: people(c, me),
    pr: c.__typename === "PullRequest",
    status, doing: (project.doing ?? []).includes(status),
    start: node.start?.date ?? null, end: node.end?.date ?? null,
    progress, entered: entered != null, sub,
    moved: stamps.length ? today(new Date(stamps[stamps.length - 1])) : null,
    // まだ開いているブロック元だけ（閉じたものは、もうブロックしていない）
    blockers: (c.blockedBy?.nodes ?? []).filter((b) => b.state === "OPEN").map((b) => ({ ref: refOf(b), title: b.title })),
  };
}
