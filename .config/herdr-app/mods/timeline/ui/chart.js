// タイムラインの部品: 横軸の見出し（axis）、行（rows）、題名の欄（info）、状態の印（mark）、
// 担当者の丸アイコン（faces）、開閉の三角（fold・foldAll）、期間の欄（dates）、横棒（stripe）。
// どの色・印・欄の出し方にするかは model.js の stateOf が決めた state を見るだけ（ここで項目を判定しない）
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { period } from "../dates.js";
import {
  PROSE, FONT, ROW, DATE_W, END_W, CHART_GAP, INFO_PAD, INFO_GAP, PROJECT_W, INDENT, FOLD_W, FOLD_H, FOLD_GAP, ARROW,
  MARK, RING, EDGE, THIN, FACE, FACE_RING, FACE_LAP, FACE_MAX, WHO_W, BAR_INSET, SCROLL_W, AXIS_H, DAY_W, TODAY_LINE, TODAY_DOT, RADIUS, colors,
} from "../look.js";
import { clickable } from "./controls.js";

// 状態の印: 進行中は青く塗った丸、閉じた親は緑に塗った丸、まだ始めていないものは灰色の輪。
// 開いているが自分の担当ではない親は、同じ印を薄い色で出す
export function mark(t, state) {
  const c = colors(t), dot = div().w(MARK).h(MARK).rounded(MARK / 2).flex_none();
  if (state.kind === "todo") return dot.border(RING).border_color(state.away ? c.awayRing : t.dim);
  return dot.bg(state.away ? c.away(state.kind) : c[state.kind]); // doing（青）か done（緑）
}

// 「担当」の列: 担当者の丸アイコン（どの行も同じ幅を取る）。FACE_MAX 人まで少し重ねて並べ、残りは「+2」。
// 画像がまだ無い人は頭文字の丸、担当者がいなければ点線の丸。カーソルを乗せると名前を出す。
// 画像は view.avatars（avatars.js）が用意する。
// item.who が無いのは、担当者を読む前の形の控え。読み直すまで、場所だけ空ける
export function faces(view, t, item) {
  const who = item.who, wrap = h_flex().id(`who-${item.id}`).w(WHO_W).flex_none().items_center();
  if (!who) return wrap;
  if (!who.length) return wrap.tooltip("担当なし").child(div().size(FACE).rounded(FACE / 2).border(RING).border_dashed().border_color(t.dim));
  const face = (p) => {
    const path = view.avatars.path(p.login);
    return path ? image(path).size(FACE).rounded(FACE / 2)
      : div().size(FACE).rounded(FACE / 2).bg(t.raised).flex().items_center().justify_center().text_size(FONT.tiny).text_color(t.muted).child(p.login.slice(0, 1).toUpperCase());
  };
  // 丸のまわりに下地の色の縁を付けて、重なった丸の境目を出す
  const framed = (p, i) => div().flex_none().p(FACE_RING).rounded(FACE / 2 + FACE_RING).bg(t.popover).when(i > 0, (el) => el.ml(-FACE_LAP - FACE_RING * 2)).child(face(p));
  return wrap.tooltip(who.map((p) => `@${p.login}`).join("  "))
    .children(who.slice(0, FACE_MAX).map(framed))
    .when(who.length > FACE_MAX, (el) => el.child(div().ml(3).text_size(FONT.tiny).text_color(t.muted).child(`+${who.length - FACE_MAX}`)));
}

// 題名の欄。印・題名・リポジトリと番号（複数のプロジェクトを出しているときは、その名前も）。
// why は注意の一覧で添える理由（「47日動きなし」など）。depth は親子の並びでの字下げの段数。
// 親（子を持つ行）の題名は控えめにする: 自分の親と閉じた親は薄い文字、開いている担当外の親はいちばん薄い文字。
// 濃い文字は、タスク（子を持たない行）だけ
// row はタイムラインの行のときだけ渡す（model.js の plan の行。warn = たたんだ中に注意の対象がある）。
// そのときは、印の左に開閉の三角の場所を取り、たたんでいれば隠した件数（+3）を題名の後ろに添え、
// 番号の後ろに「担当」の列（担当者の丸アイコン）を出す（注意の一覧には出さない）。
// ただし、子を持つ行が 1 つも無い一覧（row.nested が偽）では、三角の場所を取らない
export function info(view, t, item, state, many, why, row = null) {
  const c = colors(t);
  const depth = row?.depth ?? 0;
  return h_flex().gap(INFO_GAP).items_center().min_w(0)
    .when(depth > 0, (el) => el.child(div().w(depth * INDENT - INFO_GAP).flex_none()))
    .child(row?.nested ? h_flex().flex_none().gap(FOLD_GAP).items_center().child(fold(view, t, row)).child(mark(t, state)) : mark(t, state))
    .child(div().flex_1().min_w(0).truncate().font_family(PROSE).text_color(state.away ? t.dim : state.outside || row?.parent ? t.muted : t.foreground).child(item.title))
    .when(Boolean(row) && row.kids > 0 && !row.open, (el) => el.child(div().flex_none().text_size(FONT.small).text_color(row.warn ? c.warn : t.dim).child(`+${row.hidden.length}`)))
    .when(Boolean(why), (el) => el.child(div().flex_none().font_family(PROSE).text_size(FONT.small).text_color(c.warn).child(why)))
    .when(item.pr, (el) => el.child(div().flex_none().text_size(FONT.tiny).text_color(t.dim).child("PR")))
    .child(div().flex_none().text_size(FONT.small).text_color(t.dim).child(item.ref))
    .when(Boolean(row), (el) => el.child(faces(view, t, item)))
    .when(many, (el) => el.child(div().flex_none().w(PROJECT_W).truncate().font_family(PROSE).text_size(FONT.small).text_color(t.muted).child(item.project)));
}

// 開閉の三角の場所と、その絵（行の三角と、見出しの三角で同じ）
const slot = () => div().w(FOLD_W).h(FOLD_H).flex_none().flex().items_center().justify_center();
const button = (t, id) => slot().id(id).rounded(RADIUS.fold).cursor_pointer().hover((s) => s.bg(t.hover));
const arrow = (t, open) => svg(open ? "mods/timeline/fold-open.svg" : "mods/timeline/fold-closed.svg").size(ARROW).text_color(t.muted);

// 開閉の三角。子を持つ行だけ押せる（子の無い行は、場所だけ空けて印の位置をそろえる）。
// 押しても行のクリック（イシューを開く）にはしない
export function fold(view, t, row) {
  if (!row.kids) return slot();
  return button(t, `fold-${row.key}`)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      view.toggleFold(row, cx);
    })
    .child(arrow(t, row.open));
}

// 見出しの三角: 全部まとめての開閉。各行の三角と同じ列に置く。
// 全部たたんであれば「▸」で、押すと全部開く。1 つでも開いていれば「▾」で、押すと全部たたむ。
// 開閉できる行が無ければ、場所だけ空ける。parents は開閉できる行の名前の並び
export function foldAll(view, t, parents, allFolded) {
  if (!parents.length) return slot();
  return button(t, "fold-all")
    .tooltip(allFolded ? "すべて開く" : "すべて閉じる")
    .on_click((_e, cx) => view.setFolded(allFolded ? [] : parents, cx))
    .child(arrow(t, !allFolded));
}

// 横軸の見出し。上の段に年月、下の段に日の数字（GitHub のロードマップと同じ形。中身は axis.js の scale）。
// 月の頭の線は見出しの中まで伸ばし、年月の文字の左に付ける。日の数字は後ろを塗って、線の上に載せる。
// 今日は文字で書かず、数字の色と、見出しの下の線に載せた点（rows が描く）で示す。休みの日の数字は薄くする。
// スクロールしても動かないよう、行の外に置く
// 左には、行の列の見出し（タイトル・担当・プロジェクト・期間）を、日の数字と同じ段に置く
export function axis(view, t, p) {
  const { box, axis: s } = p;
  const c = colors(t);
  const LINE_TOP = 2; // 月の頭の線を、見出しの上の端から少し下げて始める
  const head = (label) => div().font_family(PROSE).text_size(FONT.small).text_color(t.muted).child(label);
  return h_flex().h(AXIS_H).flex_none().border_b(1).border_color(t.input)
    .child(h_flex().w(box.left).h(AXIS_H).flex_none().items_end().pb(5)
      .child(h_flex().w(box.info).flex_none().px(INFO_PAD).gap(INFO_GAP)
        .child(p.nested // 行の頭の、開閉の三角と印のぶん（子を持つ行が 1 つも無ければ、印のぶんだけ）
          ? h_flex().flex_none().gap(FOLD_GAP).items_center().child(foldAll(view, t, p.parents, p.allFolded)).child(div().w(MARK).flex_none())
          : div().w(MARK).flex_none())
        .child(head("タイトル").flex_1().min_w(0))
        .child(head("担当").w(WHO_W).flex_none())
        .when(p.many, (el) => el.child(head("プロジェクト").w(PROJECT_W).flex_none())))
      .child(h_flex().w(DATE_W).flex_none().justify_center().child(head("期間"))))
    .child(div().relative().w(box.chart).h(AXIS_H).flex_none().overflow_hidden()
      .children(s.starts.map((x) => div().absolute().left(x).top(LINE_TOP).w(1).h(AXIS_H - LINE_TOP).bg(t.border)))
      .children(s.months.map((m) => div().absolute().left(m.x + 6).top(4).text_size(FONT.small).text_color(t.muted).child(m.label)))
      .children(s.days.map((d) => div().absolute().left(d.x - DAY_W / 2).top(23).w(DAY_W).flex().justify_center()
        .child(div().px(2).bg(t.popover).text_size(FONT.small).text_color(d.today ? c.today : d.off ? t.dim : t.muted)
          .when(d.today, (el) => el.font_semibold()).child(d.label)))));
}

// 「26/12/01 – 26/12/19」（dates.js の period）。出し方は state.dates（model.js の stateOf）:
//   check  入っていない日付は「？」を目立つ色で出す。期限を過ぎていれば期限を赤くする
//   quiet  開いているが自分の担当ではない親。入っている日付を薄い文字で出す。期限を過ぎていれば期限を赤くする。
//          入っていない日付は「？」にせず空ける（片方だけなら「–」は出す）
//   plain  閉じた親。入っている日付をそのまま出す（入れ忘れや期限切れとしては扱わない）
//   blank  日付が 1 つも無い、つなぎの行。空けておく
// parent（子を持つ行）の日付は、一段薄くする（入っていない日付の「？」、期限切れの赤、閉じた親の緑は変えない）
export function dates(t, item, state, parent = false) {
  const c = colors(t);
  const cell = h_flex().w(DATE_W).flex_none().gap(4).justify_end().text_size(FONT.medium);
  if (state.dates === "blank") return cell;
  const { start, end } = period(item);
  if (state.dates === "quiet") {
    return cell
      .child(div().text_color(t.dim).child(start ?? ""))
      .child(div().text_color(t.dim).child("–"))
      .child(div().w(END_W).text_color(state.late ? c.late : t.muted).child(end ?? ""));
  }
  if (state.dates === "plain") {
    return cell
      .child(div().text_color(t.dim).child(start ?? ""))
      .child(div().text_color(t.dim).child("–"))
      .child(div().w(END_W).text_color(c.done).child(end ?? "")); // 終わりの日は緑（期限切れの赤と同じく、状態を色で示す）
  }
  return cell
    .child(div().text_color(!start ? c.warn : parent ? t.dim : t.muted).child(start ?? "？"))
    .child(div().text_color(t.dim).child("–"))
    .child(div().w(END_W).text_color(!end ? c.warn : state.late ? c.late : parent ? t.muted : t.foreground).child(end ?? "？"));
}

// 横棒。色は state.bar（進行中は青、まだ始めていないものは灰色、期限を過ぎたものは赤、閉じた親は緑）。
// 位置は row.bar（axis.js の bar）。開始日が無いものは枠だけ。開いている担当外の親は、同じ色を下地に混ぜた薄い色で塗る。
// 縁に控えめな線を引いて輪郭を出す。表示する期間の外へ続いている側（cutLeft / cutRight）は、
// 角を丸めず、線も引かない（その先に続いていると分かるように）。
// 親（row.parent。子を持つ行）は、細い棒にする（太い棒を追えば、実際に動くタスクだけが目に入るように）。
// 細い棒は塗るだけで、縁の線は引かない。開始日が無い親は、期限の日だけの短い細い棒になる
export function stripe(t, row) {
  const c = colors(t), b = row.bar, away = row.state.away, color = away ? c.away(row.state.bar) : c[row.state.bar];
  if (row.parent) {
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

// 行（model.js の plan の rows）。期限の無い項目は、棒なしの行になる。
// 選んだ注意の種類に当たらない行は薄くする（row.faded）
export function rows(view, t, p) {
  const { box, axis: s } = p;
  const c = colors(t);
  // 背景（休みの日の帯、目盛りの線、今日の線と点）は、行と一緒にスクロールさせず、表示する場所いっぱいに敷く。
  // こうすると、行が少なくても、見出しの線のすぐ下から下の端まで途切れない
  const back = div().absolute().left(box.left).top(0).w(box.chart).h_full()
    .children(s.bands.map((b) => div().absolute().left(b.x).top(0).w(b.width).h_full().bg(c.off)))
    .children(s.lines.map((x) => div().absolute().left(x).top(0).w(1).h_full().bg(t.border)))
    .child(div().absolute().left(s.today - TODAY_LINE / 2).top(0).w(TODAY_LINE).h_full().bg(c.today));
  // スクロールする場所は、右へ SCROLL_W だけ広げる（画面の縁の空きの中へ）。行そのものの幅は変えないので、
  // スクロールバーは棒の右の外側を通り、棒には被らない
  return div().relative().flex_1().min_h(0).mr(-SCROLL_W)
    .child(back)
    // 今日の点。見出しの下の線に載せる（この箱の上にはみ出して描く）
    .child(div().absolute().left(box.left + s.today - TODAY_DOT / 2).top(-4).w(TODAY_DOT).h(TODAY_DOT).rounded(4).bg(c.today))
    .child(div().id("timeline-rows").size_full().overflow_y_scrollbar()
      .child(v_flex().w_full().pb(8).pr(SCROLL_W).children(p.rows.map((row) =>
        clickable(view, t, `row-${row.item.id}`, row.item, h_flex().h(ROW).items_center()
          .when(row.faded, (el) => el.opacity(0.3))
          .child(div().w(box.info).flex_none().px(INFO_PAD).child(info(view, t, row.item, row.state, p.many, null, row)))
          .child(dates(t, row.item, row.state, row.parent))
          .child(div().w(CHART_GAP).flex_none())
          .child(div().relative().w(box.chart).h(ROW).flex_none().overflow_hidden()
            .when(row.state.drawn, (el) => el.child(stripe(t, row)))))))));
}
