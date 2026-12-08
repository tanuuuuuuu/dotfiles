// GitHub への問い合わせ（画面の部品もアプリの機能も使わない。node --test で試せる）。
//   - 問い合わせ文（QUERY）と gh に渡す引数
//   - その答えを、1 ページ分・1 件ずつの形に直す処理
import { today } from "./dates.js";

// プロジェクトの項目のうち、絞り込み（$q）に当たるものを 100 件ずつ読む。
// 日付と進捗率のフィールドの名前はプロジェクトごとに違うので、変数（$s / $e / $p）で渡す
// （進捗率のフィールドが無いプロジェクトは空の名前を渡す。答えは null になる）。
// 子イシューの更新日も読む: 親のイシュー自体は動いていなくても、子が動いていれば「動きなし」ではないため。
// 親は 3 つ上まで読む（実際の深さは最大 4 階層だった。それより上があっても、読んだところを根として出すだけ）。
// 親については、同じプロジェクトでの日付も読む（閉じた親を、期間つきで出すため）。
export const QUERY = `query($o:String!,$n:Int!,$q:String!,$s:String!,$e:String!,$p:String!,$after:String){
  repositoryOwner(login:$o){ ... on ProjectV2Owner{ projectV2(number:$n){ id
    items(first:100, after:$after, query:$q){ pageInfo{ hasNextPage endCursor } nodes{ id updatedAt
      status: fieldValueByName(name:"Status"){ ... on ProjectV2ItemFieldSingleSelectValue{ name } }
      start: fieldValueByName(name:$s){ ... on ProjectV2ItemFieldDateValue{ date } }
      end: fieldValueByName(name:$e){ ... on ProjectV2ItemFieldDateValue{ date } }
      progress: fieldValueByName(name:$p){ ... on ProjectV2ItemFieldNumberValue{ number } }
      content{ __typename
        ... on Issue{ id number title url updatedAt repository{ name }
          parent{ ...P parent{ ...P parent{ ...P } } }
          subIssuesSummary{ total completed }
          subIssues(first:100){ nodes{ updatedAt } }
          blockedBy(first:10){ nodes{ number title state repository{ name } } } }
        ... on PullRequest{ id number title url updatedAt repository{ name } }
        ... on DraftIssue{ title updatedAt } } } } } } } }
fragment P on Issue{ id number title url state repository{ name }
  projectItems(first:10){ nodes{ project{ id }
    start: fieldValueByName(name:$s){ ... on ProjectV2ItemFieldDateValue{ date } }
    end: fieldValueByName(name:$e){ ... on ProjectV2ItemFieldDateValue{ date } } } } }`;

// gh に渡す引数。after は 2 ページ目以降の続きの位置
export function args(project, after) {
  return ["api", "graphql", "-f", `query=${QUERY}`, "-f", `o=${project.owner}`, "-F", `n=${project.number}`,
    "-f", `q=${project.filter ?? "assignee:@me is:open"}`, "-f", `s=${project.start}`, "-f", `e=${project.end}`, "-f", `p=${project.progress ?? ""}`,
    ...(after ? ["-f", `after=${after}`] : [])];
}

// 答えの 1 ページ分。project はプロジェクトの ID（親イシューの日付を、同じプロジェクトのものから拾うのに使う）。
// プロジェクトが見つからない（番号ちがい・権限なし）ときは理由を投げる
export function page(json) {
  const items = json?.data?.repositoryOwner?.projectV2?.items;
  if (!items) throw new Error(json?.errors?.[0]?.message ?? "プロジェクトが見つかりません");
  return { nodes: items.nodes ?? [], next: items.pageInfo?.hasNextPage ? items.pageInfo.endCursor : null, project: json.data.repositoryOwner.projectV2.id ?? null };
}

const refOf = (c) => (c.number ? `${c.repository?.name ?? ""}#${c.number}` : "下書き");

export function shape(project, node, projectId = null) {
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
      start: on?.start?.date ?? null, end: on?.end?.date ?? null });
  }
  // 最後に動いた日: イシュー本体・プロジェクトの項目（日付や Status の変更）・子イシューのうち、いちばん新しいもの
  const stamps = [c.updatedAt, node.updatedAt, ...(c.subIssues?.nodes ?? []).map((k) => k.updatedAt)].filter(Boolean).sort();
  return {
    id: node.id, project: project.name,
    issue: c.id ?? null, parents,
    title: c.title ?? "(題名なし)", url: c.url ?? null,
    ref: refOf(c),
    pr: c.__typename === "PullRequest",
    status, doing: (project.doing ?? []).includes(status),
    start: node.start?.date ?? null, end: node.end?.date ?? null,
    progress, entered: entered != null, sub,
    moved: stamps.length ? today(new Date(stamps[stamps.length - 1])) : null,
    // まだ開いているブロック元だけ（閉じたものは、もうブロックしていない）
    blockers: (c.blockedBy?.nodes ?? []).filter((b) => b.state === "OPEN").map((b) => ({ ref: refOf(b), title: b.title })),
  };
}
