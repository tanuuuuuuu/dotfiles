// ショートカットの一覧。カテゴリごとに「キー → 何が起きるか」を並べ、打った文字で絞り込める。
//
// - キーは keys.json（keys()）から読むので、割り当てを変えればそのまま表示も変わる
// - 説明とカテゴリ、keys.json に無いキー（ブラウザや各画面の中のキー）は sheet.js の表に書く
// - 並べ方: カテゴリを表の順に、いちばん短い列へ積む。列の数はダイアログの幅で決まる
// 同梱の help（app.help）を元に作り直したもの。
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { keys, shared, props, closeOverlay, theme, settings } from "herdr";
import { SHEET } from "./sheet.js";
import { keycap, sheetRows, narrow, columns } from "./entries.js";

const PROSE = "Hiragino Sans"; // 説明と見出しの書体。既定の UI 書体は日本語を持たない。キーの記号（⇧ ⌃）は既定の書体のほうが見分けやすいので、キーには使わない
const COL_MIN = 340; // 列の最小幅。これを下回らない範囲で列を増やす
const KEYS_W = 116;  // キーの欄の幅（全行で固定。説明の左端をそろえる）
const ROW = 27, HEAD = 26, GAP = 18, PAD = 20;
const STAR_GAP = 3;  // 目立たせる行が続くときの、下地どうしのすき間
const INSET = 6;     // 行の左右の余白（目立たせる行の下地が文字に貼り付かないように。見出しも同じだけ下げる）

export default class Shortcuts extends View {
  init(_props, cx) {
    this.query = "";
    this.width = 0;
    this.input = InputState.new({ placeholder: "キー・説明・カテゴリで絞り込む" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); cx.notify(); });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus()); // 開いた直後はアプリがキーボードを持ち直すので、もう一度
    this.handle = cx.focus_handle();
  }

  key(t, spec, star) {
    return div().flex_none().h(20).px(5).flex().items_center().rounded(5).border_1()
      .border_color(star ? t.accent + "99" : t.border).bg(t.surface)
      .text_size(11.5).text_color(star ? t.accent : t.foreground).child(keycap(spec));
  }

  row(t, r) {
    // 覚えたい行（sheet.js の star）は、青い下地・青いキー・太字で目立たせる。行の形は全行で同じ。
    // 下地は行より少し低くして、目立たせる行が続いても間にすき間が見えるようにする
    return h_flex().h(ROW).flex_none().items_center().child(h_flex().w_full().h(ROW - STAR_GAP).px(INSET).gap(10).items_center().rounded(6)
      .when(Boolean(r.star), (el) => el.bg(t.accent + "24"))
      .child(h_flex().w(KEYS_W).flex_none().gap(4).items_center().children(r.keys.flatMap((spec, i) => [
        ...(i ? [div().text_size(10.5).text_color(t.dim).child("/")] : []),
        this.key(t, spec, r.star),
      ])))
      .child(div().flex_1().min_w(0).truncate().font_family(PROSE).text_color(t.foreground).when(Boolean(r.star), (el) => el.font_semibold()).child(r.label)));
  }

  category(t, c) {
    return v_flex().flex_none().pb(GAP)
      .child(h_flex().h(HEAD).flex_none().px(INSET).gap(6).items_center().border_b(1).border_color(t.border)
        .child(div().font_family(PROSE).text_size(11.5).font_semibold().text_color(t.muted).child(c.cat))
        .child(div().text_size(10.5).text_color(t.dim).child(String(c.rows.length))))
      .child(v_flex().pt(4).children(c.rows.map((r) => this.row(t, r))));
  }

  render() {
    const t = theme();
    const all = sheetRows(keys(), SHEET, shared("layout"));
    const shown = narrow(all, this.query);
    const count = Math.max(1, Math.floor((this.width - PAD * 2 + GAP) / (COL_MIN + GAP)));
    const cols = columns(shown, count, (c) => HEAD + 4 + GAP + c.rows.length * ROW);
    const total = (cats) => cats.reduce((n, c) => n + c.rows.length, 0);
    return v_flex()
      .id("shortcuts")
      .track_focus(this.handle)
      .on_key_down((e) => { if (e.key === "escape") closeOverlay(props().overlay); })
      .on_size_change((size, cx) => {
        const width = size.width / (Number(settings()?.zoom) || 1); // 届くのはウィンドウの px。書く px に直す
        if (width !== this.width) { this.width = width; cx.notify(); }
      })
      .size_full().min_h(0).p(PAD).gap(14)
      .bg(t.popover).text_size(12.5)
      .child(h_flex().h(22).flex_none().gap(10).items_center()
        .child(div().font_family(PROSE).text_size(15).font_semibold().text_color(t.foreground).child("ショートカット"))
        .child(div().text_size(11.5).text_color(t.dim).child(this.query.trim() ? `${total(shown)} / ${total(all)} 件` : `${total(all)} 件`))
        .child(div().flex_1())
        .child(div().text_size(11).text_color(t.dim).child("説明は mods/shortcuts/sheet.js、キーは keys.json")))
      .child(Input.new(this.input).h(34).flex_none().px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
      .child(v_flex().id("shortcuts-list").flex_1().min_h(0).overflow_y_scrollbar()
        .when(shown.length === 0, (el) => el.child(div().py(24).text_color(t.dim).child(`「${this.query.trim()}」に当たるショートカットはありません`)))
        .child(h_flex().items_start().gap(GAP + 10)
          .children(cols.map((cats) => v_flex().flex_1().min_w(0).children(cats.map((c) => this.category(t, c)))))));
  }
}
