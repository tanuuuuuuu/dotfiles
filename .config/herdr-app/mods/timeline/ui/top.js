// 画面の上の部品: 題名・モードの切り替え・プロジェクトの絞り込み（header）、右上の更新（refresh）、表示する期間の行（toolbar）、
// 読めなかったプロジェクトの知らせ（failures）、日付を保存できなかったときの知らせ（note）。
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { today } from "../dates.js";
import { label } from "../projects.js";
import { RANGES } from "../model.js";
import { PROSE, FONT, PAD, HEAD_H, HEAD_GAP, CORNER, NOTE_H, NOTE_TITLE_W, RADIUS, colors } from "../look.js";
import { group, toggle, caption } from "./controls.js";

// 題名の右に、モードの切り替え（プロジェクト / レビュー。Tab キーでも替わる）。
// プロジェクトのモードでは、その右に、プロジェクトの絞り込みを置く（設定を読むまで・読めなかったときは出さない）
export function header(view, t) {
  const mode = (key, name) => toggle(t, `mode-${key}`, name, view.mode === key, (cx) => view.setMode(key, cx)).tooltip("Tab で切り替え");
  // 出せるプロジェクトが複数あるときだけ、絞り込みのボタンにする。1 つなら名前を出すだけ
  const pick = (key, name, only) => toggle(t, `only-${key}`, name, view.only === only, (cx) => view.narrow(only, cx));
  const names = () => (view.projects.length > 1
    ? group(t, [pick("all", "すべて", null), ...view.projects.map((p, i) => pick(i, label(p), p.name))])
    : div().flex_none().font_family(PROSE).text_size(FONT.label).text_color(t.muted).child(label(view.projects[0])));
  return h_flex().flex_none().items_center().gap(12).h(HEAD_H)
    .child(div().font_family(PROSE).text_size(FONT.title).font_semibold().child("GitHub"))
    .child(group(t, [mode("projects", "プロジェクト"), mode("reviews", "レビュー")]))
    .when(view.mode === "projects" && Boolean(view.projects?.length), (el) => el.child(names()));
}

// 更新のボタンと、いつの時点のデータか。画面の右上の角に、上と右の空きが同じになるよう置く（題名の行には入れない）。
// 枠のない印だけが押せて、その右に日時を薄い文字で添える。読んでいる間は印が回るだけで、文字は変えない。
// 出すのは、いまのモードの分（status は View の status: { busy, at }）
export function refresh(view, t, status) {
  const busy = status.busy;
  const read = status.at ? new Date(status.at) : null;
  const two = (n) => String(n).padStart(2, "0");
  const when = read ? `${today(read).replaceAll("-", "/")} ${two(read.getHours())}:${two(read.getMinutes())} 時点` : "読み込み中";
  const BOX = 26, TEXT = FONT.small, ICON = 13;
  // 文字は印の箱（BOX）の中央にあるので、箱を少し上へずらして、文字の上の空きを右の空き（CORNER）にそろえる
  return h_flex().absolute().right(CORNER).top(CORNER - (BOX - TEXT) / 2).gap(4).items_center()
    .child(div().id("reload").w(BOX).h(BOX).flex().items_center().justify_center().rounded(RADIUS.button).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip("GitHub から読み直す（R）").on_click((_e, cx) => view.reload(cx))
      .child(busy ? svg("mods/workspace-chrome/spinner.svg").size(ICON).text_color(t.muted).spin(900) : svg("mods/timeline/refresh.svg").size(ICON).text_color(t.muted)))
    .child(div().font_family(PROSE).text_size(TEXT).text_color(t.dim).child(when));
}

// タイムラインに表示する期間を選ぶ行。注意の一覧の下、タイムラインのすぐ上の右側（日付の見出しの上）に置く
export function toolbar(view, t) {
  return h_flex().h(HEAD_H).flex_none().gap(HEAD_GAP).items_center().justify_end()
    .child(caption(t, "表示する期間"))
    .child(group(t, RANGES.map(([months, name]) =>
      toggle(t, `range-${months}`, name, view.months === months, (cx) => view.setRange(months, cx)))));
}

// 読めなかったプロジェクトごとの知らせ（model.js の plan の failed）
export function failures(t, failed) {
  return failed.map((f) => div().flex_none().font_family(PROSE).text_size(FONT.label).text_color(colors(t).error)
    .child(`${f.name} を読めませんでした: ${f.error}`));
}

// 保存できなかったときの知らせ（view.note: { title, text, error }）。元に戻したことと、その理由を、
// 画面の下の中央に重ねて出す（ほかのものを動かさない）。
// 押すと消える（次に日付を変えたときも消える）。知らせの上で押したものは、下にある行へ通さない
export function note(view, t) {
  const n = view.note, c = colors(t);
  return h_flex().absolute().left(0).right(0).bottom(PAD).justify_center()
    .child(h_flex().id("note").h(NOTE_H).px(12).gap(8).items_center().rounded(RADIUS.group).bg(t.raised).border_1().border_color(t.input).cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        view.dismiss(cx);
      })
      .child(div().max_w(NOTE_TITLE_W).truncate().font_family(PROSE).text_size(FONT.medium).child(n.title))
      .child(div().flex_none().text_size(FONT.medium).text_color(t.muted).child(n.text))
      .child(div().max_w(NOTE_TITLE_W * 2).truncate().font_family(PROSE).text_size(FONT.medium).text_color(c.error).child(`を保存できませんでした（元に戻しました）: ${n.error}`)));
}
