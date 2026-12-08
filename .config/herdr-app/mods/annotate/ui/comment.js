// コメントまわりの部品: 付けたコメントの札（card）、引用の 1 行（quoteLine）、付けた画像（thumb）、
// 画像の置き場（dropzone）、入力欄（editor）、選んだ箇所の下に出すコメント欄（box）、
// 会話のいちばん下の全体へのコメント（overall）。
// draft は書きかけ（main.js の drafts の 1 つ: { field, images, editing }）。読むだけで、書き換えない。
// on は押したときに呼ぶ関数の組（main.js の actions）。ここで使うのは
// edit / remove（札）、commit / attach / pick / detach（入力欄。どれも付ける先 where を最初に渡す）
import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex, Textarea } from "gpui-base";
import { isNote } from "../compose.js";
import { IMAGES } from "../images.js";
import { FONT, BOX_W, CARD_HEAD_H, THUMB, DROP_H, RADIUS } from "../look.js";
import { button, icon, contained } from "./controls.js";

// 付けた画像 1 枚。onRemove を渡すと × が付く
export function thumb(t, name, key, onRemove, size = THUMB) {
  return div().id(`${key}-image`).relative().size(size).flex_none().rounded(RADIUS.button).overflow_hidden()
    .border(1).border_color(t.border)
    .child(image(`${IMAGES}/${name}`).size(size))
    .when(Boolean(onRemove), (e) => e.child(
      div().id(`${key}-image-x`).absolute().top(2).right(2).size(16).flex().items_center().justify_center()
        .rounded(8).bg(t.background).text_size(FONT.small).text_color(t.muted).cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); onRemove(name, cx); }).child("×")));
}

// 入力欄の中の、画像の置き場。点線の枠が「ここに落とせる」ことを示す。押すとファイルを選べる。
// カーソルを乗せても見た目は変えない（本人の指定）。
// 付けた画像（images）は、その左に並ぶ。落とす先は入力欄のどこでもよい（欄の on_drop が受け取る）。
// where は付ける先（"inline" か "note"）。
// 全体へのコメントの欄（note）では、画像を付けても高さが変わらないよう、画像も置き場も同じ小さな高さにする
export function dropzone(t, where, images, on) {
  const slim = where === "note";
  const size = slim ? DROP_H : THUMB;
  const drop = (name, cx) => on.detach(where, name, cx);
  return h_flex().gap(6).items_center().when(!slim, (e) => e.flex_wrap())
    .children(images.map((name, n) => thumb(t, name, `${where}-draft-${n}`, drop, size)))
    .child(h_flex().id(`${where}-drop`).flex_1().min_w(200).h(slim || !images.length ? DROP_H : THUMB).gap(7)
      .items_center().justify_center().rounded(RADIUS.button).border(1).border_dashed().cursor_pointer().text_size(FONT.medium)
      .border_color(t.input).text_color(t.dim)
      .accessibility_label("画像を付ける").on_click((_e, cx) => on.pick(where, cx))
      .child(svg("mods/annotate/image.svg").size(14))
      .child("画像をここにドロップ、または選択"));
}

// 選んだ箇所の引用の 1 行（札と、印を付けられなかった選択のコメント欄で使う）
export function quoteLine(t, quote) {
  return div().text_size(FONT.small).text_color(t.dim).truncate().child(quote.replace(/\s+/g, " "));
}

// 付けたコメント 1 件。選んだ箇所のすぐ下に、見出しつきの枠として出す（本人が 4 案から選んだ形）。
// 見出しに「書き直す」「消す」の印。枠のどこを押しても書き直せる。
// どこへのコメントかは上の印（青の塗り）で分かるので、引用は繰り返さない
// （印を付けられなかった選択のときだけ、引用を添える）。n は付けたコメント全体の中の番号（id に使う）
export function card(t, comment, n, on) {
  // 外側の「押したら書きかけをやめる」に伝えない（伝えると、開いた直後に閉じてしまう）
  return contained(v_flex().id(`comment-${n}`).w(BOX_W).rounded(RADIUS.box).border(1).border_color(t.accent + "73").bg(t.background)
    .overflow_hidden().cursor_pointer())
    .on_click((_e, cx) => on.edit(comment, cx))
    .child(h_flex().items_center().gap(6).pl(10).pr(5).h(CARD_HEAD_H).border_b(1).border_color(t.border).text_color(t.accent)
      .child(svg("mods/annotate/comment.svg").size(13))
      .child(div().flex_1().text_size(FONT.small).font_semibold().child(isNote(comment) ? "全体へのコメント" : "コメント"))
      .child(icon(t, `comment-edit-${n}`, "edit", "書き直す", (cx) => on.edit(comment, cx)))
      .child(icon(t, `comment-x-${n}`, "close", "消す", (cx) => on.remove(comment, cx))))
    .child(v_flex().px(10).py(8).gap(6)
      .when(!isNote(comment) && comment.start === null, (e) => e.child(quoteLine(t, comment.quote)))
      .when(Boolean(comment.text), (e) => e.child(v_flex().gap(2)
        .children(comment.text.split("\n").map((line) => div().text_size(FONT.body).text_color(t.foreground).child(line || " ")))))
      .when(Boolean(comment.images?.length), (e) => e.child(h_flex().gap(6).flex_wrap()
        .children(comment.images.map((name, i) => thumb(t, name, `comment-${n}-${i}`))))));
}

// 入力欄（枠・文字の欄・「追加」ボタン・画像の置き場）。インラインと全体へのコメントで同じ形。
// header は、欄の上に添える 1 行（無ければ出さない）
export function editor(t, where, draft, header, on) {
  return v_flex().id(`${where}-box`).w_full().gap(6).p(5).rounded(RADIUS.box).border(1).border_color(t.input).bg(t.background)
    .on_drop((e, cx) => on.attach(where, e.paths, cx))
    .when(Boolean(header), (e) => e.child(header))
    .child(h_flex().gap(6).items_end()
      .child(div().id(`${where}-input`).flex_1().min_w(0).px(8).py(5).text_size(FONT.body).cursor_text()
        .child(Textarea.new(draft.field).w_full()))
      .child(button(t, `${where}-add`, draft.editing ? "保存" : "追加", (cx) => on.commit(where, cx), "outline")))
    .child(dropzone(t, where, draft.images, on));
}

// 選んだ箇所（pending）のすぐ下に出すコメント欄。外側を押すと閉じる（main.js の release）ので、ここでの押下は外へ伝えない
export function box(t, pending, draft, on) {
  // 短い返事の吹き出しは文字の幅まで縮むので、欄がつぶれないよう、札と同じ幅は確保する
  return contained(editor(t, "inline", draft, pending.start === null ? quoteLine(t, pending.quote).px(8).pt(3) : null, on)
    .min_w(BOX_W));
}

// 会話のいちばん下: 全体へのコメント（どの箇所にも付けないもの）。list は model.js の notes。
// 確定した札が並び、その下に入力欄。インラインのコメントが「選んだ箇所のすぐ下」にあるのと同じ考え方で、
// 全体へのコメントは「会話の最後」に置く。
// ここを押しても、書きかけのインラインのコメント欄は閉じない（押下を外へ伝えない）
export function overall(t, list, draft, on) {
  return contained(v_flex().w_full().mt(10).gap(8).items_start())
    .children(list.map(({ comment, n }) => card(t, comment, n, on)))
    .child(editor(t, "note", draft, null, on));
}
