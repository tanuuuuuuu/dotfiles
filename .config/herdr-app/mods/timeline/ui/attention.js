// 「注意」の部品: 種類を選ぶボタンの並び（chips）と、選んだ種類の一覧（listing）。
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { PROSE, FONT, ROW, GAP, HEAD_H, HEAD_GAP, INFO_PAD, colors } from "../look.js";
import { group, option, caption, clickable } from "./controls.js";
import { info } from "./chart.js";

// 注意の種類を選ぶボタンの並び。件数が 0 の種類も同じ場所に出す（並びを動かさない）。
// 押すと、下のタイムラインで当たらない行を薄くする（同じボタンをもう一度押すと、やめる。View の choose）
export function chips(view, t, all, picked) {
  const c = colors(t);
  const chip = (k) => {
    const on = k.key === picked.key, n = k.hits.length;
    return option(t, `check-${k.key}`, on, (cx) => view.choose(k.key, cx), [
      div().font_family(PROSE).text_size(FONT.label).text_color(on ? t.foreground : t.muted).child(k.label),
      div().text_size(FONT.medium).font_semibold().text_color(!n ? t.dim : k.key === "late" ? c.late : c.warn).child(String(n))]);
  };
  return h_flex().h(HEAD_H).flex_none().gap(HEAD_GAP).items_center()
    .child(caption(t, "注意"))
    .child(group(t, all.map(chip)))
    .child(div().min_w(0).truncate().font_family(PROSE).text_size(FONT.small).text_color(t.dim).child(picked.note));
}

// 選んだ種類の一覧。列の分け方と高さ（行数）は model.js の plan が決める（columns・listRows）。
// 高さは「いちばん多い種類」に合わせてあるので、種類を切り替えても下のタイムラインは動かない
export function listing(view, t, p) {
  return div().id("timeline-checks").flex_none().h(p.listRows * ROW).mb(10).overflow_y_scrollbar()
    .when(!p.picked.hits.length, (el) => el.child(div().h(ROW).px(INFO_PAD).flex().items_center().font_family(PROSE).text_color(t.dim).child("当てはまる項目はありません")))
    .when(p.picked.hits.length > 0, (el) => el.child(h_flex().items_start().gap(GAP * 2)
      .children(p.columns.map((col) => v_flex().flex_1().min_w(0).children(col.map(({ item, why, state }) =>
        clickable(view, t, `check-row-${item.id}`, item, h_flex().h(ROW).px(INFO_PAD).items_center().child(info(view, t, item, state, p.many, why).flex_1())),
      ))))));
}
