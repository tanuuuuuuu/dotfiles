// 横棒を引いて日付を変えるときの計算（画面の部品もアプリの機能も使わない。node --test で試せる）。
//   grips       棒のどこを掴めるか
//   pulled      掴んで引いたぶんだけ動かした日付
//   changeText  変えた中身を、知らせに出す言葉にする
import { day, back, period } from "./dates.js";
import { GRIP_OUT, GRIP_MIN, GRIP_MAX } from "./look.js";

// 棒の掴む場所: [{ what, left, width }]（px。棒を描く場所の左から）。b は axis.js の bar。
//   what  start = 左端（開始日）/ end = 右端（期限）/ move = 中（期間ごとずらす）
// 端は、棒の幅の 3 分の 1（GRIP_MIN〜GRIP_MAX）に、外側へ GRIP_OUT だけ足した幅（短い棒でも掴めるように）。
// 表示する期間の外へ続いている側（cutLeft / cutRight）の端は、画面に無いので掴めない（そのぶん、中が広がる）。
// 開始日が無い棒（noStart）は、左半分が開始日（左へ引いて入れる）、右半分が期限
export function grips(b) {
  const a = b.left, z = b.left + b.width;
  if (b.noStart) {
    const mid = a + b.width / 2;
    return [{ what: "start", left: a - GRIP_OUT, width: mid - a + GRIP_OUT }, { what: "end", left: mid, width: z - mid + GRIP_OUT }];
  }
  const edge = Math.max(GRIP_MIN, Math.min(GRIP_MAX, b.width / 3));
  const from = b.cutLeft ? a : a + edge, to = b.cutRight ? z : z - edge;
  return [
    ...(b.cutLeft ? [] : [{ what: "start", left: a - GRIP_OUT, width: edge + GRIP_OUT }]),
    { what: "move", left: from, width: Math.max(0, to - from) },
    ...(b.cutRight ? [] : [{ what: "end", left: to, width: edge + GRIP_OUT }]),
  ];
}

// 掴んだものを dx（px。右が正）だけ引いたときの日付: { start, end }（"2026-12-08"。開始日が無ければ null）。
// g は掴んだときの値: { what, start, end, per }（per は 1 日の幅）。1 日ごとに止まる。
//   create 棒の無い行（期限なし）: 押した日から、いまの日までを入れる。g に { at, from, to } が要る
//          （at は押した位置。棒を描く場所の左からの px。from / to は表示する期間で、その外へは出ない）
//   move   開始日と期限を同じ日数だけずらす（開始日が無ければ、期限だけ）
//   end    期限だけ。開始日より前へは行かない
//   start  開始日だけ。期限より後へは行かない。開始日が無いものは、左へ引いたときだけ入る
export function pulled(g, dx) {
  if (g.what === "create") {
    const on = (px) => Math.min(g.to - 1, Math.max(g.from, g.from + Math.floor(px / g.per)));
    const a = on(g.at), b = on(g.at + dx);
    return { start: back(Math.min(a, b)), end: back(Math.max(a, b)) };
  }
  const dd = Math.round(dx / g.per), s0 = g.start ? day(g.start) : null, e0 = day(g.end);
  if (g.what === "move") return { start: s0 == null ? null : back(s0 + dd), end: back(e0 + dd) };
  if (g.what === "end") return { start: g.start, end: back(Math.max(e0 + dd, s0 ?? -Infinity)) };
  if (s0 == null) return { start: dd < 0 ? back(e0 + dd) : null, end: g.end };
  return { start: back(Math.min(s0 + dd, e0)), end: g.end };
}

// 変えた中身: 「期限 26/12/20 → 26/12/24」。両方変えたら「期間 26/12/01 – 26/12/20 → 26/12/03 – 26/12/22」。
// before / after は { start, end }。無い日付は「なし」。日付が 1 つも無かったところへ入れたときは「期間 26/12/10 – 26/12/15」、
// それを取り消したときは「期間 26/12/10 – 26/12/15 → なし」
export function changeText(before, after) {
  const a = period(before), b = period(after), show = (x) => x ?? "なし";
  const start = before.start !== after.start, end = before.end !== after.end;
  if (!before.start && !before.end && (start || end)) return `期間 ${show(b.start)} – ${show(b.end)}`;
  if (!after.start && !after.end && (start || end)) return `期間 ${show(a.start)} – ${show(a.end)} → なし`;
  if (start && end) return `期間 ${show(a.start)} – ${show(a.end)} → ${show(b.start)} – ${show(b.end)}`;
  if (end) return `期限 ${show(a.end)} → ${show(b.end)}`;
  if (start) return `開始日 ${show(a.start)} → ${show(b.start)}`;
  return "";
}
