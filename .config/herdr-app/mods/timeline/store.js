// 覚えておく値（表示する期間・たたんだ行・並び替え・項目の控え）の読み書き。キーの名前と、壊れていたときの扱いはここだけに書く。
// storage には localStorage を渡す（アプリが用意するもので、node には無い。テストでは同じ形の入れ物を渡す）。
// キーの名前と形を変えると、利用者が覚えさせた値が消えるので変えない
import { RANGES } from "./model.js";
import { DEFAULT_SORT, valid } from "./sort.js";

const RANGE = "timeline.months";
const FOLDED = "timeline.folded"; // たたんだ行（イシューの ID の並び）
const SORT = "timeline.sort";     // 並び替えの指定（[{ key, desc }]）
const OLD_RANGES = { 3: "3m", 6: "6m", 0: "all" }; // 前は月数で覚えていた
const keptKey = (p) => `timeline.items:${p.owner}/${p.number}`; // プロジェクトごとの、前回読んだ項目の控え

export function store(storage) {
  return {
    // 表示する期間。知らない値なら前の形（月数）から読み替え、それも無ければ半年
    range() {
      const saved = storage.getItem(RANGE);
      return RANGES.some(([k]) => k === saved) ? saved : OLD_RANGES[saved] ?? "6m";
    },
    setRange(key) { storage.setItem(RANGE, key); },
    // たたんでいる行。何も覚えていなければ、全部開く
    folded() {
      try { return new Set(JSON.parse(storage.getItem(FOLDED) ?? "[]")); } catch { return new Set(); } // 壊れていたら、全部開いた状態から
    },
    setFolded(keys) { storage.setItem(FOLDED, JSON.stringify([...keys])); },
    // 並び替えの指定。何も覚えていない・壊れている・知らない項目が入っているときは、期限の早い順
    sort() {
      try { return valid(JSON.parse(storage.getItem(SORT) ?? "null")) ?? DEFAULT_SORT; } catch { return DEFAULT_SORT; }
    },
    setSort(sort) { storage.setItem(SORT, JSON.stringify(sort)); },
    // 前回読んだ項目の控え: { at, items }（無ければ null）
    kept(p) {
      try { return JSON.parse(storage.getItem(keptKey(p)) ?? "null"); } catch { return null; } // 壊れた控えは捨てて、読み直しに任せる
    },
    keep(p, at, items) { storage.setItem(keptKey(p), JSON.stringify({ at, items })); },
  };
}
