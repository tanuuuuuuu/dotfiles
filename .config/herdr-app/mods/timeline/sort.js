// 並び替え（画面の部品もアプリの機能も使わない。node --test で試せる）。
// 並び替えの指定は [{ key, desc }]。左のものほど優先（同じ値どうしを、次の項目で比べる）。
// 親子の木は保ったまま、同じ親の下の兄弟どうしを並べる（tree.js が使う）。

// 並べられる項目。
//   up / down  早い順（desc でない）と、その逆の、言葉での意味
//   branch     枝の代表値で比べる: その行と、下にある全部の行のうち、早い順ならいちばん早い値、逆順ならいちばん遅い値。
//              探している項目が、枝ごと上に来る。branch でない項目は、その行自身の値で比べる
//   many       複数のプロジェクトを混ぜて出しているときだけ選べる
export const SORTS = [
  { key: "end", label: "期限", up: "期限の早い順", down: "期限の遅い順", branch: true },
  { key: "start", label: "開始日", up: "開始の早い順", down: "開始の遅い順", branch: true },
  { key: "state", label: "状態", up: "進行中が先", down: "まだ始めていないものが先", branch: true },
  { key: "moved", label: "動いた日", up: "長く動いていない順", down: "最近動いた順", branch: true },
  { key: "title", label: "題名", up: "題名の順", down: "題名の逆順" },
  { key: "project", label: "プロジェクト", up: "プロジェクトの名前の順", down: "プロジェクトの名前の逆順", many: true },
];
const FIELD = Object.fromEntries(SORTS.map((f) => [f.key, f]));

// 何も選んでいないときの並び（この機能を入れる前と同じ: 期限の早い順）
export const DEFAULT_SORT = [{ key: "end", desc: false }];

// その行自身の値（無ければ null）。つなぎの行（自分の担当ではない親）の日付や状態は使わない
// （閉じた親の古い期限で、枝が上に来てしまうため。枝の代表値は、下にある自分の担当分で決まる）
const OWN = {
  end: (i) => (!i.outside && i.end) || null,
  start: (i) => (!i.outside && i.start) || null,
  state: (i) => (i.outside ? null : i.doing ? 0 : 1),
  moved: (i) => (!i.outside && i.moved) || null,
  title: (i) => i.title,
  project: (i) => i.project,
};
const compare = (a, b) => (typeof a === "string" ? a.localeCompare(b) : a - b);

// 木の節（{ item, kids }）を 2 つ比べる関数。値の無いものは、早い順でも逆順でも最後。全部同じなら題名の順
export function comparer(sort) {
  const seen = new Map(sort.map((s) => [s.key, new WeakMap()])); // 枝の代表値の控え
  const value = (n, s) => {
    if (!FIELD[s.key].branch) return OWN[s.key](n.item);
    const memo = seen.get(s.key);
    if (!memo.has(n)) {
      const all = [OWN[s.key](n.item), ...n.kids.map((k) => value(k, s))].filter((v) => v != null).sort(compare);
      memo.set(n, all.length ? all[s.desc ? all.length - 1 : 0] : null);
    }
    return memo.get(n);
  };
  return (a, b) => {
    for (const s of sort) {
      const x = value(a, s), y = value(b, s);
      if (x == null || y == null) {
        if (x == null && y == null) continue;
        return x == null ? 1 : -1;
      }
      const c = compare(x, y);
      if (c) return s.desc ? -c : c;
    }
    return a.item.title.localeCompare(b.item.title);
  };
}

// 指定を直す。どれも新しい並びを返す
export const added = (sort, key) => (FIELD[key] && !sort.some((s) => s.key === key) ? [...sort, { key, desc: false }] : sort); // いちばん後ろ（優先がいちばん低い）に足す
export const flipped = (sort, key) => sort.map((s) => (s.key === key ? { ...s, desc: !s.desc } : s));
export const removed = (sort, key) => sort.filter((s) => s.key !== key);
// まだ選んでいない項目（足せるもの）。many は、複数のプロジェクトを混ぜて出しているか
export const unused = (sort, many) => SORTS.filter((f) => !sort.some((s) => s.key === f.key) && (!f.many || many));
// 覚えていた値を確かめる。形が違う・知らない項目・同じ項目が 2 つ、のどれかなら null
export function valid(list) {
  if (!Array.isArray(list) || !list.every((s) => s && FIELD[s.key] && typeof s.desc === "boolean")) return null;
  return new Set(list.map((s) => s.key)).size === list.length ? list.map((s) => ({ key: s.key, desc: s.desc })) : null;
}
