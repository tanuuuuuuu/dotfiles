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
// 送信は「まとめて送信」ボタンだけ（キーでは送らない。打っている途中で誤って送らないように）。
// コメント欄: Enter で追加、Shift+Enter で改行。画像は、欄の中の点線の置き場にドロップするか、置き場を押して選ぶ（貼り付けでも付く）。
// 付けたコメントは、押すと書き直せる。書きかけはセッションごとに覚えておくので、閉じても消えない。送ったら消える。
import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, TextView, TextareaState, Textarea, ScrollHandle } from "gpui-base";
import { theme, appHome, exec, hc, focused, props, closeOverlay, checking, nextCommand, pickFiles, notify, window as appWindow } from "herdr";
import { compose, isNote } from "./compose.js";
import { cuts, pieces, tables, sections, weights } from "./split.js";

const SCRIPT = () => `${appHome()}/mods/annotate/transcript.py`;
// 画像の置き場。アプリのフォルダの中に写しを置く（画面に出せるのはアプリのフォルダの中の画像だけ。
// 元の場所のファイルが消えても、送った先のエージェントが読める）
const IMAGES = "annotate-images";
const IMAGE_DIR = () => `${appHome()}/${IMAGES}`;
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|heic|bmp|tiff?)$/i;
const PAGE = 80;        // 最初に読む発言の数。「前を読む」でこの数ずつ増やす
const POLL_MS = 2500;   // 開いている間、会話を取り込み直す間隔
const BOX_W = 560;      // 確定したコメントの札の幅（入力欄は画面の幅いっぱい）
const THUMB = 64;       // 付けた画像の表示の大きさ
// 画像の置き場の高さ。全体へのコメントの欄では、付けた画像もこの大きさにする（画像を付けても欄の高さが変わらないよう、そろえる）
const DROP_H = 40;
const CELL_PX = 10;     // 表のセルの左右の余白
// 表の短い中身（数字や単語）を折り返さないための、列の幅の下限。
// 列の幅の比（split.js の weights。半角 1 文字が 1）で CELL_FLOOR までの中身は、1 行に収まる幅を必ず取る
const CELL_FLOOR = 6;
const CELL_UNIT = 9;    // 比の 1 を何 px と見積もるか（13px の数字 1 文字がおよそ 8.4px）
const SEND_W = 140;     // 「まとめて送信」ボタンの幅
const MINE_W = "70%";   // 自分の発言の吹き出しの、いちばん広いときの幅（会話の欄に対する割合）
const REPLY_W = "75%";  // エージェントの返事の吹き出しの、いちばん広いときの幅
// 文章の書体。アプリの既定の書体は日本語を持たず、日本語の太字が太く描かれないので、太字のある書体を先に指定する
const PROSE = "Hiragino Sans";
const store = (session) => `comments:${session}`;

// 外側の「押したら書きかけをやめる」（render の root）に、押下を伝えない部品にする。
// 伝えると、コメント欄を開いた直後に閉じてしまう
const stop = (_e, cx) => cx.stop_propagation();
const contained = (e) => e.on_mouse_down("left", stop).on_mouse_up("left", stop);

// 発言ごとの切れ目と表。文章から決まるので、発言（取り込みで変わったときだけ作り直される）ごとに 1 度だけ計算する
const parsedOf = new WeakMap();
function parsed(item) {
  let p = parsedOf.get(item);
  if (!p) parsedOf.set(item, p = { cutList: cuts(item.text), tableList: tables(item.text) });
  return p;
}

export default class Annotate extends View {
  init(given, cx) {
    const at = focused();
    this.terminal = given?.terminal ?? at?.terminal ?? null; // 送り先（開いたときに見ていたターミナル）
    this.cwd = given?.cwd ?? at?.cwd ?? null;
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
    this.toBottom = false; // 開いた直後、いちばん新しい発言の位置まで送っている最中
    if (checking()) return;
    this.load(cx, true);
    // 開いている間は、会話を自動で取り込む（ウィンドウが見えていないときは休む）
    cx.timer.every(POLL_MS, (cx) => { if (appWindow()?.visible !== false) this.load(cx, false); });
    // 開いたときは、いちばん新しい発言が見える位置から始める。
    // 文章の高さは描いてみるまで決まらず、描くたびに全体の高さが伸びるので、1 回の指示では途中で止まる。
    // 「端にいる」状態が続く（もう伸びない）まで繰り返してからやめる。人がスクロールしたときも、そこでやめる
    let tries = 0, steady = 0;
    cx.timer.every(120, (cx) => {
      if (!this.toBottom) { tries = 0; steady = 0; return; }
      steady = this.atEnd(1) ? steady + 1 : 0;
      if (steady >= 5 || ++tries > 40) { this.toBottom = false; return; }
      this.scroll.scroll_to_item(this.items.length + 2);
      cx.notify();
    });
    // キーに割り当てられる命令: annotate.clear（すべて消す）。送信は命令にしていない（ボタンだけ）
    cx.spawn(async (cx) => {
      for (;;) if (await nextCommand() === "clear") this.clear(cx);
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
          this.comments = this.saved();
        }
        // 変わっていなければ描き直さない（数秒ごとに読むので、毎回描き直すと無駄が大きい）
        const last = data.items[data.items.length - 1];
        const shown = `${data.session}|${data.first}|${data.total}|${last?.id}|${last?.text.length}`;
        if (shown !== this.shown) {
          // いちばん下を見ているときに発言が増えたら、新しい発言まで付いていく
          const atEnd = this.atEnd(24);
          this.first = this.first ?? data.first;
          this.items = data.items;
          this.total = data.total;
          this.shown = shown;
          changed = true;
          if ((toBottom || atEnd) && this.items.length) this.toBottom = true;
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

  saved() {
    try {
      const v = JSON.parse(localStorage.getItem(store(this.session)) ?? "[]");
      return Array.isArray(v) ? v : [];
    } catch { return []; }
  }
  save() { if (this.session) localStorage.setItem(store(this.session), JSON.stringify(this.comments)); }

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
    // Enter: 追加。Shift+Enter: 改行（欄がそのまま改行を入れる）
    field.on("submit", (e, cx) => { if (!e.shift) this.commit(where, cx, true); });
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

  // 欄に書いた文字。Enter で追加したときは、欄が先に入れた改行（カーソルの直前）を取り除く
  typed(field, byEnter) {
    let value = field.value();
    if (byEnter) {
      const at = field.selected_range().start;
      if (value[at - 1] === "\n") value = value.slice(0, at - 1) + value.slice(at);
    }
    return value.trim();
  }

  // 書いているコメントを確定する。文字も画像も無ければ何もしない。
  // 全体へのコメントは、どの箇所にも付けないので item は null
  commit(where, cx, byEnter) {
    const d = this.drafts[where];
    const place = where === "note" ? { item: null, start: null, end: null, quote: "" } : this.pending;
    const text = this.typed(d.field, byEnter);
    if (!place || (!text && !d.images.length)) return;
    const comment = { ...place, text, images: [...d.images] };
    // 書き直しのときは、元のコメントと同じ場所に置き換える
    if (d.editing) this.comments = this.comments.map((c) => (c === d.editing ? comment : c));
    else this.comments.push(comment);
    this.save();
    if (where === "note") {
      this.reset("note");
      this.toBottom = true; // 確定した札は会話の最後に並ぶので、見える位置まで送る
      cx.notify();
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
    this.comments = this.comments.filter((c) => c !== comment);
    this.save();
    cx.notify();
  }

  // 画像を置き場に写して、書いているコメントに付ける。
  // where は付ける先: "inline"（選んだ箇所へのコメント）か "note"（全体へのコメント）
  attach(paths, cx, where = "inline") {
    cx.spawn(async (cx) => {
      const dir = IMAGE_DIR();
      await exec("mkdir", ["-p", dir]);
      let n = 0;
      for (const path of paths.filter((p) => IMAGE_FILE.test(p))) {
        const name = `${Date.now()}-${n++}${path.slice(path.lastIndexOf(".")).toLowerCase()}`;
        const r = await exec("cp", [path, `${dir}/${name}`]).catch(() => null);
        if (r?.code === 0) this.drafts[where].images.push(name);
      }
      if (!n) notify({ title: "画像ではありません", body: "png・jpg などの画像を選んでください", level: "warning", timeout: 4000 });
      cx.notify();
    });
  }

  // クリップボードの画像を置き場に書き出して付ける（スクリーンショットを貼る場合）
  paste(cx, where = "inline") {
    cx.spawn(async (cx) => {
      const dir = IMAGE_DIR(), name = `${Date.now()}.png`, file = `${dir}/${name}`;
      await exec("mkdir", ["-p", dir]);
      await exec("osascript", [
        "-e", `set f to open for access POSIX file "${file}" with write permission`,
        "-e", "write (the clipboard as «class PNGf») to f",
        "-e", "close access f",
      ]).catch(() => null);
      const saved = await exec("test", ["-s", file]).then((r) => r.code === 0, () => false);
      if (saved) { this.drafts[where].images.push(name); cx.notify(); return; }
      await exec("rm", ["-f", file]).catch(() => null); // 中身の無いファイルが残ったときの後始末
      // 画像そのものではなく、ファイルがコピーされている場合（Finder でのコピーなど）
      const copied = await exec("osascript", ["-e", "POSIX path of (the clipboard as «class furl»)"]).catch(() => null);
      if (copied?.code === 0 && copied.stdout.trim()) this.attach([copied.stdout.trim()], cx, where);
      else notify({ title: "画像を貼れませんでした", body: "クリップボードに画像がありません", level: "warning", timeout: 4000 });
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
    const text = compose(this.comments, this.items.map((i) => i.id), (name) => `${IMAGE_DIR()}/${name}`);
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

  // ボタン。kind で強さを決める:
  //   "primary" 青の塗り（この画面の主役「まとめて送信」だけ。コメントの印や札と同じ青）
  //   "outline" 青い文字と細い枠（「追加」「保存」。Enter でも済む脇役なので、塗らない）
  //   なし      目立たない枠（「前の発言を読む」）
  // 押せないとき（enabled が false）は薄く出す。場所は取ったままなので、並びが動かない
  button(t, id, label, on, kind, enabled = true) {
    return div().id(id).px(12).h(28).flex_none().flex().items_center().justify_center().rounded(6).text_size(12)
      .when(kind === "primary", (e) => e.bg(t.accent).text_color(t.accent_foreground).font_semibold())
      .when(kind === "outline", (e) => e.border(1).border_color(t.accent + "99").text_color(t.accent))
      .when(!kind, (e) => e.border(1).border_color(t.border).text_color(t.muted))
      .when(enabled, (e) => e.cursor_pointer().on_click((_e, cx) => on(cx)))
      .when(enabled && kind === "primary", (e) => e.hover((s) => s.opacity(0.88)))
      .when(enabled && kind !== "primary", (e) => e.hover((s) => s.bg(kind ? t.accent + "1c" : t.hover)))
      .when(!enabled, (e) => e.opacity(0.35))
      .child(label);
  }

  // 付けた画像 1 枚。onRemove を渡すと × が付く
  thumb(t, name, key, onRemove, size = THUMB) {
    return div().id(`${key}-image`).relative().size(size).flex_none().rounded(6).overflow_hidden()
      .border(1).border_color(t.border)
      .child(image(`${IMAGES}/${name}`).size(size))
      .when(Boolean(onRemove), (e) => e.child(
        div().id(`${key}-image-x`).absolute().top(2).right(2).size(16).flex().items_center().justify_center()
          .rounded(8).bg(t.background).text_size(11).text_color(t.muted).cursor_pointer()
          .hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); onRemove(name, cx); }).child("×")));
  }

  // 入力欄の中の、画像の置き場。点線の枠が「ここに落とせる」ことを示す。押すとファイルを選べる。
  // カーソルを乗せても見た目は変えない（本人の指定）。
  // 付けた画像は、その左に並ぶ。落とす先は入力欄のどこでもよい（欄の on_drop が受け取る）。
  // where は付ける先（"inline" か "note"）。
  // 全体へのコメントの欄（note）では、画像を付けても高さが変わらないよう、画像も置き場も同じ小さな高さにする
  dropzone(t, where) {
    const d = this.drafts[where];
    const slim = where === "note";
    const size = slim ? DROP_H : THUMB;
    const drop = (name, cx) => { d.images = d.images.filter((i) => i !== name); cx.notify(); };
    return h_flex().gap(6).items_center().when(!slim, (e) => e.flex_wrap())
      .children(d.images.map((name, n) => this.thumb(t, name, `${where}-draft-${n}`, drop, size)))
      .child(h_flex().id(`${where}-drop`).flex_1().min_w(200).h(slim || !d.images.length ? DROP_H : THUMB).gap(7)
        .items_center().justify_center().rounded(6).border(1).border_dashed().cursor_pointer().text_size(11.5)
        .border_color(t.input).text_color(t.dim)
        .accessibility_label("画像を付ける").on_click((_e, cx) => this.pick(cx, where))
        .child(svg("mods/annotate/image.svg").size(14))
        .child("画像をここにドロップ、または選択"));
  }

  // 札の見出しに置く小さな印のボタン
  icon(t, id, name, label, on) {
    return div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(4)
      .accessibility_label(label).text_color(t.muted).cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); on(cx); })
      .child(svg(`mods/annotate/${name}.svg`).size(13));
  }

  // 付けたコメント 1 件。選んだ箇所のすぐ下に、見出しつきの枠として出す（本人が 4 案から選んだ形）。
  // 見出しに「書き直す」「消す」の印。枠のどこを押しても書き直せる。
  // どこへのコメントかは上の印（青の塗り）で分かるので、引用は繰り返さない
  // （印を付けられなかった選択のときだけ、引用を添える）
  card(t, comment, n) {
    // 外側の「押したら書きかけをやめる」に伝えない（伝えると、開いた直後に閉じてしまう）
    return contained(v_flex().id(`comment-${n}`).w(BOX_W).rounded(8).border(1).border_color(t.accent + "73").bg(t.background)
      .overflow_hidden().cursor_pointer())
      .on_click((_e, cx) => this.edit(comment, cx))
      .child(h_flex().items_center().gap(6).pl(10).pr(5).h(30).border_b(1).border_color(t.border).text_color(t.accent)
        .child(svg("mods/annotate/comment.svg").size(13))
        .child(div().flex_1().text_size(11).font_semibold().child(isNote(comment) ? "全体へのコメント" : "コメント"))
        .child(this.icon(t, `comment-edit-${n}`, "edit", "書き直す", (cx) => this.edit(comment, cx)))
        .child(this.icon(t, `comment-x-${n}`, "close", "消す", (cx) => this.remove(comment, cx))))
      .child(v_flex().px(10).py(8).gap(6)
        .when(!isNote(comment) && comment.start === null, (e) => e.child(this.quoteLine(t, comment.quote)))
        .when(Boolean(comment.text), (e) => e.child(v_flex().gap(2)
          .children(comment.text.split("\n").map((line) => div().text_size(13).text_color(t.foreground).child(line || " ")))))
        .when(Boolean(comment.images?.length), (e) => e.child(h_flex().gap(6).flex_wrap()
          .children(comment.images.map((name, i) => this.thumb(t, name, `comment-${n}-${i}`))))));
  }

  // 選んだ箇所の引用の 1 行（札と、印を付けられなかった選択のコメント欄で使う）
  quoteLine(t, quote) {
    return div().text_size(11).text_color(t.dim).truncate().child(quote.replace(/\s+/g, " "));
  }

  // 選んだ箇所のすぐ下に出すコメント欄。外側を押すと閉じる（release）ので、ここでの押下は外へ伝えない
  box(t) {
    // 短い返事の吹き出しは文字の幅まで縮むので、欄がつぶれないよう、札と同じ幅は確保する
    return contained(this.editor(t, "inline", this.pending.start === null ? this.quoteLine(t, this.pending.quote).px(8).pt(3) : null)
      .min_w(BOX_W));
  }

  // 入力欄（枠・文字の欄・「追加」ボタン・画像の置き場）。インラインと全体へのコメントで同じ形。
  // header は、欄の上に添える 1 行（無ければ出さない）
  editor(t, where, header) {
    const d = this.drafts[where];
    return v_flex().id(`${where}-box`).w_full().gap(6).p(5).rounded(8).border(1).border_color(t.input).bg(t.background)
      .on_drop((e, cx) => this.attach(e.paths, cx, where))
      .when(Boolean(header), (e) => e.child(header))
      .child(h_flex().gap(6).items_end()
        .child(div().id(`${where}-input`).flex_1().min_w(0).px(8).py(5).text_size(13).cursor_text()
          .child(Textarea.new(d.field).w_full()))
        .child(this.button(t, `${where}-add`, d.editing ? "保存" : "追加", (cx) => this.commit(where, cx), "outline")))
      .child(this.dropzone(t, where));
  }

  // 発言の [from, to) の範囲を、選べる文章として描く。付けたコメントと選択中の箇所には印を塗る。
  // literal: 表のセル用。中身が「#」や「-」で始まると見出しや箇条書きとして描かれて消えてしまうので、
  // 頭に \ を足して文字のまま出す（足した 1 文字ぶん、位置をずらして数える）
  prose(t, item, from, to, marks, pending, literal = false) {
    const source = item.text.slice(from, to);
    const pad = literal && /^(#{1,6}|[-*+>]|\d+[.)])(\s|$)/.test(source) ? 1 : 0;
    let text = TextView.markdown(`text-${item.id}-${from}`, (pad ? "\\" : "") + source).selectable(true)
      .on_selection_change((selection, cx) => this.select(item, selection, from - pad, cx));
    for (const c of marks) {
      if (c.start === null) continue;
      const a = Math.max(c.start, from), b = Math.min(c.end, to);
      if (a < b) text = text.highlight_range(a - from + pad, b - from + pad, t.accent + (c === pending ? "66" : "38"));
    }
    return text;
  }

  // 表。文章の部品が描く表は行が暗い色で塗られ、入力欄と見分けにくいので、自前で描く。
  // 行は塗らず、線で区切る。見出しの行だけ薄く色を付ける。
  // セルの中身は 1 つずつ選べる文章として描くので、表の中の文字にもコメントを付けられる。
  // 列の幅は、中身の長さ（全角は 2 と数える）に応じた比で分ける。分けるのは、セルの左右の余白を除いた残りの幅
  // （余白ごと分けると、短い列は余白だけで幅を使い切り、「880」のような短い中身まで折り返してしまう）。
  // 加えて、列ごとに幅の下限を決める（CELL_FLOOR）。長い列がいくつあっても、短い列の中身は折り返さない。
  // 下限の合計が表の幅を超えるほど列が多い表（10 列以上）では、右の端が切れる
  // 線の色は input。吹き出しの地の色の上では、border の色だと沈んで見えないため
  table(t, item, table, marks, pending) {
    const weight = weights(item.text, table.rows);
    return v_flex().w_full().rounded(6).border(1).border_color(t.input).overflow_hidden()
      .children(table.rows.map((row, r) => h_flex().w_full().items_stretch()
        .when(r === 0, (e) => e.bg(t.hover))
        .when(r > 0, (e) => e.border_t(1).border_color(t.input))
        .children(weight.map((grow, c) => {
          const cell = row[c];
          return div().flex_grow(grow).flex_basis(CELL_PX * 2).min_w(CELL_PX * 2 + 1 + Math.min(grow, CELL_FLOOR) * CELL_UNIT).px(CELL_PX).py(6)
            .font_family(PROSE).text_size(13).text_color(t.foreground)
            .when(c > 0, (e) => e.border_l(1).border_color(t.input))
            .when(Boolean(cell) && cell.to > cell.from, (e) => e.child(this.prose(t, item, cell.from, cell.to, marks, pending, true)));
        }))));
  }

  item(t, item, n) {
    if (item.role === "user") {
      // LINE と同じ並び: 自分の発言は右、エージェントの返事は左の吹き出し。位置と色で、誰の発言かが分かる。
      // 自分の発言にはコメントを付けない。吹き出しは文字の幅まで縮み、長いときは MINE_W で折り返す。
      // 「自分の発言 → それへの返答すべて」が 1 組。組の頭は、前の組から少し離す
      return v_flex().self_end().max_w(MINE_W).gap(2).px(12).py(8).rounded(14).rounded_br(4).bg(t.accent + "55")
        .text_size(13).text_color(t.foreground)
        .when(n > 0, (e) => e.mt(8))
        .children(item.text.split("\n").map((line) => div().child(line || " ")));
    }
    // 書き直している最中のコメントは、札の代わりにコメント欄で出す
    const mine = this.comments.filter((c) => c.item === item.id && c !== this.drafts.inline.editing);
    const pending = this.pending?.item === item.id ? this.pending : null;
    const marks = pending ? [...mine, pending] : mine;
    // 発言を、コメントやコメント欄を差し込む位置で分けて描く（split.js）
    const { cutList, tableList } = parsed(item);
    const rows = [];
    for (const part of pieces(item.text, marks, cutList)) {
      // 表だけは自前で描く（table）。それ以外は文章の部品に任せる（prose）
      for (const section of sections(part.from, part.to, tableList)) {
        if (section.table) rows.push(this.table(t, item, section.table, marks, pending));
        else if (item.text.slice(section.from, section.to).trim()) {
          rows.push(div().w_full().font_family(PROSE).text_size(13).text_color(t.foreground)
            .child(this.prose(t, item, section.from, section.to, marks, pending)));
        }
      }
      // その範囲のすぐ下に、付けたコメントの札と、書いている最中のコメント欄を差し込む
      for (const c of part.after) rows.push(c === pending ? this.box(t) : this.card(t, c, this.comments.indexOf(c)));
    }
    // 左の吹き出し。1 行だけの返事は文字の幅まで縮める（長ければ REPLY_W で折り返す）。
    // 2 行以上ある返事は、はじめから幅を REPLY_W に決める。幅を中身に任せると、
    //   - 長い文章で、吹き出しの高さが本文より短く計算されることがある（コードの囲みを含む返事で起きた）。
    //     あふれた文章が、次の発言に重なる
    //   - 表の列は「残りの幅」を分け合うので、つぶれてしまう
    return v_flex().self_start().max_w(REPLY_W).items_start().gap(8).px(14).py(12).rounded(14).rounded_bl(4).bg(t.raised)
      .when(item.text.trim().includes("\n"), (e) => e.w(REPLY_W))
      .children(rows);
  }

  message(t, title, body) {
    return v_flex().flex_1().items_center().justify_center().gap(8)
      .child(div().text_size(15).font_semibold().child(title))
      .child(div().text_size(12).text_color(t.muted).child(body));
  }

  render(_cx) {
    const t = theme();
    const root = v_flex().id("annotate").size_full().min_h(0).bg(t.popover).text_color(t.foreground)
      .on_mouse_down("left", () => { this.pressed = true; this.picked = false; })
      .on_mouse_up("left", (_e, cx) => this.release(cx));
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
        .child(div().text_size(12).text_color(t.muted).child("文章をドラッグで選ぶと、すぐ下にコメント欄が出ます"))
        .child(div().flex_1()))
      // 上から順に: 「前を読む」、発言…、全体へのコメント（札と入力欄）、下の余白。scroll_to_item はこの並びの番号で位置を決める
      .child(v_flex().id("annotate-scroll").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .on_scroll_wheel(() => { this.toBottom = false; })
        .px(24).pt(16).gap(14) // 下の余白は、最後に置く空の行が持つ（端に着いたかどうかを、その行が見えたかで判定するため）
        .child(more
          ? this.button(t, "more", `前の発言を読む（残り ${this.total - this.items.length}）`,
            (cx) => { this.first = Math.max(0, this.first - PAGE); this.load(cx, false); })
          : div().h(1))
        .children(this.items.map((i, n) => this.item(t, i, n)))
        // 会話のいちばん下: 全体へのコメント（どの箇所にも付けないもの）。
        // 確定した札が並び、その下に入力欄。インラインのコメントが「選んだ箇所のすぐ下」にあるのと同じ考え方で、
        // 全体へのコメントは「会話の最後」に置く。
        // ここを押しても、書きかけのインラインのコメント欄は閉じない（押下を外へ伝えない）
        .child(contained(v_flex().w_full().mt(10).gap(8).items_start())
          .children(this.comments.filter((c) => isNote(c) && c !== this.drafts.note.editing)
            .map((c) => this.card(t, c, this.comments.indexOf(c))))
          .child(this.editor(t, "note")))
        .child(div().h(16).flex_none()))
      // 下に固定する行: 左にコメントの件数と「すべて消す」、右に「まとめて送信」。
      // コメントが有っても無くても、同じ形のまま（押せないものは薄くなるだけで、場所は動かない）
      .child(contained(v_flex().flex_none().gap(6).px(20).py(10).border_t(1).border_color(t.border))
        .when(Boolean(this.error), (e) => e.child(div().text_size(12).text_color(t.blocked).child(this.error)))
        .child(h_flex().gap(14).items_center()
          .child(div().text_size(12).text_color(t.muted).child(`コメント ${count} 件`))
          .child(div().id("clear").text_size(12).text_decoration_1().text_color(t.muted)
            .when(count > 0, (e) => e.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.clear(cx)))
            .when(count === 0, (e) => e.opacity(0.35))
            .child("すべて消す"))
          .child(div().flex_1())
          .child(this.button(t, "send", this.sending ? "送信中…" : "まとめて送信",
            (cx) => this.send(cx), "primary", count > 0 && !this.sending).w(SEND_W).h(32))));
  }
}
