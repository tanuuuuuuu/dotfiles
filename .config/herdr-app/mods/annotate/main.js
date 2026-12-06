// エージェントの発言の「ここ」にコメントを付け、まとめて送る全体表示。
//
// 短い返事（「それで」「ここは緑に」）は、どの箇所への返事かが伝わりにくい。
// この画面では会話をスクロールして、気になった箇所をドラッグで選び、その場でコメントを書く。
// 「まとめて送信」を押すと、選んだ箇所の引用とコメントを 1 通にして、そのターミナルのエージェントに送る。
//
//   会話の中身: transcript.py が Claude Code の記録から取り出す（開いたときのターミナルのセッション）
//   送る文章  : compose.js が組み立てる（引用 → コメント、を空行で区切る）
//   送り方    : hc send（ターミナルに貼って Enter を押す）
//
// 書きかけのコメントはセッションごとに覚えておくので、閉じても消えない。送ったら消える。
import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextView, InputState, Input, ScrollHandle } from "gpui-base";
import { theme, appHome, exec, hc, focused, props, closeOverlay, checking, nextCommand } from "herdr";
import { compose } from "./compose.js";

const SCRIPT = () => `${appHome()}/mods/annotate/transcript.py`;
const PAGE = 80;        // 最初に読む発言の数。「前を読む」でこの数ずつ増やす
const TEXT_W = 820;     // 文章の幅の上限。広げすぎると 1 行が長くなって読みにくい
const store = (session) => `comments:${session}`;

export default class Annotate extends View {
  init(given, cx) {
    const at = focused();
    this.terminal = given?.terminal ?? at?.terminal ?? null; // 送り先（開いたときに見ていたターミナル）
    this.cwd = given?.cwd ?? at?.cwd ?? null;
    this.limit = PAGE;
    this.items = [];      // 画面に出す発言
    this.total = 0;       // 記録にある発言の数
    this.session = null;
    this.comments = [];   // 付けたコメント
    this.pending = null;  // いま選んでいる箇所（コメントを書く前）
    this.loaded = false;
    this.error = null;
    this.sending = false;
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "この箇所へのコメント（Enter で追加）" });
    this.input.on("submit", (_e, cx) => this.add(cx));
    this.toBottom = false; // 開いた直後、いちばん新しい発言の位置まで送っている最中
    if (checking()) return;
    this.load(cx, true);
    // 開いたときは、いちばん新しい発言が見える位置から始める。
    // 文章の高さは描いてみるまで決まらず、描くたびに全体の高さが伸びるので、1 回の指示では途中で止まる。
    // 「端にいる」状態が続く（もう伸びない）まで繰り返してからやめる。人がスクロールしたときも、そこでやめる
    let tries = 0, steady = 0;
    cx.timer.every(120, (cx) => {
      if (!this.toBottom) { tries = 0; steady = 0; return; }
      const y = this.scroll.offset().y, view = this.scroll.viewport_size().height, all = this.scroll.content_size().height;
      steady = view > 0 && y + view >= all - 1 ? steady + 1 : 0;
      if (steady >= 5 || ++tries > 40) { this.toBottom = false; return; }
      this.scroll.scroll_to_item(this.items.length + 1);
      cx.notify();
    });
    // キーに割り当てられる命令: annotate.send（まとめて送信）、annotate.clear（すべて消す）
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "send") this.send(cx);
        if (command === "clear") this.clear(cx);
      }
    });
  }

  load(cx, toBottom) {
    if (!this.terminal) { this.loaded = true; this.error = "ターミナルを選んでから開いてください"; return; }
    cx.spawn(async (cx) => {
      try {
        const args = [SCRIPT(), "--terminal", this.terminal, "--limit", String(this.limit)];
        if (this.cwd) args.push("--cwd", this.cwd);
        const r = await exec("python3", args, { timeout: 15000 });
        if (r.code !== 0) throw new Error(r.stderr.trim() || `transcript.py が失敗しました（${r.code}）`);
        const data = JSON.parse(r.stdout);
        if (data.session !== this.session) {
          this.session = data.session;
          this.comments = this.saved();
        }
        this.items = data.items;
        this.total = data.total;
        this.error = null;
        if (toBottom && this.items.length) this.toBottom = true;
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.loaded = true;
      cx.notify();
    });
  }

  saved() {
    try {
      const v = JSON.parse(localStorage.getItem(store(this.session)) ?? "[]");
      return Array.isArray(v) ? v : [];
    } catch { return []; }
  }
  save() { if (this.session) localStorage.setItem(store(this.session), JSON.stringify(this.comments)); }

  // 文章の中でドラッグし終えたとき。選択が外れたとき（null）は何もしない:
  // コメント欄に移ると選択の見た目は消えるが、選んだ箇所は覚えておきたい。
  // 選んだ箇所が元の文章のどこに当たるか分からない場合（range が無い）も、引用の文字だけでコメントできる。
  // そのときは文章の中に印を付けられないので、start / end は null にしておく
  select(item, selection, cx) {
    if (!selection?.text?.trim()) return;
    const { start = null, end = null } = selection.range ?? {};
    this.pending = { item: item.id, start, end, quote: selection.text };
    this.input.set_value("");
    this.input.focus();
    cx.notify();
  }

  add(cx) {
    const text = this.input.value().trim();
    if (!this.pending || !text) return;
    this.comments.push({ ...this.pending, text });
    this.save();
    this.cancel(cx);
  }

  cancel(cx) {
    this.pending = null;
    this.input.set_value("");
    this.input.blur();
    cx.notify();
  }

  clear(cx) {
    this.comments = [];
    this.save();
    cx.notify();
  }

  remove(comment, cx) {
    this.comments = this.comments.filter((c) => c !== comment);
    this.save();
    cx.notify();
  }

  send(cx) {
    if (!this.comments.length || this.sending) return;
    const text = compose(this.comments, this.items.map((i) => i.id));
    this.sending = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["send", this.terminal, text]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || "送信に失敗しました");
        this.comments = [];
        this.save();
        this.sending = false;
        const overlay = props()?.overlay;
        if (overlay) closeOverlay(overlay);
      } catch (e) {
        this.sending = false;
        this.error = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  button(t, id, label, on, strong) {
    return div().id(id).px(12).h(28).flex().items_center().rounded(6).text_size(12).cursor_pointer()
      .when(strong, (e) => e.bg(t.solid).text_color(t.solid_foreground).font_semibold())
      .when(!strong, (e) => e.border(1).border_color(t.border).text_color(t.muted).hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => on(cx)).child(label);
  }

  // 付けたコメント 1 件。左の線の色は、文章の中の印と同じ
  card(t, comment, n) {
    return h_flex().id(`comment-${n}`).w(TEXT_W).gap(10).px(10).py(7).rounded(6).bg(t.raised)
      .child(div().w(3).h_full().flex_none().rounded(2).bg(t.ansi3))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(11).text_color(t.dim).truncate().child(comment.quote.replace(/\s+/g, " ")))
        .child(div().text_size(13).text_color(t.foreground).child(comment.text)))
      .child(div().id(`comment-x-${n}`).px(6).text_size(13).text_color(t.dim).cursor_pointer()
        .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.remove(comment, cx)).child("×"));
  }

  // 選んだ箇所の下に出すコメント欄
  box(t) {
    return v_flex().w(TEXT_W).gap(6).px(10).py(8).rounded(6).border(1).border_color(t.accent).bg(t.background)
      .child(div().text_size(11).text_color(t.dim).truncate().child(this.pending.quote.replace(/\s+/g, " ")))
      .child(h_flex().gap(8).items_center()
        .child(div().id("comment-input").flex_1().min_w(0).h(30).px(8).flex().items_center().rounded(6)
          .border(1).border_color(t.input).text_size(13).cursor_text().child(Input.new(this.input).w_full()))
        .child(this.button(t, "comment-cancel", "やめる", (cx) => this.cancel(cx)))
        .child(this.button(t, "comment-add", "追加", (cx) => this.add(cx), true)));
  }

  item(t, item) {
    if (item.role === "user") {
      // 自分の発言は、会話のどのあたりかを知る目印として薄く出す（コメントは付けない）
      return div().w(TEXT_W).px(10).py(6).rounded(6).bg(t.raised).text_size(12).text_color(t.muted)
        .child(`› ${item.text}`);
    }
    const mine = this.comments.filter((c) => c.item === item.id);
    let text = TextView.markdown(`text-${item.id}`, item.text).selectable(true)
      .on_selection_change((selection, cx) => this.select(item, selection, cx));
    for (const c of mine) if (c.start !== null) text = text.highlight_range(c.start, c.end, t.ansi3 + "40");
    const pending = this.pending?.item === item.id ? this.pending : null;
    if (pending && pending.start !== null) text = text.highlight_range(pending.start, pending.end, t.accent + "55");
    return v_flex().gap(8)
      .child(div().w(TEXT_W).text_size(13).text_color(t.foreground).child(text))
      .children(mine.map((c) => this.card(t, c, this.comments.indexOf(c))))
      .when(Boolean(pending), (e) => e.child(this.box(t)));
  }

  message(t, title, body) {
    return v_flex().flex_1().items_center().justify_center().gap(8)
      .child(div().text_size(15).font_semibold().child(title))
      .child(div().text_size(12).text_color(t.muted).child(body));
  }

  render(_cx) {
    const t = theme();
    const root = v_flex().id("annotate").size_full().min_h(0).bg(t.popover).text_color(t.foreground);
    if (!this.loaded) return root;
    if (!this.items.length) {
      return root.child(this.message(t, this.error ? "会話を読めませんでした" : "会話がまだありません",
        this.error ?? "エージェントが返事をすると、ここに出ます"));
    }
    const more = this.total > this.items.length;
    const count = this.comments.length;
    return root
      .child(h_flex().flex_none().items_center().gap(12).px(20).h(48).border_b(1).border_color(t.border)
        .child(div().text_size(15).font_semibold().child("コメントを付ける"))
        .child(div().text_size(12).text_color(t.muted).child("文章をドラッグで選ぶと、その箇所にコメントを書けます"))
        .child(div().flex_1())
        .child(this.button(t, "reload", "読み直す", (cx) => this.load(cx, false))))
      // 上から順に: 「前を読む」、発言…、下の余白。scroll_to_item はこの並びの番号で位置を決める
      .child(v_flex().id("annotate-scroll").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .on_scroll_wheel(() => { this.toBottom = false; })
        .px(24).py(16).gap(14)
        .child(more
          ? this.button(t, "more", `前の発言を読む（残り ${this.total - this.items.length}）`,
            (cx) => { this.limit += PAGE; this.load(cx, false); })
          : div().h(1))
        .children(this.items.map((i) => this.item(t, i)))
        .child(div().h(8)))
      .child(h_flex().flex_none().items_center().gap(10).px(20).h(52).border_t(1).border_color(t.border)
        .child(div().text_size(12).text_color(this.error ? t.blocked : t.muted)
          .child(this.error ?? (count ? `コメント ${count} 件` : "まだコメントはありません")))
        .child(div().flex_1())
        .when(count > 0, (e) => e
          .child(this.button(t, "clear", "すべて消す", (cx) => this.clear(cx)))
          .child(this.button(t, "send", this.sending ? "送信中…" : `まとめて送信（${count}）`, (cx) => this.send(cx), true))));
  }
}
