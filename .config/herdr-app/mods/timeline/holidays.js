// 休みの日（土日と日本の祝日）。週の目盛りのとき、背景に帯を引くのに使う（node --test で試せる）。
import { day, iso, weekday, back } from "./dates.js";

// 日本の祝日（その年の "YYYY-MM-DD" の集まり）。今の法律の決まりから計算する（問い合わせはしない）:
// 日付が決まっている祝日、月曜に寄せた祝日（第 n 月曜）、春分・秋分（計算式。1980〜2099 年で合う）、
// 振替休日（祝日が日曜なら、その後の最初の祝日でない日）、国民の休日（祝日に挟まれた平日）。
// 法律の変更や、その年かぎりの祝日の移動は入らない（そのときはここを直す）。
const nthMonday = (y, m, nth) => { const first = weekday(day(iso(y, m, 1))); return 1 + ((8 - first) % 7) + (nth - 1) * 7; };
const years = new Map();
export function holidays(year) {
  if (years.has(year)) return years.get(year);
  const spring = Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
  const autumn = Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
  const set = new Set([
    [1, 1], [1, nthMonday(year, 1, 2)], [2, 11], [2, 23], [3, spring], [4, 29], [5, 3], [5, 4], [5, 5],
    [7, nthMonday(year, 7, 3)], [8, 11], [9, nthMonday(year, 9, 3)], [9, autumn], [10, nthMonday(year, 10, 2)], [11, 3], [11, 23],
  ].map(([m, d]) => iso(year, m, d)));
  const named = [...set].sort();
  for (const h of named) { // 振替休日
    if (weekday(day(h)) !== 0) continue;
    let n = day(h) + 1;
    while (set.has(back(n))) n++;
    set.add(back(n));
  }
  for (const h of named) { // 国民の休日: 祝日の 2 日後も祝日で、間の日が日曜でも祝日でもない
    const mid = day(h) + 1;
    if (named.includes(back(mid + 1)) && !set.has(back(mid)) && weekday(mid) !== 0) set.add(back(mid));
  }
  years.set(year, set);
  return set;
}

// 休みの日か: 土日、祝日、または設定に書いた休み（daysOff）。
// daysOff の書き方は 2 つ: "12-29"（毎年その日。年末年始など）か、"2027-08-13"（その年のその日だけ）
export function isOff(n, daysOff = []) {
  const w = weekday(n), d = back(n);
  return w === 0 || w === 6 || holidays(Number(d.slice(0, 4))).has(d) || daysOff.includes(d) || daysOff.includes(d.slice(5));
}

// 期間の中の休みの日を、続いた日をまとめた帯にして返す: [{ from, to }]（to はその帯の次の日）
export function offDays({ from, to }, daysOff = []) {
  const out = [];
  for (let n = from; n < to; n++) {
    if (!isOff(n, daysOff)) continue;
    const last = out[out.length - 1];
    if (last && last.to === n) last.to = n + 1; else out.push({ from: n, to: n + 1 });
  }
  return out;
}
