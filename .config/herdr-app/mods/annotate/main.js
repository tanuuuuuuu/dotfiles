// エージェントの発言の「ここ」にコメントを付け、まとめて送る全体表示。
//
// 短い返事（「それで」「ここは緑に」）は、どの箇所への返事かが伝わりにくい。
// この画面では会話をスクロールして、気になった箇所をドラッグで選び、その場でコメントを書く。
// 「まとめて送信」を押すと、選んだ箇所の引用とコメントを 1 通にして、そのターミナルのエージェントに送る。
//
//   会話の中身: transcript.py が Claude Code の記録から取り出す（開いたときのターミナルのセッション）
//   差し込む位置: split.js が、選んだ箇所のすぐ下（段落や項目の切れ目）を決める
//   送る文章  : compose.js が組み立てる（引用 → コメント → 画像の場所、を空行で区切る）
//   送り方    : hc send（ターミナルに貼って Enter を押す）
//
// 会話は開いている間、自動で取り込む（数秒ごとに記録を読み直し、変わっていれば描き直す）。
// 会話のいちばん下には、どの箇所にも付けない「全体へのコメント」を書ける。インラインのコメントと同じく Enter で
// 確定して札になり、押すと書き直せる。引用なしで、送る文章の最後に付く。
// 送信は「まとめて送信」ボタンか Cmd+Enter（欄で打っている最中でも、欄の外でも効く。書きかけも含めて送る）。
// コメント欄: Enter で追加、Shift+Enter で改行。画像は、欄の中の点線の置き場にドロップするか、置き場を押して選ぶ（貼り付けでも付く）。
// 付けたコメントは、押すと書き直せる。書きかけはセッションごとに覚えておくので、閉じても消えない。送ったら消える。
//
// ファイルの分け方: この main.js は View 本体（状態・会話の読み込み・操作・render での組み立て）。
// 計算は model.js（会話の目印・欄の文字・コメントの出し入れ・返事を描く並び・吹き出しと表の幅）と、
// その下の split.js / compose.js（どれも node --test で試せる）。
// 書体・文字の大きさ・寸法は look.js、覚えておく値は store.js、画像の置き場は images.js、画面の部品は ui/ の下
// （controls = 汎用のボタンなど、comment = 札・入力欄・画像の置き場、talk = 発言と返事の吹き出し・文章・表、
// frame = 上の題名の行と下に固定する行）。部品は View を受け取らず、押したときに呼ぶ関数を actions で受け取る。
// 見本のデータ（herdr-app check 用）は sample.js。
import { View, div } from "gpui-kit";
import { v_flex, TextareaState, ScrollHandle } from "gpui-base";
import { theme, appHome, exec, hc, focused, props, closeOverlay, checking, nextCommand, pickFiles, window as appWindow } from "herdr";
import { compose, isNote } from "./compose.js";
import { shownOf, typed, drafted, committed, removed, blocks, notes, tailed, follows } from "./model.js";
import { store } from "./store.js";
import { imagePath, copyIn, fromClipboard } from "./images.js";
import { PAGE_PAD, TALK_GAP } from "./look.js";
import { SAMPLE } from "./sample.js";
import { button, message } from "./ui/controls.js";
import { overall } from "./ui/comment.js";
import { mine, reply } from "./ui/talk.js";
import { header, footer } from "./ui/frame.js";

const SCRIPT = () => `${appHome()}/mods/annotate/transcript.py`;
const PAGE = 80;        // 最初に読む発言の数。「前を読む」でこの数ずつ増やす
const POLL_MS = 2500;   // 開いている間、会話を取り込み直す間隔
const SETTLE_MS = 40;   // いちばん下まで送っている間、位置を確かめ直す間隔
const SHOW_AFTER = 3;   // 開いた直後: 端にいる状態がこの回数続いたら、会話を見せる
const STOP_AFTER = 15;  // 端にいる状態がこの回数続いたら（もう伸びない）、送るのをやめる
const GIVE_UP = 120;    // 端に着かないまま、この回数で諦める

export default class Annotate extends View {
  init(given, cx) {
    const at = focused();
    this.terminal = given?.terminal ?? at?.terminal ?? null; // 送り先（開いたときに見ていたターミナル）
    this.cwd = given?.cwd ?? at?.cwd ?? null;
    this.store = store(localStorage); // 覚えておく値（セッションごとのコメント）
    this.first = null;    // 画面に出している範囲の頭が、会話全体の何番目か（最初の読み込みで決まる）
    this.shown = "";      // 画面に出している会話の目印（変わったかどうかの判定用）
    this.loading = false;
    this.items = [];      // 画面に出す発言
    this.total = 0;       // 記録にある発言の数
    this.session = null;
    this.comments = [];   // 付けたコメント { item, start, end, quote, text, images }
    this.pending = null;  // いま選んでいる箇所 { item, start, end, quote }（コメントを書いている最中）
    this.loaded = false;
    this.error = null;
    this.sending = false;
    this.scroll = ScrollHandle.new();
    this.pressed = false; // コメント欄の外でマウスを押している最中
    this.picked = false;  // その押下の間に、ドラッグで箇所を選んだ
    // 書きかけのコメント。付ける先ごとに 1 つ: inline（選んだ箇所へのコメント）と note（全体へのコメント）。
    // どちらも { field: 入力欄, images: 付けた画像（IMAGES の中のファイル名）, editing: 書き直している最中の元のコメント }
    this.drafts = {
      inline: this.draft("inline", "コメント（Enter で追加、Shift+Enter で改行）", 8),
      note: this.draft("note", "全体へのコメント（Enter で追加、Shift+Enter で改行）", 6),
    };
    this.toBottom = false; // いちばん新しい発言の位置まで送っている最中（toEnd）
    // 開いた直後、いちばん新しい発言の位置に着くまで会話を隠しておく。会話は上から描かれるので、隠さないと、
    // いちばん上（古い発言）が一瞬見えてから下へ飛んで、ちらつく
    this.arriving = true;
    // herdr-app check のときは見本を出す（sample.js）。会話の読み込み・タイマー・命令の待ち受けは始めない
    if (checking()) {
      this.loaded = true;
      this.items = SAMPLE.items;
      this.total = SAMPLE.items.length;
      this.comments = SAMPLE.comments;
      this.pending = SAMPLE.pending;
      return;
    }
    this.load(cx, true);
    // 開いている間は、会話を自動で取り込む（ウィンドウが見えていないときは休む）
    cx.timer.every(POLL_MS, (cx) => { if (appWindow()?.visible !== false) this.load(cx, false); });
    // キーに割り当てられる命令: annotate.send（まとめて送信。keys.json で Cmd+Enter）、annotate.clear（すべて消す）
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "send") this.send(cx);
        else if (command === "clear") this.clear(cx);
      }
    });
  }

  // いちばん新しい発言（会話のいちばん下）が見える位置まで送る。開いたとき、いちばん下を見ている間に発言が増えたとき、
  // 全体へのコメントを確定したときに呼ぶ。
  // 文章の高さは描いてみるまで決まらず、描くたびに全体の高さが伸びるので、1 回の指示では途中で止まる。
  // 「端にいる」状態が続く（もう伸びない）まで繰り返してからやめる。人がスクロールしたときも、そこでやめる。
  // 開いた直後は、端に着くまで会話を隠してある（arriving）。着いたら見せる
  toEnd(cx) {
    if (this.toBottom) return; // もう送っている最中
    this.toBottom = true;
    cx.spawn(async (cx) => {
      for (let tries = 0, steady = 0; this.toBottom && tries < GIVE_UP && steady < STOP_AFTER; tries++) {
        this.scroll.scroll_to_item(this.items.length + 2);
        cx.notify();
        await cx.sleep(SETTLE_MS);
        steady = this.atEnd(1) ? steady + 1 : 0;
        if (steady >= SHOW_AFTER) this.arriving = false;
      }
      this.toBottom = false;
      this.arriving = false; // 着かなくても、隠したままにはしない
      cx.notify();
    });
  }

  // スクロールがいちばん下（から slack 以内）にあるか
  atEnd(slack) {
    const view = this.scroll.viewport_size().height;
    return view > 0 && this.scroll.offset().y + view >= this.scroll.content_size().height - slack;
  }

  // 会話を読む。最初は新しい方から PAGE 件、そのあとは同じ頭の位置から最後までを読み直す
  // （会話が進んでも、出している範囲の頭は動かさない。動かすと、読んでいる位置がずれる）
  load(cx, toBottom) {
    if (!this.terminal) { this.loaded = true; this.error = "ターミナルを選んでから開いてください"; return; }
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      let changed = !this.loaded;
      try {
        const range = this.first === null ? ["--limit", String(PAGE)] : ["--from", String(this.first)];
        const args = [SCRIPT(), "--terminal", this.terminal, ...range];
        if (this.cwd) args.push("--cwd", this.cwd);
        const r = await exec("python3", args, { timeout: 15000 });
        if (r.code !== 0) throw new Error(r.stderr.trim() || `transcript.py が失敗しました（${r.code}）`);
        const data = JSON.parse(r.stdout);
        if (data.session !== this.session) {
          this.session = data.session;
          this.first = null; // 別の会話になったら、範囲を決め直す
          this.comments = this.store.comments(this.session);
        }
        // 変わっていなければ描き直さない（数秒ごとに読むので、毎回描き直すと無駄が大きい）
        const shown = shownOf(data);
        if (shown !== this.shown) {
          // いちばん下を見ているときに発言が増えたら、新しい発言まで付いていく
          const atEnd = this.atEnd(24);
          this.first = this.first ?? data.first;
          this.items = data.items;
          this.total = data.total;
          this.shown = shown;
          changed = true;
          if ((toBottom || atEnd || this.arriving) && this.items.length) this.toEnd(cx);
        }
        if (this.error) { this.error = null; changed = true; }
      } catch (e) {
        this.error = String(e?.message ?? e);
        changed = true;
      }
      this.loaded = true;
      this.loading = false;
      if (changed) cx.notify();
    });
  }

  save() { if (this.session) this.store.setComments(this.session, this.comments); }

  // 文章の中でドラッグし終えたとき。選択が外れたとき（null）は何もしない:
  // コメント欄に移ると選択の見た目は消えるが、選んだ箇所は覚えておきたい。
  // base は、その文章の部品が発言全体の何文字目から始まるか（発言は差し込み位置で分けて描いている）。
  // 選んだ箇所が元の文章のどこに当たるか分からない場合（range が無い）も、引用の文字だけでコメントできる。
  // そのときは文章の中に印を付けられないので、start / end は null にしておく
  select(item, selection, base, cx) {
    if (!selection?.text?.trim()) return;
    const range = selection.range;
    this.open({
      item: item.id, quote: selection.text,
      start: range ? base + range.start : null, end: range ? base + range.end : null,
    }, null, cx);
    this.picked = true;
  }

  draft(where, placeholder, maxRows) {
    const field = TextareaState.new({ placeholder, rows: 1 });
    field.set_auto_grow(1, maxRows);
    // Enter: 追加。Shift+Enter: 改行（欄がそのまま改行を入れる）。Cmd+Enter: まとめて送信（書きかけも含める）
    field.on("submit", (e, cx) => {
      if (e.shift) return;
      if (e.secondary) this.send(cx); else this.commit(where, cx, true);
    });
    // 文字ではないものが貼られた（スクリーンショットなど）: 画像として付ける
    field.on("paste_other", (_e, cx) => this.paste(cx, where));
    return { field, images: [], editing: null };
  }

  // 欄に、書き直すコメント（無ければ空）を入れて、書けるようにする
  fill(where, comment, cx) {
    const d = this.drafts[where];
    d.editing = comment;
    d.images = [...(comment?.images ?? [])];
    d.field.set_value(comment?.text ?? "");
    d.field.focus();
    cx.notify();
  }

  // コメント欄を開く。comment を渡すと、そのコメントの書き直しになる
  open(place, comment, cx) {
    this.pending = place;
    this.fill("inline", comment, cx);
  }

  edit(comment, cx) {
    if (isNote(comment)) return this.fill("note", comment, cx); // 全体へのコメントは、下の欄に戻して書き直す
    const { item, start, end, quote } = comment;
    this.open({ item, start, end, quote }, comment, cx);
  }

  // コメント欄の外でマウスを離したとき。ドラッグで選び直したのでなければ、書きかけをやめる
  release(cx) {
    if (this.pressed && !this.picked && this.pending) this.cancel(cx);
    this.pressed = false;
  }

  // 書いているコメントを確定する。文字も画像も無ければ何もしない（model.js の drafted）。
  // byEnter: Enter で追加したとき（欄が先に入れた改行を、カーソルの位置で取り除く）
  commit(where, cx, byEnter) {
    const d = this.drafts[where];
    const text = typed(d.field.value(), byEnter ? d.field.selected_range().start : null);
    const comment = drafted(where, this.pending, text, d.images);
    if (!comment) return;
    // 書き直しのときは、元のコメントと同じ場所に置き換える
    this.comments = committed(this.comments, comment, d.editing);
    this.save();
    if (where === "note") {
      this.reset("note");
      this.toEnd(cx); // 確定した札は会話の最後に並ぶので、見える位置まで送る
    } else this.cancel(cx);
  }

  reset(where) {
    const d = this.drafts[where];
    d.editing = null;
    d.images = [];
    d.field.set_value("");
  }

  cancel(cx) {
    this.pending = null;
    this.reset("inline");
    this.drafts.inline.field.blur();
    cx.notify();
  }

  clear(cx) {
    this.comments = [];
    // 書き直している最中のものは、元のコメントが消えるので、新しいコメントとして扱う
    // （元のコメントを指したままだと、確定したときに置き換える先が無く、書いた内容が消える）
    for (const d of Object.values(this.drafts)) d.editing = null;
    this.save();
    cx.notify();
  }

  remove(comment, cx) {
    this.comments = removed(this.comments, comment);
    this.save();
    cx.notify();
  }

  // 画像を置き場に写して、書いているコメントに付ける。
  // where は付ける先: "inline"（選んだ箇所へのコメント）か "note"（全体へのコメント）
  attach(paths, cx, where = "inline") {
    cx.spawn(async (cx) => {
      await copyIn(paths, (name) => this.drafts[where].images.push(name));
      cx.notify();
    });
  }

  // クリップボードの画像を置き場に書き出して付ける（スクリーンショットを貼る場合）
  paste(cx, where = "inline") {
    cx.spawn(async (cx) => {
      const got = await fromClipboard();
      if (got?.name) { this.drafts[where].images.push(got.name); cx.notify(); return; }
      // 画像そのものではなく、ファイルがコピーされている場合（Finder でのコピーなど）
      if (got?.file) this.attach([got.file], cx, where);
    });
  }

  pick(cx, where = "inline") {
    cx.spawn(async (cx) => {
      const paths = await pickFiles({ prompt: "付ける", multiple: true }).catch(() => null);
      if (paths?.length) this.attach(paths, cx, where);
      this.drafts[where].field.focus();
    });
  }

  send(cx) {
    this.commit("inline", cx); // 書きかけのコメントがあれば、それも含めて送る
    this.commit("note", cx);
    if (!this.comments.length || this.sending) return;
    const text = compose(this.comments, this.items.map((i) => i.id), imagePath);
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

  // 付けかけの画像を 1 枚外す（置き場の画像の ×）
  detach(where, name, cx) {
    const d = this.drafts[where];
    d.images = d.images.filter((i) => i !== name);
    cx.notify();
  }

  // 「前の発言を読む」: 出している範囲の頭を PAGE 件ぶん前にして、読み直す
  earlier(cx) {
    this.first = Math.max(0, this.first - PAGE);
    this.load(cx, false);
  }

  // 画面の部品（ui/ の下）に渡す、押したときに呼ぶ関数の組。部品は View を受け取らず、これだけを呼ぶ
  actions() {
    return {
      select: (item, selection, base, cx) => this.select(item, selection, base, cx),
      edit: (comment, cx) => this.edit(comment, cx),
      remove: (comment, cx) => this.remove(comment, cx),
      commit: (where, cx) => this.commit(where, cx),
      attach: (where, paths, cx) => this.attach(paths, cx, where),
      pick: (where, cx) => this.pick(cx, where),
      detach: (where, name, cx) => this.detach(where, name, cx),
      clear: (cx) => this.clear(cx),
      send: (cx) => this.send(cx),
    };
  }

  render(_cx) {
    const t = theme();
    const root = v_flex().id("annotate").size_full().min_h(0).bg(t.popover).text_color(t.foreground)
      .on_mouse_down("left", () => { this.pressed = true; this.picked = false; })
      .on_mouse_up("left", (_e, cx) => this.release(cx));
    if (!this.loaded) return root;
    if (!this.items.length) {
      return root.child(message(t, this.error ? "会話を読めませんでした" : "会話がまだありません",
        this.error ?? "エージェントが返事をすると、ここに出ます"));
    }
    const on = this.actions();
    const rest = this.total - this.items.length;
    return root
      .child(header(t))
      // 上から順に: 「前を読む」、発言…、全体へのコメント（札と入力欄）、下の余白。scroll_to_item はこの並びの番号で位置を決める
      // （前が無いときも 1px の行を置くのは、この番号をずらさないため）
      .child(v_flex().id("annotate-scroll").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .on_scroll_wheel(() => { this.toBottom = false; })
        .when(this.arriving, (el) => el.opacity(0)) // 開いた直後は、いちばん下に着くまで見せない（場所は取るので、高さは決まっていく）
        .px(PAGE_PAD).pt(16).gap(TALK_GAP) // 下の余白は、最後に置く空の行が持つ（端に着いたかどうかを、その行が見えたかで判定するため）
        .child(rest > 0 ? button(t, "more", `前の発言を読む（残り ${rest}）`, (cx) => this.earlier(cx)) : div().h(1))
        .children(this.items.map((i, n) => i.role === "user"
          ? mine(t, i, n, tailed(this.items, n), follows(this.items, n))
          : reply(t, i, blocks(i, this.comments, this.drafts.inline.editing, this.pending), this.drafts.inline, on, tailed(this.items, n), follows(this.items, n))))
        .child(overall(t, notes(this.comments, this.drafts.note.editing), this.drafts.note, on))
        .child(div().h(16).flex_none()))
      .child(footer(t, this.comments.length, this.error, this.sending, on));
  }
}
