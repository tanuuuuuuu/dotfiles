// どの部品からも使う、汎用の部品: ボタン（button）、札の見出しの印のボタン（icon）、真ん中に出すメッセージ（message）、
// 押下を外へ伝えない部品にする contained。
import { div, svg } from "gpui-kit";
import { v_flex } from "gpui-base";
import { FONT, BUTTON_H, ICON, RADIUS } from "../look.js";

// 外側の「押したら書きかけをやめる」（main.js の render の root）に、押下を伝えない部品にする。
// 伝えると、コメント欄を開いた直後に閉じてしまう
const stop = (_e, cx) => cx.stop_propagation();
export const contained = (e) => e.on_mouse_down("left", stop).on_mouse_up("left", stop);

// ボタン。kind で強さを決める:
//   "primary" 青の塗り（この画面の主役「まとめて送信」だけ。コメントの印や札と同じ青）
//   "outline" 青い文字と細い枠（「追加」「保存」。Enter でも済む脇役なので、塗らない）
//   なし      目立たない枠（「前の発言を読む」）
// 押せないとき（enabled が false）は薄く出す。場所は取ったままなので、並びが動かない
export function button(t, id, label, on, kind, enabled = true) {
  return div().id(id).px(12).h(BUTTON_H).flex_none().flex().items_center().justify_center().rounded(RADIUS.button).text_size(FONT.label)
    .when(kind === "primary", (e) => e.bg(t.accent).text_color(t.accent_foreground).font_semibold())
    .when(kind === "outline", (e) => e.border(1).border_color(t.accent + "99").text_color(t.accent))
    .when(!kind, (e) => e.border(1).border_color(t.border).text_color(t.muted))
    .when(enabled, (e) => e.cursor_pointer().on_click((_e, cx) => on(cx)))
    .when(enabled && kind === "primary", (e) => e.hover((s) => s.opacity(0.88)))
    .when(enabled && kind !== "primary", (e) => e.hover((s) => s.bg(kind ? t.accent + "1c" : t.hover)))
    .when(!enabled, (e) => e.opacity(0.35))
    .child(label);
}

// 札の見出しに置く小さな印のボタン。name は mods/annotate/ の下の svg の名前
export function icon(t, id, name, label, on) {
  return div().id(id).size(ICON).flex_none().flex().items_center().justify_center().rounded(RADIUS.icon)
    .accessibility_label(label).text_color(t.muted).cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click((_e, cx) => { cx.stop_propagation(); on(cx); })
    .child(svg(`mods/annotate/${name}.svg`).size(13));
}

// 画面の真ん中に出す知らせ（会話がまだ無い・読めなかった）
export function message(t, title, body) {
  return v_flex().flex_1().items_center().justify_center().gap(8)
    .child(div().text_size(FONT.title).font_semibold().child(title))
    .child(div().text_size(FONT.label).text_color(t.muted).child(body));
}
