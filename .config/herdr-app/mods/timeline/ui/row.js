// 行の左側の部品（タイムラインの行と、注意の一覧で使う）: 題名の欄（info）、状態の印（mark）、
// 担当者の丸アイコン（faces）、開閉の三角（fold・foldAll）、期間の欄（dates）と、その日付を打つ入力欄（field）。
// どの色・印・欄の出し方にするかは model.js の stateOf が決めた state を見るだけ（ここで項目を判定しない）
import { div, svg, image } from "gpui-kit";
import { h_flex, Input } from "gpui-base";
import { period } from "../dates.js";
import {
  PROSE, FONT, DATE_W, END_W, DATE_GAP, FIELD_H, FIELD_HINT, CARET_ROOM, INFO_GAP, PROJECT_W, INDENT, FOLD_W, FOLD_H, FOLD_GAP, ARROW,
  MARK, RING, FACE, FACE_RING, FACE_LAP, FACE_MAX, FACE_MORE_GAP, WHO_W, RADIUS, colors,
} from "../look.js";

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
    .when(who.length > FACE_MAX, (el) => el.child(div().ml(FACE_MORE_GAP).text_size(FONT.tiny).text_color(t.muted).child(`+${who.length - FACE_MAX}`)));
}

// 題名の欄。印・題名・リポジトリと番号（複数のプロジェクトを出しているときは、その名前も）。
// why は注意の一覧で添える理由（「47日動きなし」など）。depth は親子の並びでの字下げの段数。
// 題名の濃さは state.title（親は控えめにし、濃い文字はタスクだけ。決めるのは model.js の stateOf）。
// row はタイムラインの行のときだけ渡す（model.js の plan の行。warn = たたんだ中に注意の対象がある）。
// そのときは、印の左に開閉の三角の場所を取り、たたんでいれば隠した件数（+3）を題名の後ろに添え、
// 番号の後ろに「担当」の列（担当者の丸アイコン）を出す（注意の一覧には出さない）。
// タイムラインの行では、題名の文字だけが押せる（押すとイシューを開く。乗せると手の形のカーソルと下線。
// 棒の場所は引いて日付を変える場所なので、行のどこを押しても開く形にはしない）。注意の一覧は、行ごと押せる（controls.js の clickable）
// ただし、子を持つ行が 1 つも無い一覧（row.nested が偽）では、三角の場所を取らない
export function info(view, t, item, state, many, why, row = null) {
  const c = colors(t);
  const depth = row?.depth ?? 0;
  return h_flex().gap(INFO_GAP).items_center().min_w(0)
    .when(depth > 0, (el) => el.child(div().w(depth * INDENT - INFO_GAP).flex_none()))
    .child(row?.nested ? h_flex().flex_none().gap(FOLD_GAP).items_center().child(fold(view, t, row)).child(mark(t, state)) : mark(t, state))
    .child(h_flex().flex_1().min_w(0).child(title(view, t, item, state, Boolean(row))))
    .when(Boolean(row) && row.kids > 0 && !row.open, (el) => el.child(div().flex_none().text_size(FONT.small).text_color(row.warn ? c.warn : t.dim).child(`+${row.hidden.length}`)))
    .when(Boolean(why), (el) => el.child(div().flex_none().font_family(PROSE).text_size(FONT.small).text_color(c.warn).child(why)))
    .when(item.pr, (el) => el.child(div().flex_none().text_size(FONT.tiny).text_color(t.dim).child("PR")))
    .child(div().flex_none().text_size(FONT.small).text_color(t.dim).child(item.ref))
    .when(Boolean(row), (el) => el.child(faces(view, t, item)))
    .when(many, (el) => el.child(div().flex_none().w(PROJECT_W).truncate().font_family(PROSE).text_size(FONT.small).text_color(t.muted).child(item.project)));
}

// 題名の文字。link が真（タイムラインの行）で、開く先があれば、押すとイシューを開く。
// 押せるのは文字の幅だけ（題名の欄の残りの空きは押せない）。長い題名は欄の幅で切る
function title(view, t, item, state, link) {
  const text = div().min_w(0).truncate().font_family(PROSE).text_color(t[state.title]).child(item.title);
  if (!link || !item.url) return text;
  return text.id(`title-${item.id}`).cursor_pointer().hover((s) => s.underline()).on_click(() => view.open(item));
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

// 見出しの三角: 全部まとめての開閉。各行の三角と同じ列に置く（置くのは chart.js の axis）。
// 全部たたんであれば「▸」で、押すと全部開く。1 つでも開いていれば「▾」で、押すと全部たたむ。
// 開閉できる行が無ければ、場所だけ空ける。parents は開閉できる行の名前の並び
export function foldAll(view, t, parents, allFolded) {
  if (!parents.length) return slot();
  return button(t, "fold-all")
    .tooltip(allFolded ? "すべて開く" : "すべて閉じる")
    .on_click((_e, cx) => view.setFolded(allFolded ? [] : parents, cx))
    .child(arrow(t, !allFolded));
}

// 「26/12/01 – 26/12/19」（dates.js の period）。出し方は state.dates（model.js の stateOf）:
//   check  入っていない日付は「？」を目立つ色で出す。期限を過ぎていれば期限を赤くする
//   quiet  開いているが自分の担当ではない親。入っている日付を薄い文字で出す。期限を過ぎていれば期限を赤くする。
//          入っていない日付は「？」にせず空ける（片方だけなら「–」は出す）
//   plain  閉じた親。入っている日付をそのまま出す（入れ忘れや期限切れとしては扱わない）
//   blank  日付が 1 つも無い、つなぎの行。空けておく
// 親（state.parent。子を持つ行）の日付は、一段薄くする（入っていない日付の「？」、期限切れの赤、閉じた親の緑は変えない）。
// 出し方ごとに違うのは、開始と期限の文字と色だけ（ends が決める）。並べ方はどれも同じ
// row はタイムラインの行（model.js の plan）。自分の担当の行（row.typable）では、日付を押すと、その日付が入力欄になる
// （View の type。開始日と期限は別々に押す）。入っていない日付の「？」も、空けてある場所も押せる。
// 開始日の場所も期限と同じ幅に取り、右に寄せる（入力欄に替わっても、「–」と期限が動かないように）
export function dates(view, t, row) {
  const { item, state } = row;
  const cell = h_flex().w(DATE_W).flex_none().gap(DATE_GAP).justify_end().text_size(FONT.medium);
  const blank = state.dates === "blank";
  if (blank && !row.typable && !row.typing) return cell;
  const none = { text: "", color: t.dim };
  const parts = blank ? { start: none, end: none } : ends(t, state, period(item));
  const slot = (which) => {
    if (row.typing?.which === which) return field(view, t, row.typing);
    const part = parts[which], text = div().text_color(part.color).child(part.text);
    const box = h_flex().w(END_W).flex_none().when(which === "start", (el) => el.justify_end());
    if (!row.typable) return box.child(text);
    const press = (el) => el.id(`date-${item.id}-${which}`).cursor_text().on_click((_e, cx) => view.type(item, which, cx));
    // 空けてある場所（束ねるだけの項目など）は、場所ごと押せる。文字があれば、文字だけ
    return part.text ? box.child(press(text)) : press(box.h(FIELD_H));
  };
  // 日付が 1 つも無い行は「–」も出さない（場所は取る。打っている間は出す）
  return cell.child(slot("start")).child(div().text_color(t.dim).when(blank && !row.typing, (el) => el.opacity(0)).child("–")).child(slot("end"));
}

// 日付を打つ入力欄（View の field。1 つを使い回す）。下線だけの枠で、日付の場所にそのまま収める。
// 打ったものが保存できない形（typing.bad）のあいだは、下線を赤くする。
// Enter は View の enter（field の submit）。欄の外を押すか Esc で、何も変えずにやめる。欄の中で押したものは、行へ通さない。
// 期限は、場所の幅いっぱいの欄（表示も左寄せなので、文字は動かない）。
// 開始日は表示が右寄せだが、入力欄の文字は左寄せにしかならないので、欄そのものを文字の幅にして右に寄せる:
// いま打ってある文字（typing.text）を見えない文字として置いて幅を決め、その上に入力欄を重ねる。
// 文字の右にはカーソルのぶん（CARET_ROOM）を足し、そのぶん欄を右へはみ出させる（文字の右端を、表示のときと同じ位置に保つ）
function field(view, t, typing) {
  const frame = (el) => el.id("date-field").h(FIELD_H).flex_none().border_b_1().border_color(typing.bad ? colors(t).error : t.accent)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_mouse_down_out((_e, cx) => view.stopTyping(cx))
    .on_key_down((e, cx) => {
      if (e.key !== "escape") return;
      cx.stop_propagation();
      view.stopTyping(cx);
    });
  const input = Input.new(view.field).size_full().text_size(FONT.medium).text_color(t.foreground);
  if (typing.which === "end") return frame(h_flex().w(END_W)).child(input);
  return h_flex().w(END_W).h(FIELD_H).flex_none().justify_end()
    .child(frame(div().relative().max_w(END_W + CARET_ROOM).mr(-CARET_ROOM))
      .child(div().pr(CARET_ROOM).opacity(0).child(typing.text || FIELD_HINT))
      .child(div().absolute().left(0).top(0).size_full().child(input)));
}

// 期間の欄の、開始と期限の { text, color }。start / end は dates.js の period の文字（無ければ null）
function ends(t, state, { start, end }) {
  const c = colors(t);
  if (state.dates === "quiet") {
    return { start: { text: start ?? "", color: t.dim }, end: { text: end ?? "", color: state.late ? c.late : t.muted } };
  }
  if (state.dates === "plain") { // 終わりの日は緑（期限切れの赤と同じく、状態を色で示す）
    return { start: { text: start ?? "", color: t.dim }, end: { text: end ?? "", color: c.done } };
  }
  return { // check
    start: { text: start ?? "？", color: !start ? c.warn : state.parent ? t.dim : t.muted },
    end: { text: end ?? "？", color: !end ? c.warn : state.late ? c.late : state.parent ? t.muted : t.foreground },
  };
}
