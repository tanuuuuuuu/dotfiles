// エージェントに送る文章の組み立て。アプリの機能は使わないので、node --test で確かめられる。
//
// コメント 1 件は { item, start, end, quote, text, images }:
//   item  どの発言か（transcript.py が付けた id）。全体へのコメント（どの箇所にも付けないもの）は null
//   start, end  その発言の文章の中の位置（位置が分からない選択では null）
//   quote 選んだ箇所の文字
//   text  書いたコメント（改行を含んでよい。画像だけなら空）
//   images 付けた画像のファイル名の一覧（無いこともある）

// 全体へのコメント（どの箇所にも付けないもの）かどうか
export const isNote = (c) => c.item === null;

// 引用の長さの上限。長い箇所を選んでも、どこのことか分かれば足りる（相手は元の文章を持っている）
export const QUOTE_MAX = 200;

// 選んだ箇所を引用の形にする。各行の頭に "> " を付ける。
export function quote(text) {
  let body = text.trim().replace(/\n{2,}/g, "\n");
  if (body.length > QUOTE_MAX) body = body.slice(0, QUOTE_MAX).trimEnd() + "…";
  return body.split("\n").map((line) => `> ${line}`).join("\n");
}

// 会話に出てくる順（同じ発言の中では前から順）に並べる。
// ids は画面に出している発言の id の並び。そこに無い発言（読み込んでいない古いもの）は先頭に寄せる。
// 全体へのコメントは、書いた順のまま最後に置く。
export function ordered(comments, ids) {
  const at = new Map(ids.map((id, i) => [id, i]));
  const place = (c) => (isNote(c) ? Infinity : at.get(c.item) ?? -1);
  return [...comments].sort((a, b) => {
    const pa = place(a), pb = place(b);
    return pa === pb ? (a.start ?? 0) - (b.start ?? 0) : pa - pb;
  });
}

// まとめて送る文章。「引用 → コメント → 画像の場所」を 1 組として、空行で区切って並べる。
// 全体へのコメントには引用が無いので、コメントだけを置く。
// 画像は中身を送れないので、ファイルの場所を書いて、相手に読んでもらう。where はファイル名から場所を作る関数
export function compose(comments, ids, where = (name) => name) {
  return ordered(comments, ids).map((c) => [
    ...(isNote(c) ? [] : [quote(c.quote)]),
    ...(c.text.trim() ? [c.text.trim()] : []),
    ...(c.images ?? []).map((name) => `画像: ${where(name)}`),
  ].join("\n")).join("\n\n");
}
