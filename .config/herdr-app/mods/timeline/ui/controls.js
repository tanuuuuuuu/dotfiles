// どの部品からも使う、汎用の部品: ボタンの組、小さな見出しの文字、乗せると下地が付く行、押すと項目を開く行、真ん中に出すメッセージ。
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { PROSE, FONT, RADIUS } from "../look.js";

// どれか 1 つを選ぶボタンの組（プロジェクトの絞り込み・注意の種類・表示する期間）。
// 押せるものだと分かるよう、組を枠と一段暗い下地で囲み、選んでいるものだけ明るい板にする
export function group(t, buttons) {
  return h_flex().flex_none().p(2).gap(2).rounded(RADIUS.group).bg(t.background).border_1().border_color(t.input).children(buttons);
}

// 組の中のボタン 1 つ。中身（文字や件数）は呼ぶ側が渡す
export function option(t, id, on, pick, content) {
  return h_flex().id(id).h(22).px(9).gap(6).items_center().rounded(RADIUS.button).cursor_pointer()
    .when(on, (el) => el.bg(t.selected))
    .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
    .on_click((_e, cx) => pick(cx)).children(content);
}

// 文字だけのボタン（プロジェクトの絞り込みと、表示する期間で使う）
export function toggle(t, id, label, on, pick) {
  return option(t, id, on, pick, [div().font_family(PROSE).text_size(FONT.medium).text_color(on ? t.foreground : t.muted).child(label)]);
}

// ボタンの組の左に置く、小さな見出しの文字（「注意」「表示する期間」）
export function caption(t, text) {
  return div().flex_none().font_family(PROSE).text_size(FONT.label).font_semibold().text_color(t.muted).child(text);
}

// カーソルを乗せると薄い下地が付く行（どの行を見ているかの目印）。押しても何も起きない（タイムラインの行。
// イシューを開くのは題名だけ: row.js の info）
export function hoverable(t, id, el) {
  return el.id(id).rounded(RADIUS.row).hover((s) => s.bg(t.hover));
}

// 押すと、その項目を普段のブラウザで開く行（注意の一覧）
export function clickable(view, t, id, item, el) {
  return hoverable(t, id, el).cursor_pointer().on_click(() => view.open(item));
}

// 画面の真ん中に出す知らせ（設定が読めない・読み込み中）
export function message(t, title, body) {
  return v_flex().flex_1().items_center().justify_center().gap(8).font_family(PROSE)
    .child(div().text_size(FONT.title).font_semibold().child(title))
    .child(div().text_size(FONT.label).text_color(t.muted).child(body));
}
