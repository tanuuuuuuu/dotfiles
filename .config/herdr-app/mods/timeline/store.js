// 覚えておく値（出しているモード・表示する期間・たたんだ行・項目の控え・レビューの控え）の読み書き。キーの名前と、壊れていたときの扱いはここだけに書く。
// storage には localStorage を渡す（アプリが用意するもので、node には無い。テストでは同じ形の入れ物を渡す）。
// キーの名前と形を変えると、利用者が覚えさせた値が消えるので変えない
import { RANGES } from "./model.js";

const RANGE = "timeline.months";
const FOLDED = "timeline.folded"; // たたんだ行（イシューの ID の並び）
const OLD_RANGES = { 3: "3m", 6: "6m", 0: "all" }; // 前は月数で覚えていた
const MODE = "timeline.mode";       // 出しているモード（projects / reviews）
const REVIEWS = "timeline.reviews"; // 前回読んだレビューの控え
const keptKey = (p) => `timeline.items:${p.owner}/${p.number}`; // プロジェクトごとの、前回読んだ項目の控え

export function store(storage) {
  return {
    // 出しているモード。覚えていなければ（知らない値でも）プロジェクト
    mode() { return storage.getItem(MODE) === "reviews" ? "reviews" : "projects"; },
    setMode(mode) { storage.setItem(MODE, mode); },
    // 前回読んだレビューの控え: { at, me, items, cut }（無ければ・壊れていれば null。読み直しに任せる）
    keptReviews() {
      try {
        const kept = JSON.parse(storage.getItem(REVIEWS) ?? "null");
        return Array.isArray(kept?.items) ? kept : null;
      } catch { return null; }
    },
    keepReviews(kept) { storage.setItem(REVIEWS, JSON.stringify(kept)); },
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
    // 前回読んだ項目の控え: { at, items, target }（無ければ null）。target は日付の保存先（プロジェクトとフィールドの ID）:
    // 一緒に覚えておくと、開いた直後（読み直しが終わる前）から日付を変えられる。古い控えには無い
    kept(p) {
      try { return JSON.parse(storage.getItem(keptKey(p)) ?? "null"); } catch { return null; } // 壊れた控えは捨てて、読み直しに任せる
    },
    keep(p, at, items, target) { storage.setItem(keptKey(p), JSON.stringify({ at, items, target })); },
  };
}
