// 横軸（いつからいつまでを描くか、月・日の見出し）と、横棒の位置（node --test で試せる）。
import { day, parts, monthStart, addMonths, weekStart, weekday } from "./dates.js";
import { isOff, offDays } from "./holidays.js";

// 横軸に描く期間。過ぎた分は少しだけ見せる。items は期限（end）の無いものが混ざっていてもよい（無視する）。
//   1m / 3m  1 週間前（3m は 2 週間前）の週の月曜から、1 か月（3 か月）先を含む週の終わりまで
//   6m / 1y  2 週間前が入る月の頭から、6 か月（1 年）先の月末まで
//   all      いちばん早い開始日（無ければ期限）が入る月の頭から、いちばん遅い期限が入る月の末まで（最低 3 か月先まで）
export function span(items, now, key) {
  const t = day(now);
  if (key === "1m" || key === "3m") {
    const [back, ahead] = key === "1m" ? [7, 31] : [14, 92];
    return { from: weekStart(t - back), to: weekStart(t + ahead + 6), today: t };
  }
  if (key === "all") {
    const dated = items.filter((i) => i.end);
    const first = dated.reduce((n, i) => Math.min(n, day(i.start ?? i.end)), t - 14);
    const last = dated.reduce((n, i) => Math.max(n, day(i.end)), t);
    return { from: monthStart(first), to: Math.max(addMonths(last, 1), addMonths(t, 4)), today: t };
  }
  return { from: monthStart(t - 14), to: addMonths(t, (key === "1y" ? 12 : 6) + 1), today: t };
}

// 横軸の見出しと背景に描くものを、px の位置で返す（width は棒を描く場所の幅）。GitHub のロードマップと同じ 2 段の見出し。
//   months  上の段。年月（「2026/12」）を、その月の頭の位置に。左端で切れた月は左端に出す（次の月と重なるなら出さない）
//   days    下の段。日の数字。1 日が広ければ毎日、狭くなるにつれ毎週の月曜、隔週、4 週ごと（step）。
//           x は数字の中心（その日の真ん中）。today は今日、off は休みの日
//   lines   行の後ろに引く縦の線。月の頭と、毎日の数字を出しているときは週の頭（月曜）も
//   starts  月の頭の線の位置。この線だけは見出しの中まで伸ばして、年月の文字の左に付ける
//   bands   休みの日（土日・祝日・設定に書いた休み）の帯。1 日が 8px より狭いと細かすぎるので出さない
//   today   今日の線と点の位置（今日の真ん中）
const NUMBER_W = 26; // 日の数字 1 つに欲しい幅
export function scale(range, width, daysOff = []) {
  const per = width / (range.to - range.from), x = (n) => (n - range.from) * per;
  const step = [1, 7, 14, 28].find((k) => k * per >= NUMBER_W) ?? 28;
  const starts = [];
  for (let n = addMonths(monthStart(range.from), 1); n < range.to; n = addMonths(n, 1)) starts.push(n);
  const name = (n) => { const [y, m] = parts(n); return `${y}/${String(m + 1).padStart(2, "0")}`; };
  const wide = (label) => [...label].reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 11 : 6.5), 0); // 文字の幅の見積もり（11px の書体）
  const months = starts.map((n) => ({ x: x(n), label: name(n) }));
  const head = { x: 0, label: name(range.from) };
  if (monthStart(range.from) === range.from || !months.length || months[0].x >= wide(head.label) + 16) months.unshift(head);
  const days = [];
  // 週ごとより粗いときは、1970 年からの週の番号で決める（期間を変えても、数字の出る週が入れ替わらない）
  const shown = (n) => step === 1 || (weekday(n) === 1 && ((Math.floor(n / 7) + 1) % (step / 7)) === 0);
  for (let n = range.from; n < range.to; n++) {
    if (shown(n)) days.push({ x: x(n) + per / 2, label: String(parts(n)[2]), today: n === range.today, off: isOff(n, daysOff) });
  }
  const weeks = step === 1
    ? Array.from({ length: Math.ceil((range.to - range.from) / 7) + 1 }, (_, i) => weekStart(range.from + 6) + i * 7).filter((n) => n < range.to)
    : [];
  const lines = [...new Set([...starts, ...weeks])].sort((a, b) => a - b).map(x);
  return { per, step, months, days, lines, starts: starts.map(x), bands: per >= 8 ? offDays(range, daysOff).map((b) => ({ x: x(b.from), width: x(b.to) - x(b.from) })) : [], today: x(range.today) + per / 2 };
}

// 1 件の横棒の位置（px）。期間の外にはみ出す分は端で切る。
//   left / width: 棒。開始日が無いものは期限の日だけの短い棒にする（noStart）
//   cutLeft / cutRight: 表示する期間の外へ続いていて、その端で切ったか（切った側は角を丸めず、枠線も引かない）
// 期限を過ぎているか（色）は、ここではなく model.js の stateOf が決める
export function bar(item, range, width) {
  const per = width / (range.to - range.from), x = (n) => (n - range.from) * per;
  const end = day(item.end) + 1, start = item.start ? day(item.start) : end - 1; // 期限の日の終わりまでを塗る
  const a = Math.max(0, x(start)), b = Math.min(width, x(end));
  const min = 4;
  const left = Math.min(Math.max(0, width - min), b - a < min ? Math.max(0, b - min) : a);
  return { left, width: Math.max(min, b - a), noStart: !item.start, cutLeft: x(start) < 0, cutRight: x(end) > width };
}
