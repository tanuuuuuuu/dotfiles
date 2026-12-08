// 画面に出すものと、コメントの出し入れの計算（画面の部品もアプリの機能も import しない。node --test で試せる）。
//   shownOf     会話が変わったかどうかの目印
//   typed       欄に書いた文字の取り出し
//   drafted / committed / removed  コメントの確定・消す
//   blocks      1 つの返事を、文章・表・札・コメント欄の並びにする（描くのは ui/talk.js）
//   notes       会話のいちばん下に並べる、全体へのコメントの札
//   widened / cellMin  吹き出しの幅を決め打ちにするか、表のセルの幅の下限
//   tailed      吹き出しにしっぽを付けるか
import { isNote } from "./compose.js";
import { cuts, pieces, tables, sections } from "./split.js";
import { CELL_PX, CELL_FLOOR, CELL_UNIT } from "./look.js";

// 画面に出している会話の目印。data は transcript.py の出力。
// 数秒ごとに読み直すので、これが前と同じなら描き直さない（毎回描き直すと無駄が大きい）。
// 最後の発言の長さも入れるのは、書いている途中の返事が伸びたときも描き直すため
export function shownOf(data) {
  const last = data.items[data.items.length - 1];
  return `${data.session}|${data.first}|${data.total}|${last?.id}|${last?.text.length}`;
}

// 欄に書いた文字。at は Enter で追加したときのカーソルの位置（Enter でなければ null）。
// Enter で追加したときは、欄が先に入れた改行（カーソルの直前）を取り除く
export function typed(value, at) {
  if (at !== null && value[at - 1] === "\n") value = value.slice(0, at - 1) + value.slice(at);
  return value.trim();
}

// 書きかけから作る、確定したコメント。文字も画像も無ければ null（何もしない）。
// where は付ける先: "inline"（選んだ箇所 pending へのコメント）か "note"（全体へのコメント）。
// 全体へのコメントは、どの箇所にも付けないので item は null。inline で箇所を選んでいなければ null
export function drafted(where, pending, text, images) {
  const place = where === "note" ? { item: null, start: null, end: null, quote: "" } : pending;
  if (!place || (!text && !images.length)) return null;
  return { ...place, text, images: [...images] };
}

// 確定したコメントを入れた並び。書き直し（editing が元のコメント）のときは、元のコメントと同じ場所に置き換える。
// そうでなければ末尾に足す
export function committed(comments, comment, editing) {
  return editing ? comments.map((c) => (c === editing ? comment : c)) : [...comments, comment];
}

export const removed = (comments, comment) => comments.filter((c) => c !== comment);

// 発言ごとの切れ目と表。文章から決まるので、発言（取り込みで変わったときだけ作り直される）ごとに 1 度だけ計算する
const parsedOf = new WeakMap();
function parsed(item) {
  let p = parsedOf.get(item);
  if (!p) parsedOf.set(item, p = { cutList: cuts(item.text), tableList: tables(item.text) });
  return p;
}

// 1 つの返事を描く並び。comments は付けたコメント、editing は書き直している最中のコメント、pending は選んでいる箇所。
// 返すのは { marks, pending, rows }:
//   marks    この返事の中で印を塗るもの（付けたコメントと、選んでいる箇所）
//   pending  この返事の中で選んでいる箇所（無ければ null）
//   rows     上から順に描くもの。{ kind: "prose", from, to }（文章）/ { kind: "table", table }（表）/
//            { kind: "card", comment, n }（付けたコメントの札。n は comments の中の番号）/ { kind: "box" }（コメント欄）
export function blocks(item, comments, editing, pending) {
  // 書き直している最中のコメントは、札の代わりにコメント欄で出す
  const mine = comments.filter((c) => c.item === item.id && c !== editing);
  const here = pending?.item === item.id ? pending : null;
  const marks = here ? [...mine, here] : mine;
  // 発言を、コメントやコメント欄を差し込む位置で分けて描く（split.js）
  const { cutList, tableList } = parsed(item);
  const rows = [];
  for (const part of pieces(item.text, marks, cutList)) {
    // 表だけは自前で描く（table）。それ以外は文章の部品に任せる（prose）。空白だけの範囲は描かない
    for (const section of sections(part.from, part.to, tableList)) {
      if (section.table) rows.push({ kind: "table", table: section.table });
      else if (item.text.slice(section.from, section.to).trim()) rows.push({ kind: "prose", from: section.from, to: section.to });
    }
    // その範囲のすぐ下に、付けたコメントの札と、書いている最中のコメント欄を差し込む
    for (const c of part.after) rows.push(c === here ? { kind: "box" } : { kind: "card", comment: c, n: comments.indexOf(c) });
  }
  return { marks, pending: here, rows };
}

// 会話のいちばん下に並べる、全体へのコメントの札（書き直している最中のものは、札の代わりに入力欄で出す）。
// n は comments の中の番号（札の id に使う）
export function notes(comments, editing) {
  return comments.filter((c) => isNote(c) && c !== editing).map((c) => ({ comment: c, n: comments.indexOf(c) }));
}

// 返事の吹き出しの幅を REPLY_W に決め打ちにするか（2 行以上ある返事）。
// 1 行だけの返事は文字の幅まで縮める。2 行以上ある返事で幅を中身に任せると、
//   - 長い文章で、吹き出しの高さが本文より短く計算されることがある（コードの囲みを含む返事で起きた）。
//     あふれた文章が、次の発言に重なる
//   - 表の列は「残りの幅」を分け合うので、つぶれてしまう
export const widened = (text) => text.trim().includes("\n");

// 吹き出しにしっぽを付けるか。items は画面に出す発言、n はその中の番号。
// 同じ話し手の発言が続くときは、いちばん下の 1 つだけに付ける（本人の指定。全部に付けると、しっぽが縦に並んでうるさい）。
// つまり、次の発言が別の話し手のものか、最後の発言のとき
export const tailed = (items, n) => items[n + 1]?.role !== items[n].role;

// 表のセルの幅の下限。grow は列の幅の比（split.js の weights）。
// 左右の余白に加えて、比で CELL_FLOOR までの中身は 1 行に収まる幅を必ず取る（短い中身を折り返さない）
export const cellMin = (grow) => CELL_PX * 2 + 1 + Math.min(grow, CELL_FLOOR) * CELL_UNIT;
