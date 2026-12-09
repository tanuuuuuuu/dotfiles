// 会話の部品: 自分の発言の吹き出し（mine）、エージェントの返事の吹き出し（reply）、吹き出しのしっぽ（tail）、
// 返事の中の選べる文章（prose）と表（table）。
// 返事の中で何をどの順に描くかは model.js の blocks が決めた並びを見るだけ（ここで文章を分けない）。
// on は押したときに呼ぶ関数の組（main.js の actions）。ここで使うのは select（文章を選んだとき）と、
// 返事の中に差し込む札・コメント欄が使うもの（ui/comment.js）
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, TextView, Scrollbar } from "gpui-base";
import { widened } from "../model.js";
import { PROSE, FONT, CELL_PX, CELL_PY, CELL_H, MINE_PAD, REPLY_PAD, MINE_W, REPLY_W, TAIL_W, TAIL_H, TAIL_IN, TAIL_GAP, TALK_GAP, CHAIN_GAP, RADIUS } from "../look.js";
import { card, box } from "./comment.js";

// LINE と同じ並び: 自分の発言は右、エージェントの返事は左の吹き出し。位置と色で、誰の発言かが分かる。
// 自分の発言にはコメントを付けない。吹き出しは文字の幅まで縮み、長いときは MINE_W で折り返す。
// 「自分の発言 → それへの返答すべて」が 1 組。組の頭は、前の組から少し離す（n は会話の中の番号）。
// tailed は、しっぽを付けるか（model.js の tailed。同じ話し手が続くときは、いちばん下の 1 つだけ）。
// follows は、同じ話し手の発言のすぐ後か（model.js の follows。前の吹き出しとの間を CHAIN_GAP に詰める。
// 会話の欄は発言の間を TALK_GAP で空けるので、その差だけ上へ寄せる）
export function mine(t, item, n, tailed, follows) {
  const color = t.accent + "55";
  return v_flex().relative().self_end().max_w(MINE_W).gap(2).px(MINE_PAD[0]).py(MINE_PAD[1]).rounded(RADIUS.bubble).bg(color)
    .text_size(FONT.body).text_color(t.foreground)
    .when(n > 0 && !follows, (e) => e.mt(8))
    .when(follows, (e) => e.mt(CHAIN_GAP - TALK_GAP))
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
// tailed と follows は、mine と同じ
export function reply(t, item, shape, draft, on, tailed, follows) {
  const { marks, pending, rows } = shape;
  // 左の吹き出し。1 行だけの返事は文字の幅まで縮める（長ければ REPLY_W で折り返す）。
  // 2 行以上ある返事は、はじめから幅を REPLY_W に決める（なぜかは model.js の widened）。
  // 文章の幅はそこで止めて、REPLY_W より広い表があるときだけ、吹き出しを会話の欄いっぱいまで広げる
  // （文章の 1 行が長くなりすぎないように。表は、折り返さないぶん場所が要る）
  const wide = widened(item.text);
  return v_flex().relative().self_start().items_start().gap(8).px(REPLY_PAD[0]).py(REPLY_PAD[1]).rounded(RADIUS.bubble).bg(t.raised)
    .when(follows, (e) => e.mt(CHAIN_GAP - TALK_GAP))
    .when(!wide, (e) => e.max_w(REPLY_W))
    .when(wide, (e) => e.min_w(REPLY_W).max_w_full())
    .children(rows.map((row) => {
      // 表だけは自前で描く（table）。それ以外は文章の部品に任せる（prose）
      if (row.kind === "table") return table(t, item, row.table, marks, pending, on);
      if (row.kind === "prose") {
        return div().font_family(PROSE).text_size(FONT.body).text_color(t.foreground)
          .when(!wide, (e) => e.w_full())
          .when(wide, (e) => e.w(REPLY_W - REPLY_PAD[0] * 2).max_w_full())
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
// セルの中身は折り返さない。列ごとに縦に並べて、列の幅は、その列でいちばん長い中身に合わせる
// （行ごとに並べると、列の幅を前もって決める必要があるが、文字の幅を測る手段が無い）。
// どのセルも 1 行なので、行の高さは CELL_H にそろえる（空のセルも同じ高さにして、列どうしで行がずれないように）。
// 吹き出しに収まらない表は、枠の中で横に送る（吹き出しは、会話の欄いっぱいまで広がる: reply）。
// 送れる場所（overflow_x_scroll）の上に、スクロールバーを重ねて置く。overflow_x_scrollbar は使わない
// （枠が吹き出しいっぱいに広がり、高さも狂って、あとに続く文章が隠れた）。
// 線の色は input。吹き出しの地の色の上では、border の色だと沈んで見えないため。
// grid は split.js が見つけた表（rows は行ごとのセルの並び。セルは発言の中の { from, to }）
export function table(t, item, grid, marks, pending, on) {
  const columns = Math.max(...grid.rows.map((row) => row.length));
  const name = `table-${item.id}-${grid.from}`;
  return div().relative().flex_none().max_w_full().rounded(RADIUS.button).border(1).border_color(t.input).overflow_hidden()
    .child(h_flex().id(name).items_start().overflow_x_scroll()
      .children(Array.from({ length: columns }, (_, c) => v_flex().flex_none()
        .when(c > 0, (e) => e.border_l(1).border_color(t.input))
        .children(grid.rows.map((row, r) => {
          const cell = row[c];
          return div().flex_none().h(CELL_H).px(CELL_PX).py(CELL_PY).whitespace_nowrap()
            .font_family(PROSE).text_size(FONT.cell).text_color(t.foreground)
            .when(r === 0, (e) => e.bg(t.hover))
            .when(r > 0, (e) => e.border_t(1).border_color(t.input))
            .when(Boolean(cell) && cell.to > cell.from, (e) => e.child(prose(t, item, cell.from, cell.to, marks, pending, on, true)));
        })))))
    .child(Scrollbar.horizontal(name).absolute().inset_0());
}
