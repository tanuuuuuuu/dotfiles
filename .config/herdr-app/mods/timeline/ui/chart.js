// タイムラインの部品: 横軸の見出し（axis）、行の並び（rows）、横棒（stripe）、棒を引いて日付を変えるための掴む場所（grip）と元の位置の枠（ghost）。
// 行の左側（題名の欄・期間の欄・開閉の三角など）は row.js。
// どの色・棒の形にするかは model.js の stateOf が決めた state を見るだけ（ここで項目を判定しない）
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  PROSE, FONT, ROW, DATE_W, CHART_GAP, INFO_PAD, INFO_GAP, PROJECT_W, FOLD_GAP, MARK, RING, EDGE, THIN, WHO_W, BAR_INSET,
  FADED, SCROLL_W, ROWS_PB, AXIS_H, GRID, LABEL_PB, MONTH_LINE_TOP, MONTH_X, MONTH_TOP, DAY_TOP, DAY_W, DAY_PAD,
  TODAY_LINE, TODAY_DOT, TODAY_DOT_TOP, RADIUS, colors,
} from "../look.js";
import { hoverable } from "./controls.js";
import { info, foldAll, dates } from "./row.js";

// 横軸の見出し。上の段に年月、下の段に日の数字（GitHub のロードマップと同じ形。中身は axis.js の scale）。
// 月の頭の線は見出しの中まで伸ばし、年月の文字の左に付ける。日の数字は後ろを塗って、線の上に載せる。
// 今日は文字で書かず、数字の色と、見出しの下の線に載せた点（rows が描く）で示す。休みの日の数字は薄くする。
// スクロールしても動かないよう、行の外に置く
// 左には、行の列の見出し（タイトル・担当・プロジェクト・期間）を、日の数字と同じ段に置く
export function axis(view, t, p) {
  const { box, axis: s } = p;
  const c = colors(t);
  const head = (label) => div().font_family(PROSE).text_size(FONT.small).text_color(t.muted).child(label);
  return h_flex().h(AXIS_H).flex_none().border_b(GRID).border_color(t.input)
    .child(h_flex().w(box.left).h(AXIS_H).flex_none().items_end().pb(LABEL_PB)
      .child(h_flex().w(box.info).flex_none().px(INFO_PAD).gap(INFO_GAP)
        .child(p.nested // 行の頭の、開閉の三角と印のぶん（子を持つ行が 1 つも無ければ、印のぶんだけ）
          ? h_flex().flex_none().gap(FOLD_GAP).items_center().child(foldAll(view, t, p.parents, p.allFolded)).child(div().w(MARK).flex_none())
          : div().w(MARK).flex_none())
        .child(head("タイトル").flex_1().min_w(0))
        .child(head("担当").w(WHO_W).flex_none())
        .when(p.many, (el) => el.child(head("プロジェクト").w(PROJECT_W).flex_none())))
      .child(h_flex().w(DATE_W).flex_none().justify_center().child(head("期間"))))
    .child(div().relative().w(box.chart).h(AXIS_H).flex_none().overflow_hidden()
      .children(s.starts.map((x) => div().absolute().left(x).top(MONTH_LINE_TOP).w(GRID).h(AXIS_H - MONTH_LINE_TOP).bg(t.border)))
      .children(s.months.map((m) => div().absolute().left(m.x + MONTH_X).top(MONTH_TOP).text_size(FONT.small).text_color(t.muted).child(m.label)))
      .children(s.days.map((d) => div().absolute().left(d.x - DAY_W / 2).top(DAY_TOP).w(DAY_W).flex().justify_center()
        .child(div().px(DAY_PAD).bg(t.popover).text_size(FONT.small).text_color(d.today ? c.today : d.off ? t.dim : t.muted)
          .when(d.today, (el) => el.font_semibold()).child(d.label)))));
}

// 横棒。色は state.bar（進行中は青、まだ始めていないものは灰色、期限を過ぎたものは赤、閉じた親は緑）。
// row は { state, bar }（タイムラインの行か、たたんだ親に重ねるタスク）。位置は row.bar（axis.js の bar）。開始日が無いものは枠だけ。開いている担当外の親は、同じ色を下地に混ぜた薄い色で塗る。
// 縁に控えめな線を引いて輪郭を出す。表示する期間の外へ続いている側（cutLeft / cutRight）は、
// 角を丸めず、線も引かない（その先に続いていると分かるように）。
// 形は state.shape: 親（子を持つ行）は細い棒（thin）、タスクは太い棒（thick）。
// 細い棒は塗るだけで、縁の線は引かない。開始日が無い親は、期限の日だけの短い細い棒になる
export function stripe(t, row) {
  const c = colors(t), b = row.bar, away = row.state.away, color = away ? c.away(row.state.bar) : c[row.state.bar];
  if (row.state.shape === "thin") {
    return div().absolute().left(b.left).top((ROW - THIN) / 2).w(b.width).h(THIN).bg(color)
      .when(!b.cutLeft, (el) => el.rounded_l(RADIUS.thin))
      .when(!b.cutRight, (el) => el.rounded_r(RADIUS.thin));
  }
  const line = b.noStart ? RING : EDGE; // 枠だけの棒は、枠そのものが棒なので太く、棒の色で引く
  return div().absolute().left(b.left).top(BAR_INSET).w(b.width).h(ROW - BAR_INSET * 2)
    .border_t(line).border_b(line).border_color(b.noStart ? color : away ? c.awayEdge : c.edge)
    .when(!b.cutLeft, (el) => el.rounded_l(RADIUS.bar).border_l(line))
    .when(!b.cutRight, (el) => el.rounded_r(RADIUS.bar).border_r(line))
    .when(!b.noStart, (el) => el.bg(color));
}

// 棒の掴む場所（透明。row.grips の 1 つ。どこが掴めるかは model.js の plan と edit.js が決める）。行の高さいっぱいに取る。
// 押すと View の grab。端は左右に引く形、中は掴む形、棒の無い行（create）は十字のカーソルにする。
// 押すだけでは何も変わらない（PULL_MIN より動かして初めて、引いたことになる）。
// ax は横軸（{ per, from, to }: 1 日の幅と、表示する期間）。at は押した位置（棒を描く場所の左からの px）:
// 届く位置と部品の大きさは同じ単位なので、その割合から出す（ズームに左右されない）
function grip(view, row, g, ax) {
  const el = div().id(`grip-${row.item.id}-${g.what}`).absolute().left(g.left).top(0).w(g.width).h(ROW)
    .on_mouse_down("left", (e) => {
      const at = e.local_position && e.bounds?.width ? g.left + (e.local_position.x / e.bounds.width) * g.width : null;
      view.grab(row.item, g.what, ax, e, at);
    });
  return g.what === "move" ? el.cursor_grab() : g.what === "create" ? el.cursor_crosshair() : el.cursor_ew_resize();
}

// 棒を引いている間だけ出す、元の位置の点線の枠（b は axis.js の bar）
const ghost = (t, b) => div().absolute().left(b.left).top(BAR_INSET).w(b.width).h(ROW - BAR_INSET * 2)
  .rounded(RADIUS.bar).border(EDGE).border_dashed().border_color(colors(t).ghost);

// 行の並び（model.js の plan の rows）。期限の無い項目は、棒なしの行になる。
// たたんだ親の行には、親の細い棒の上に、中のタスクの棒（row.rollup）を重ねて出す。
// 選んだ注意の種類に当たらない行は薄くする（row.faded）
export function rows(view, t, p) {
  const { box, axis: s } = p;
  const c = colors(t), ax = { per: s.per, from: p.range.from, to: p.range.to };
  // 背景（休みの日の帯、目盛りの線、今日の線と点）は、行と一緒にスクロールさせず、表示する場所いっぱいに敷く。
  // こうすると、行が少なくても、見出しの線のすぐ下から下の端まで途切れない
  const back = div().absolute().left(box.left).top(0).w(box.chart).h_full()
    .children(s.bands.map((b) => div().absolute().left(b.x).top(0).w(b.width).h_full().bg(c.off)))
    .children(s.lines.map((x) => div().absolute().left(x).top(0).w(GRID).h_full().bg(t.border)))
    .child(div().absolute().left(s.today - TODAY_LINE / 2).top(0).w(TODAY_LINE).h_full().bg(c.today));
  // スクロールする場所は、右へ SCROLL_W だけ広げる（画面の縁の空きの中へ）。行そのものの幅は変えないので、
  // スクロールバーは棒の右の外側を通り、棒には被らない
  return div().relative().flex_1().min_h(0).mr(-SCROLL_W)
    .child(back)
    // 今日の点。見出しの下の線に載せる（この箱の上にはみ出して描く）
    .child(div().absolute().left(box.left + s.today - TODAY_DOT / 2).top(TODAY_DOT_TOP).w(TODAY_DOT).h(TODAY_DOT).rounded(RADIUS.today).bg(c.today))
    .child(div().id("timeline-rows").size_full().overflow_y_scrollbar()
      .child(v_flex().w_full().pb(ROWS_PB).pr(SCROLL_W).children(p.rows.map((row) =>
        hoverable(t, `row-${row.item.id}`, h_flex().h(ROW).items_center()
          .when(row.faded, (el) => el.opacity(FADED))
          .child(div().w(box.info).flex_none().px(INFO_PAD).child(info(view, t, row.item, row.state, p.many, null, row)))
          .child(dates(view, t, row))
          .child(div().w(CHART_GAP).flex_none())
          .child(div().relative().w(box.chart).h(ROW).flex_none().overflow_hidden()
            .when(Boolean(row.ghost), (el) => el.child(ghost(t, row.ghost)))
            .when(row.state.drawn, (el) => el.child(stripe(t, row)))
            .children(row.rollup.map((task) => stripe(t, task)))
            .children(row.grips.map((g) => grip(view, row, g, ax)))))))));
}
