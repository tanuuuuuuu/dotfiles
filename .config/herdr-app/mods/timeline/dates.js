// 日付の小道具（何も import しない。node --test で試せる）。
// 日付は "2026-12-08" の文字列で持ち、計算するときだけ「1970-01-01 からの日数」に直す。

const DAY = 86400000;
export const day = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY);
export const parts = (n) => { const d = new Date(n * DAY); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; };
// 期間の列に出す文字: { start, end }（無い日付は null）。日付は「26/12/01」の形（年は下 2 桁。いつも年を付ける）
export function period(item) {
  const show = (iso) => (iso ? iso.slice(2).replaceAll("-", "/") : null);
  return { start: show(item.start), end: show(item.end) };
}

// 今日の日付。その人の時計（日本時間）での年月日を使う
export const today = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

export const monthStart = (n) => { const [y, m] = parts(n); return Math.round(Date.UTC(y, m, 1) / DAY); };
export const addMonths = (n, k) => { const [y, m] = parts(n); return Math.round(Date.UTC(y, m + k, 1) / DAY); };

export const weekStart = (n) => n - ((new Date(n * DAY).getUTCDay() + 6) % 7); // その日を含む週の月曜

export const iso = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
export const weekday = (n) => new Date(n * DAY).getUTCDay(); // 0 が日曜
export const back = (n) => new Date(n * DAY).toISOString().slice(0, 10); // 日数を "YYYY-MM-DD" に戻す

// 期間の欄に打った日付（表示と同じ「26/12/24」の形）を "2026-12-24" に直す。
// 空なら null（その日付を消す）。形が違う・暦に無い日付なら undefined（保存しない）
export function typedDate(text) {
  const s = text.trim();
  if (!s) return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(s);
  if (!m) return undefined;
  const v = `20${m[1]}-${m[2]}-${m[3]}`, n = day(v);
  return Number.isFinite(n) && back(n) === v ? v : undefined;
}
