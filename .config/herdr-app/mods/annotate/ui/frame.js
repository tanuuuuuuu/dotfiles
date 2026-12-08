// 会話の上下に置く部品: 上の題名の行（header）と、下に固定する行（footer）。
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { FONT, PAD, HEAD_H, SEND_W, SEND_H } from "../look.js";
import { button, contained } from "./controls.js";

// 上の題名の行。題名と、使い方の 1 行
export function header(t) {
  return h_flex().flex_none().items_center().gap(12).px(PAD).h(HEAD_H).border_b(1).border_color(t.border)
    .child(div().text_size(FONT.title).font_semibold().child("コメントを付ける"))
    .child(div().text_size(FONT.label).text_color(t.muted).child("文章をドラッグで選ぶと、すぐ下にコメント欄が出ます"))
    .child(div().flex_1());
}

// 下に固定する行: 左にコメントの件数（count）と「すべて消す」、右に「まとめて送信」。
// コメントが有っても無くても、同じ形のまま（押せないものは薄くなるだけで、場所は動かない）。
// error があれば、その上に出す。sending は送っている最中か。on は押したときに呼ぶ関数の組（main.js の actions の clear と send）。
// ここを押しても、書きかけのインラインのコメント欄は閉じない（押下を外へ伝えない。「まとめて送信」は書きかけも含めて送るため）
export function footer(t, count, error, sending, on) {
  return contained(v_flex().flex_none().gap(6).px(PAD).py(10).border_t(1).border_color(t.border))
    .when(Boolean(error), (e) => e.child(div().text_size(FONT.label).text_color(t.blocked).child(error)))
    .child(h_flex().gap(14).items_center()
      .child(div().text_size(FONT.label).text_color(t.muted).child(`コメント ${count} 件`))
      .child(div().id("clear").text_size(FONT.label).text_decoration_1().text_color(t.muted)
        .when(count > 0, (e) => e.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => on.clear(cx)))
        .when(count === 0, (e) => e.opacity(0.35))
        .child("すべて消す"))
      .child(div().flex_1())
      .child(button(t, "send", sending ? "送信中…" : "まとめて送信",
        (cx) => on.send(cx), "primary", count > 0 && !sending).w(SEND_W).h(SEND_H)));
}
