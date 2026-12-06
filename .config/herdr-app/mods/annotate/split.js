// 文章（Markdown）を、コメントを差し込める切れ目で分ける。アプリの機能は使わないので node --test で確かめられる。
//
// 入力欄やコメントは、選んだ箇所のすぐ下に出したい。文章は 1 つの部品として描かれていて途中には
// 何も挟めないので、「選んだ箇所を含むかたまりの終わり」で文章を 2 つに分け、その間に差し込む。

// 切ってよい位置（次のかたまりが始まる位置）の一覧。
//   - 空行の次で、行頭から始まる行（字下げされた行は、リストの続きなので切らない）
//   - 行頭から始まるリストの項目（1 つのリストが 2 つに分かれて描かれるが、見た目はほぼ変わらない）
// コードの囲み（``` 〜 ```）の中と、表の行の間では切らない。
export function cuts(text) {
  const out = [];
  const lines = text.split("\n");
  let fence = false, at = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], previous = lines[i - 1];
    const wasFence = fence;
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (i > 0 && !wasFence && !/^\s/.test(line) && line !== "") {
      const afterBlank = previous.trim() === "";
      const listItem = /^([-*+] |\d+[.)] )/.test(line);
      if (afterBlank || listItem) out.push(at);
    }
    at += line.length + 1;
  }
  return out;
}

// 位置 end で終わる選択の、すぐ下に差し込む位置（その選択を含むかたまりの終わり）。
// end が分からない選択（null）は、文章の最後に差し込む。
export function slot(text, end, cutList = cuts(text)) {
  if (end === null || end === undefined) return text.length;
  return cutList.find((cut) => cut >= end) ?? text.length;
}

// 文章を、差し込む位置で区切った範囲の並びにする。
// ends は選択の終わりの位置の一覧。返すのは [{ from, to }]（to の位置に何かを差し込む。最後の範囲は文章の終わりまで）
export function pieces(text, ends) {
  const cutList = cuts(text);
  const slots = [...new Set(ends.map((end) => slot(text, end, cutList)))].filter((s) => s < text.length).sort((a, b) => a - b);
  const out = [];
  let from = 0;
  for (const to of [...slots, text.length]) {
    if (to > from) out.push({ from, to });
    from = to;
  }
  return out;
}
