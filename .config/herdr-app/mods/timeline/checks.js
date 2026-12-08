// 「注意」の判定（画面の部品もアプリの機能も使わない。node --test で試せる）。
import { day } from "./dates.js";

// 「注意」の判定。決まった順に、当たった項目と、その理由（一覧に添える短い言葉）を返す。
//   期限なし  完了の予定日が入っていない（子イシューを束ねるだけの項目は数えない。下の bundles）
//   期限切れ  完了の予定日を過ぎている
//   動きなし  進行中なのに、staleDays 日以上どこも更新されていない（子イシューの更新も数える）
//   遅れ気味  期間の経過に、進み具合が lagPoints ポイント以上追いついていない（進み具合が分かるものだけ）
//   ブロック中 先に終わるべきイシューが、まだ開いている
//   閉じ忘れ  子イシューが全部終わっているのに開いている（進捗率を 100 未満で入れているものは、まだ続くとみなす）
// 控えに残っている古い形の項目（moved などが無い）は、分かる判定だけ当てる。
export const LIMITS = { staleDays: 14, lagPoints: 20 };

// 子イシューを束ねるだけの項目か: GitHub に子イシューが 1 件でもあって、開始日も期限も入っていない。
// 入れ物には「いつまでに終える」が無いので、期限の入れ忘れとしては扱わない（期限は、中の 1 件 1 件に付ける）。
// 開始日だけ入っている項目は、入れ物ではなく予定のある項目なので、ふつうの「期限なし」として扱う（期限を消した親に「？」が出るように）。
// 開いている自分の担当の子が無くても（画面では子の無い行に見えても）、GitHub に子があれば束ねる項目
export const bundles = (item) => Boolean(item.sub) && !item.start && !item.end;
export function checks(items, now, limits = {}) {
  const { staleDays, lagPoints } = { ...LIMITS, ...limits };
  const t = day(now), pct = (x) => `${Math.round(x * 100)}%`;
  const elapsed = (i) => Math.min(1, Math.max(0, (t - day(i.start)) / Math.max(1, day(i.end) - day(i.start) + 1)));
  const rules = [
    ["undated", "期限なし", "完了の予定日が入っていません",
      (i) => (i.end || bundles(i) ? null : "")],
    ["late", "期限切れ", "完了の予定日を過ぎています",
      (i) => i.end && day(i.end) < t && `${t - day(i.end)}日超過`],
    ["stale", "動きなし", `進行中なのに ${staleDays} 日以上、本体も子イシューも更新されていません`,
      (i) => i.doing && i.moved && t - day(i.moved) >= staleDays && `${t - day(i.moved)}日動きなし`],
    ["lag", "遅れ気味", `期間の経過に、進み具合が ${lagPoints} ポイント以上追いついていません`,
      (i) => i.start && i.end && i.progress != null && elapsed(i) - i.progress >= lagPoints / 100
        && `経過 ${pct(elapsed(i))} · 進み ${pct(i.progress)}`],
    ["blocked", "ブロック中", "先に終わるべきイシューが、まだ開いています",
      (i) => i.blockers?.length > 0 && `← ${i.blockers[0].ref}${i.blockers.length > 1 ? ` ほか${i.blockers.length - 1}件` : ""}`],
    ["done", "閉じ忘れ", "子イシューが全部終わっているのに、開いたままです",
      (i) => i.sub && i.sub.done === i.sub.total && !(i.entered && i.progress < 1) && `子 ${i.sub.done}/${i.sub.total} 完了`],
  ];
  return rules.map(([key, label, note, test]) => ({
    key, label, note,
    hits: items.map((item) => ({ item, why: test(item) })).filter((h) => typeof h.why === "string"), // 当たらないときは文字列以外が返る
  }));
}
