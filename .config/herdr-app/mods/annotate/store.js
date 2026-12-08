// 覚えておく値（セッションごとの、付けたコメント）の読み書き。キーの名前と、壊れていたときの扱いはここだけに書く。
// storage には localStorage を渡す（アプリが用意するもので、node には無い。テストでは同じ形の入れ物を渡す）。
// キーの名前と形を変えると、書きかけのコメントが消えるので変えない
const key = (session) => `comments:${session}`; // 値はコメントの並び（compose.js の冒頭にある形）の JSON

export function store(storage) {
  return {
    // そのセッションで付けたコメント。無い・壊れている・並びでないときは、何も付けていない状態から
    comments(session) {
      try {
        const v = JSON.parse(storage.getItem(key(session)) ?? "[]");
        return Array.isArray(v) ? v : [];
      } catch { return []; }
    },
    setComments(session, comments) { storage.setItem(key(session), JSON.stringify(comments)); },
  };
}
