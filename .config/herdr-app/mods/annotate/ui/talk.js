// 会話の部品: 自分の発言の吹き出し（mine）、エージェントの返事の吹き出し（reply）、吹き出しのしっぽ（tail）、
// 返事の中の選べる文章（prose）と表（table）。
// 返事の中で何をどの順に描くかは model.js の blocks が決めた並びを見るだけ（ここで文章を分けない）。
// on は押したときに呼ぶ関数の組（main.js の actions）。ここで使うのは select（文章を選んだとき）と、
// 返事の中に差し込む札・コメント欄が使うもの（ui/comment.js）
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { weights } from "../split.js";
import { widened, cellMin } from "../model.js";
import { PROSE, FONT, CELL_PX, CELL_PY, MINE_PAD, REPLY_PAD, MINE_W, REPLY_W, TAIL_W, TAIL_H, TAIL_IN, TAIL_GAP, RADIUS } from "../look.js";
import { card, box } from "./comment.js";

// LINE と同じ並び: 自分の発言は右、エージェントの返事は左の吹き出し。位置と色で、誰の発言かが分かる。
// 自分の発言にはコメントを付けない。吹き出しは文字の幅まで縮み、長いときは MINE_W で折り返す。
// 「自分の発言 → それへの返答すべて」が 1 組。組の頭は、前の組から少し離す（n は会話の中の番号）。
// tailed は、しっぽを付けるか（model.js の tailed。同じ話し手が続くときは、いちばん下の 1 つだけ）
export function mine(t, item, n, tailed) {
  const color = t.accent + "55";
  return v_flex().relative().self_end().max_w(MINE_W).gap(2).px(MINE_PAD[0]).py(MINE_PAD[1]).rounded(RADIUS.bubble).bg(color)
    .text_size(FONT.body).text_color(t.foreground)
    .when(n > 0, (e) => e.mt(8))
    .children(item.text.split("\n").map((line) => div().child(line || " ")))
    .when(tailed, (e) => e.mb(TAIL_GAP).child(tail("right", color)));
}

// 吹き出しのしっぽ。話し手の側（side は "left" か "right"）の下の辺から、下へ小さな三角を出す。色は吹き出しと同じにする。
// 先は話し手の側へ少し流してある（形は tail-left.svg / tail-right.svg）。
// 吹き出しとは重ねず、下の辺にぴったり付ける（自分の発言の色は半透明なので、重ねるとそこだけ濃くなる）
function tail(side, color) {
  const e = svg(`mods/annotate/tail-${side}.svg`).absolute().bottom(-TAIL_H).w(TAIL_W).h(TAIL_H).text_color(color);
  return side === "right" ? e.right(TAIL_IN) : e.left(TAIL_IN);
}

// エージェントの返事。発言を、コメントやコメント欄を差し込む位置で分けて描く。
// shape は model.js の blocks が返す { marks, pending, rows }。draft はインラインのコメントの書きかけ（コメント欄に使う）。
// tailed は、しっぽを付けるか（mine と同じ）
export function reply(t, item, shape, draft, on, tailed) {
  const { marks, pending, rows } = shape;
  // 左の吹き出し。1 行だけの返事は文字の幅まで縮める（長ければ REPLY_W で折り返す）。
  // 2 行以上ある返事は、はじめから幅を REPLY_W に決める（なぜかは model.js の widened）
  return v_flex().relative().self_start().max_w(REPLY_W).items_start().gap(8).px(REPLY_PAD[0]).py(REPLY_PAD[1]).rounded(RADIUS.bubble).bg(t.raised)
    .when(widened(item.text), (e) => e.w(REPLY_W))
    .children(rows.map((row) => {
      // 表だけは自前で描く（table）。それ以外は文章の部品に任せる（prose）
      if (row.kind === "table") return table(t, item, row.table, marks, pending, on);
      if (row.kind === "prose") {
        return div().w_full().font_family(PROSE).text_size(FONT.body).text_color(t.foreground)
          .child(prose(t, item, row.from, row.to, marks, pending, on));
      }
      return row.kind === "box" ? box(t, pending, draft, on) : card(t, row.comment, row.n, on);
    }))
    .when(tailed, (e) => e.mb(TAIL_GAP).child(tail("left", t.raised)));
}

// 発言の [from, to) の範囲を、選べる文章として描く。付けたコメントと選択中の箇所には印を塗る。
// 選び終えると on.select に、その部品が発言全体の何文字目から始まるか（base）を添えて渡す
// （発言は差し込み位置で分けて描いているので、部品の中の位置だけでは、発言のどこかが分からない）。
// literal: 表のセル用。中身が「#」や「-」で始まると見出しや箇条書きとして描かれて消えてしまうので、
// 頭に \ を足して文字のまま出す（足した 1 文字ぶん、位置をずらして数える）
export function prose(t, item, from, to, marks, pending, on, literal = false) {
  const source = item.text.slice(from, to);
  const pad = literal && /^(#{1,6}|[-*+>]|\d+[.)])(\s|$)/.test(source) ? 1 : 0;
  let text = TextView.markdown(`text-${item.id}-${from}`, (pad ? "\\" : "") + source).selectable(true)
    .on_selection_change((selection, cx) => on.select(item, selection, from - pad, cx));
  for (const c of marks) {
    if (c.start === null) continue;
    const a = Math.max(c.start, from), b = Math.min(c.end, to);
    if (a < b) text = text.highlight_range(a - from + pad, b - from + pad, t.accent + (c === pending ? "66" : "38"));
  }
  return text;
}

// 表。文章の部品が描く表は行が暗い色で塗られ、入力欄と見分けにくいので、自前で描く。
// 行は塗らず、線で区切る。見出しの行だけ薄く色を付ける。
// セルの中身は 1 つずつ選べる文章として描くので、表の中の文字にもコメントを付けられる。
// 列の幅は、中身の長さ（全角は 2 と数える）に応じた比で分ける。分けるのは、セルの左右の余白を除いた残りの幅
// （余白ごと分けると、短い列は余白だけで幅を使い切り、「880」のような短い中身まで折り返してしまう）。
// 加えて、列ごとに幅の下限を決める（model.js の cellMin）。長い列がいくつあっても、短い列の中身は折り返さない。
// 下限の合計が表の幅を超えるほど列が多い表（10 列以上）では、右の端が切れる。
// 線の色は input。吹き出しの地の色の上では、border の色だと沈んで見えないため。
// grid は split.js が見つけた表（rows は行ごとのセルの並び。セルは発言の中の { from, to }）
export function table(t, item, grid, marks, pending, on) {
  const weight = weights(item.text, grid.rows);
  return v_flex().w_full().rounded(RADIUS.button).border(1).border_color(t.input).overflow_hidden()
    .children(grid.rows.map((row, r) => h_flex().w_full().items_stretch()
      .when(r === 0, (e) => e.bg(t.hover))
      .when(r > 0, (e) => e.border_t(1).border_color(t.input))
      .children(weight.map((grow, c) => {
        const cell = row[c];
        return div().flex_grow(grow).flex_basis(CELL_PX * 2).min_w(cellMin(grow)).px(CELL_PX).py(CELL_PY)
          .font_family(PROSE).text_size(FONT.cell).text_color(t.foreground)
          .when(c > 0, (e) => e.border_l(1).border_color(t.input))
          .when(Boolean(cell) && cell.to > cell.from, (e) => e.child(prose(t, item, cell.from, cell.to, marks, pending, on, true)));
      }))));
}
