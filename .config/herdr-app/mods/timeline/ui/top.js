// 画面の上の部品: 題名とプロジェクトの絞り込み（header）、右上の更新（refresh）、並び替えと表示する期間の行（toolbar）、
// 並び替えに足す項目の一覧（sortMenu）、読めなかったプロジェクトの知らせ（failures）。
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { today } from "../dates.js";
import { label } from "../projects.js";
import { RANGES } from "../model.js";
import { SORTS, flipped, removed, unused } from "../sort.js";
import { PROSE, FONT, HEAD_H, HEAD_GAP, CORNER, RADIUS, MENU_ROW, MENU_PAD, colors } from "../look.js";
import { group, option, toggle, caption } from "./controls.js";

export function header(view, t) {
  // 出せるプロジェクトが複数あるときだけ、絞り込みのボタンにする。1 つなら名前を出すだけ
  const pick = (key, name, only) => toggle(t, `only-${key}`, name, view.only === only, (cx) => view.narrow(only, cx));
  const names = view.projects.length > 1
    ? group(t, [pick("all", "すべて", null), ...view.projects.map((p, i) => pick(i, label(p), p.name))])
    : div().flex_none().font_family(PROSE).text_size(FONT.label).text_color(t.muted).child(label(view.projects[0]));
  return h_flex().flex_none().items_center().gap(12).h(HEAD_H)
    .child(div().font_family(PROSE).text_size(FONT.title).font_semibold().child("GitHub プロジェクト"))
    .child(names);
}

// 更新のボタンと、いつの時点のデータか。画面の右上の角に、上と右の空きが同じになるよう置く（題名の行には入れない）。
// 枠のない印だけが押せて、その右に日時を薄い文字で添える。読んでいる間は印が回るだけで、文字は変えない
export function refresh(view, t) {
  const busy = view.loading.size > 0;
  const stamps = Object.values(view.at);
  const read = stamps.length ? new Date(Math.min(...stamps)) : null;
  const two = (n) => String(n).padStart(2, "0");
  const when = read ? `${today(read).replaceAll("-", "/")} ${two(read.getHours())}:${two(read.getMinutes())} 時点` : "読み込み中";
  const BOX = 26, TEXT = FONT.small, ICON = 13;
  // 文字は印の箱（BOX）の中央にあるので、箱を少し上へずらして、文字の上の空きを右の空き（CORNER）にそろえる
  return h_flex().absolute().right(CORNER).top(CORNER - (BOX - TEXT) / 2).gap(4).items_center()
    .child(div().id("reload").w(BOX).h(BOX).flex().items_center().justify_center().rounded(RADIUS.button).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip("GitHub から読み直す").on_click((_e, cx) => view.reload(cx))
      .child(busy ? svg("mods/workspace-chrome/spinner.svg").size(ICON).text_color(t.muted).spin(900) : svg("mods/timeline/refresh.svg").size(ICON).text_color(t.muted)))
    .child(div().font_family(PROSE).text_size(TEXT).text_color(t.dim).child(when));
}

// 並び替えの札の組。札は左から優先の順（同じ値どうしを、右の札の項目で比べる）。
// 札を押すと逆順（↑ は早い順、↓ はその逆。意味は乗せると出る）、× で外す。
// 「＋ 項目を足す」は、まだ選んでいない項目の一覧を、そのすぐ下に開く（足せるものが無ければ出さない）。
// many は、複数のプロジェクトを混ぜて出しているか（プロジェクトで並べられるのは、そのときだけ）
export function sorter(view, t, many) {
  const text = (s, color) => div().font_family(PROSE).text_size(FONT.medium).text_color(color).child(s);
  const tags = view.sort.map((s) => {
    const f = SORTS.find((x) => x.key === s.key);
    return option(t, `sort-${s.key}`, true, (cx) => view.setSort(flipped(view.sort, s.key), cx), [
      text(f.label, t.foreground),
      div().text_size(FONT.small).text_color(t.foreground).child(s.desc ? "↓" : "↑"),
      div().id(`sort-x-${s.key}`).text_size(FONT.small).text_color(t.dim).hover((el) => el.text_color(t.foreground)).child("×")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); view.setSort(removed(view.sort, s.key), cx); }),
    ]).tooltip(`${s.desc ? f.down : f.up}（押すと逆順）`);
  });
  const more = unused(view.sort, many).length > 0;
  return group(t, [
    ...tags,
    ...(more ? [option(t, "sort-add", false, () => view.openSortMenu(many), [text("＋ 項目を足す", t.dim)])
      .on_mouse_down("left", (e) => { view.press = e; })] : []), // 一覧を開く場所を知るために、押した場所を控える
  ]);
}

// 「＋ 項目を足す」で開く一覧（この mod 自身を、小さな一覧として開いたときの中身）。押すと、その項目を足して閉じる
export function sortMenu(view, t) {
  return v_flex().id("sort-menu").size_full().p(MENU_PAD).bg(t.popover).text_color(t.foreground).font_family(PROSE).text_size(FONT.body)
    .children(view.menu.keys.map((key) => h_flex().id(`sort-pick-${key}`).h(MENU_ROW).flex_none().px(8).items_center().rounded(RADIUS.button)
      .cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => view.pickSort(key))
      .child(SORTS.find((f) => f.key === key)?.label ?? key)));
}

// タイムラインのすぐ上の行（日付の見出しの上）。右に寄せて、並び替え、表示する期間の順に置く
// （表示する期間をいちばん右にする: 札が増えても、期間のボタンの場所が動かないように）
export function toolbar(view, t, many) {
  return h_flex().h(HEAD_H).flex_none().gap(HEAD_GAP).items_center().justify_end()
    .child(caption(t, "並び替え"))
    .child(sorter(view, t, many))
    .child(div().w(HEAD_GAP).flex_none()) // 2 つの組の間を、組の中より広く空ける
    .child(caption(t, "表示する期間"))
    .child(group(t, RANGES.map(([months, name]) =>
      toggle(t, `range-${months}`, name, view.months === months, (cx) => view.setRange(months, cx)))));
}

// 読めなかったプロジェクトごとの知らせ（model.js の plan の failed）
export function failures(t, failed) {
  return failed.map((f) => div().flex_none().font_family(PROSE).text_size(FONT.label).text_color(colors(t).error)
    .child(`${f.name} を読めませんでした: ${f.error}`));
}
