// 文章（Markdown）を、コメントを差し込める切れ目で分ける。アプリの機能は使わないので node --test で確かめられる。
//
// 入力欄やコメントは、選んだ箇所のすぐ下に出したい。文章は 1 つの部品として描かれていて途中には
// 何も挟めないので、「選んだ箇所を含むかたまりの終わり」で文章を 2 つに分け、その間に差し込む。

// コードの囲み（``` か ~~~）の行。cuts と tables が、囲みの中かどうかを数えるのに使う
const FENCE = /^\s*(```|~~~)/;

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
    if (FENCE.test(line)) fence = !fence;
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
// marks は差し込むものの一覧（.end が選択の終わりの位置。分からなければ null）。
// 返すのは [{ from, to, after }]。to の位置に after（marks のうち、そこに差し込むもの。渡した順）を差し込む。
// 最後の範囲は文章の終わりまで
export function pieces(text, marks, cutList = cuts(text)) {
  const at = new Map(marks.map((mark) => [mark, slot(text, mark.end, cutList)]));
  const slots = [...new Set(at.values())].filter((s) => s < text.length).sort((a, b) => a - b);
  const out = [];
  let from = 0;
  for (const to of [...slots, text.length]) {
    if (to > from) out.push({ from, to, after: marks.filter((mark) => at.get(mark) === to) });
    from = to;
  }
  return out;
}

// ---- 表 ----
// 文章の中の表（Markdown の | 区切り）を見つける。表だけは文章の部品に任せず自前で描くため
// （部品が描く表は行が暗い色で塗られ、色を変えられない。入力欄と同じ色になって紛らわしい）。
//
// 返すのは [{ from, to, rows }]:
//   from, to  表が文章の何文字目から何文字目までか（行の終わりの改行を含む）
//   rows      行ごとのセルの並び。セルは { from, to }（前後の空白を除いた中身の位置。空のセルは from === to）
//             1 行目が見出し。見出しの下の区切りの行（|---|---|）は含めない
const ROW = /^\s*\|.*\|\s*$/;
const RULE = /^\s*\|?(\s*:?-{1,}:?\s*\|)+\s*:?-*:?\s*$/;

function cells(line, at) {
  const out = [];
  let start = null, code = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\") { i++; continue; }          // \| は区切りではない
    if (ch === "`") { code = !code; continue; }   // `a|b` の中の | も区切りではない
    if (ch !== "|" || code) continue;
    if (start !== null) {
      let from = start, to = i;
      while (from < to && line[from] === " ") from++;
      while (to > from && line[to - 1] === " ") to--;
      out.push({ from: at + from, to: at + to });
    }
    start = i + 1;
  }
  return out;
}

export function tables(text) {
  const out = [];
  const lines = text.split("\n");
  let fence = false, at = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (FENCE.test(line)) fence = !fence;
    if (!fence && ROW.test(line) && RULE.test(lines[i + 1] ?? "")) {
      const table = { from: at, to: at, rows: [cells(line, at)] };
      let pos = at + line.length + 1 + lines[i + 1].length + 1, j = i + 2;
      while (j < lines.length && ROW.test(lines[j])) {
        table.rows.push(cells(lines[j], pos));
        pos += lines[j].length + 1;
        j++;
      }
      table.to = Math.min(pos, text.length);
      out.push(table);
      at = pos;
      i = j - 1;
      continue;
    }
    at += line.length + 1;
  }
  return out;
}

// 表の列の幅の比。列ごとに、いちばん長いセルの長さ（全角は 2 と数える）。
// 短い列がつぶれず、長い列がほかを押しのけないよう、下限と上限を設ける。
// リンク [文字](URL) は、画面に出る文字だけを数える（URL まで数えると、その列だけが広がり、ほかの列がつぶれる）
const COLUMN_MIN = 4, COLUMN_MAX = 48;
const LINK = /\[([^\]]*)\]\([^)]*\)/g;
export function weights(text, rows) {
  const wide = (cell) => (cell ? [...text.slice(cell.from, cell.to).replace(LINK, "$1")].reduce((n, ch) => n + (/[^\x00-\xff]/.test(ch) ? 2 : 1), 0) : 0);
  const columns = Math.max(...rows.map((row) => row.length));
  return Array.from({ length: columns }, (_, c) => Math.min(COLUMN_MAX, Math.max(COLUMN_MIN, ...rows.map((row) => wide(row[c])))));
}

// 範囲 [from, to) を、表とそれ以外の文章に分ける。返すのは [{ from, to, table? }]（table があれば表）
export function sections(from, to, tableList) {
  const out = [];
  let at = from;
  for (const table of tableList) {
    if (table.from < from || table.to > to) continue;
    if (table.from > at) out.push({ from: at, to: table.from });
    out.push({ from: table.from, to: table.to, table });
    at = table.to;
  }
  if (to > at) out.push({ from: at, to });
  return out;
}

