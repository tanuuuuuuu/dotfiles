// herdr-app check のときだけ使う見本（会話の記録は読まない。会話がある状態の描画まで検査させるため）。
// 自分の発言、1 行の返事（文字の幅まで縮む吹き出し）、表とコードの囲みを含む複数行の返事（幅を決め打ちにする吹き出し）、
// 付けたコメントの札、全体へのコメントの札、選んでいる箇所のコメント欄がそろうようにしてある
const ITEMS = [
  { id: "u1", role: "user", text: "見本の表を出して\nコードもお願い" },
  { id: "a1", role: "assistant", text: "はい。" },
  { id: "a2", role: "assistant", text: "見本です。\n\n| 名前 | 値 |\n|---|---|\n| りんご | 120 |\n| みかん | 80 |\n\n```js\nconst a = 1;\n```\n\n以上です。" },
];

// 発言 id の中の文字 quote を選んだ箇所
const spot = (id, quote) => {
  const start = ITEMS.find((i) => i.id === id).text.indexOf(quote);
  return { item: id, start, end: start + quote.length, quote };
};

export const SAMPLE = {
  items: ITEMS,
  comments: [
    { ...spot("a2", "りんご"), text: "値を確かめて", images: [] },
    { item: null, start: null, end: null, quote: "", text: "全体へのコメント", images: [] },
  ],
  pending: spot("a2", "以上です"),
};
