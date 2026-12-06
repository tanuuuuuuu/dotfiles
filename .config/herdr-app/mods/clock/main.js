// サイドバーに置くデジタル時計と集中タイマー。
// 上に見出し「Time」（下の Claude usage と同じ体裁）。上の区切り線はレイアウト（layouts/mine.json）が引く。
// 左: 大きな時刻（時:分）と、その下に小さく日付と曜日。
//     アプリを全画面で使うと macOS のメニューバーの時計が隠れるので、その代わり。
// 右: 押したときだけ動く 25 分の集中タイマー。ドーナツ型の輪が残り時間を表し、輪そのものが開始・一時停止のボタン。
//     自動では始まらず、繰り返しもしない。終わったら通知と音を 1 回出して止まる。
//     輪の左に残り時間の数字、その下に状態の文字。止まっている間（一時停止・終了後）は、その文字が
//     「リセット」になり、押すと最初の状態に戻る（リセット専用のボタンは置かない）。
//     時間の数字を押すと設定モードになり、数字の下に出る − / ＋ で長さを 5 分刻みで変えられる（既定 25 分）。
//     数字そのものは設定モードでも動かない。変えた長さはその 1 回かぎりで、終了かリセットで既定の 25 分に戻る。
//     設定モードは、タイマーの外側を押す・数字をもう一度押す・輪を押して開始する・5 秒何も押さない、のどれでも抜ける。
import { View, div, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, settings, layout, checking, notify, playSound, window as appWindow } from "herdr";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
const two = (n) => String(n).padStart(2, "0");
// 使用量ウィジェットの数字と同じ等幅フォント
const MONO = () => settings()?.font_family ?? "JetBrains Mono";

// 時刻の文字の大きさ、数字 1 桁ぶんの枠（その等幅数字が入る大きさ）、切り替わりにかける時間
const TIME_PT = 24, DIGIT_W = 16, DIGIT_H = 30, ROLL_MS = 450;

// 1 桁の数字。0〜9 を縦に並べた帯を枠の中に置き、見せたい数字の位置まで帯をずらす。
// ずらす量（top）が変わると、アプリ側が自動で滑らかに動かす（transition）。
// スクリプトのタイマーで毎フレーム描き直すのではないので、動いている間も負荷は増えない。
// 帯の中の各数字は、積み上げ（flex）ではなく位置を直接指定して置く。積み上げると、ズーム倍率で
// 1 個の高さが画素の端数になったとき誤差が下の数字ほど積み重なり、9 が数 px ずれて見える。
const digit = (id, n) => div().id(id).relative().w(DIGIT_W).h(DIGIT_H).flex_none().overflow_hidden()
  .child(div().id(`${id}-strip`).absolute().left(0).top(-n * DIGIT_H).w(DIGIT_W).h(10 * DIGIT_H)
    .transition("top", { duration: ROLL_MS, easing: "ease-in-out" })
    .children([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) =>
      div().absolute().left(0).top(k * DIGIT_H).w(DIGIT_W).h(DIGIT_H).flex().items_center().justify_center().child(String(k)))));

// ---- 集中タイマー ----
const MINUTE = 60_000;
// タイマーの長さ（分）: 既定値、刻み、下限と上限
// 上限は 99:59（分の表示を 2 桁に収めるため）。95 分から ＋ を押すと 99:59、そこから − を押すと 95 分に戻る
const DEFAULT_MIN = 25, STEP_MIN = 5, MIN_MIN = 5, MAX_MIN = 5999 / 60;
const EDIT_IDLE_MS = 5000;           // 設定モードで何も押さないまま、この時間が過ぎたら自動で抜ける
const STORE = "focus-timer";         // localStorage のキー。アプリを再起動しても続きから動く
const STORE_MIN = "focus-minutes";   // 設定した長さ（分）
const RING = 44, STROKE = 3; // 輪の外径と線の太さ
const ICON = 12;             // 輪の中やボタンの中の図形の大きさ
const ROW_H = 18;            // 数字の下の行の高さ。どの状態でも同じにして、数字が上下にずれないようにする
const TEXT_W = 56;           // 数字と文字の列の幅。中身の幅が変わっても輪が左右に動かないよう、固定する

// 保存している状態: { state: "idle" } | { state: "running", endAt, total } | { state: "paused", left, total } | { state: "done" }
// total は開始時点の長さ（ミリ秒）。途中で設定を変えても、動いている回の輪の割合が狂わないように持つ
function loadTimer() {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "null");
    if (v && typeof v === "object" && typeof v.state === "string") return v;
  } catch {}
  return { state: "idle" };
}
function loadMinutes() {
  const n = Number(localStorage.getItem(STORE_MIN));
  return Number.isFinite(n) && n >= MIN_MIN && n <= MAX_MIN ? n : DEFAULT_MIN;
}

// 残り時間の割合 f（1 = 満タン、0 = 空）ぶんの円弧。12 時の位置から時計回りに描く。
// 中心から計算した点を 2° ごとに直線でつないで描く。円弧の命令（arc_to）1 本で描くと、弧の長さによって
// 描かれる円の中心が 1px ほどずれ、土台の輪からはみ出して、残り時間が変わるたびに輪が左右に動いて見える。
function ringPath(f) {
  if (f <= 0) return null;
  const c = RING / 2, r = c - STROKE / 2;
  const full = f >= 0.999, end = 2 * Math.PI * Math.min(f, 1);
  const steps = Math.max(2, Math.ceil(end / (Math.PI / 90)));
  let p = PathBuilder.stroke(STROKE).move_to(c, c - r);
  // ちょうど 1 周のときは、最後の点を打たずに閉じて、つなぎ目を出さない
  for (let i = 1; i <= (full ? steps - 1 : steps); i++) {
    const a = end * i / steps;
    p = p.line_to(c + r * Math.sin(a), c - r * Math.cos(a));
  }
  return (full ? p.close() : p).build();
}

// 図形: 再生（三角）、一時停止（縦棒 2 本）、終了の印（チェック）、設定モードの − と ＋
const U = ICON / 10; // 10 の枠で決めた座標を ICON の大きさに合わせる倍率
const box = (x0, y0, x1, y1) => [[x0 * U, y0 * U], [x1 * U, y0 * U], [x1 * U, y1 * U], [x0 * U, y1 * U]];
const SHAPES = {
  play: () => PathBuilder.fill().add_polygon([[2 * U, 0.5 * U], [9.5 * U, 5 * U], [2 * U, 9.5 * U]], true).build(),
  pause: () => PathBuilder.fill().add_polygon(box(1.5, 1, 4, 9), true).add_polygon(box(6, 1, 8.5, 9), true).build(),
  check: () => PathBuilder.stroke(1.8).move_to(1.5 * U, 5.5 * U).line_to(4 * U, 8 * U).line_to(8.5 * U, 2 * U).build(),
  minus: () => PathBuilder.fill().add_polygon(box(1, 4, 9, 6), true).build(),
  // ＋ は 1 つの十字形として描く（横棒と縦棒を重ねると、重なった中央が抜けて描かれる）
  plus: () => PathBuilder.fill().add_polygon([[4, 1], [6, 1], [6, 4], [9, 4], [9, 6], [6, 6], [6, 9], [4, 9], [4, 6], [1, 6], [1, 4], [4, 4]]
    .map(([x, y]) => [x * U, y * U]), true).build(),
};
const paint = (path, color) => window.paint_path(path, color).absolute().top(0).left(0).size_full();

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const f = find(child, id); if (f) return f; }
  return null;
}
// サイドバーを細く畳んだときは時刻だけを小さく出す
const sidebarWidth = () => find(layout(), "sidebar")?.size?.px ?? Infinity;

export default class Clock extends View {
  init(_props, cx) {
    this.minute = null;
    this.timer = loadTimer();
    this.minutes = loadMinutes();
    this.editing = false; // 設定モード（長さを変えている最中）
    this.editedAt = 0;    // 設定モードで最後に操作した時刻
    if (checking()) return;
    // 時計は秒を表示しないので、分が変わったときだけ描き直す。
    // タイマーが動いている間だけ、残り時間のために毎秒描き直す。
    cx.timer.every(1000, (cx) => {
      const now = new Date(), key = now.getHours() * 60 + now.getMinutes();
      let redraw = key !== this.minute;
      this.minute = key;
      if (this.timer.state === "running") {
        redraw = true;
        if (this.left(Date.now()) <= 0) this.finish();
      }
      // 設定モードは、しばらく何も押さなければ自動で抜ける（選んだ長さは押すたびに保存済み）
      if (this.editing && Date.now() - this.editedAt >= EDIT_IDLE_MS) {
        this.editing = false;
        redraw = true;
      }
      // 窓が見えていない間は描き直さない（時間の判定は上で済んでいる）。見えるようになれば render が読んで描き直す
      if (redraw && appWindow()?.visible !== false) cx.notify();
    });
  }

  save(next) {
    this.timer = next;
    if (!checking()) localStorage.setItem(STORE, JSON.stringify(next));
  }

  // 残り時間（ミリ秒）
  left(now) {
    const s = this.timer;
    if (s.state === "running") return Math.max(0, s.endAt - now);
    if (s.state === "paused") return s.left;
    return s.state === "done" ? 0 : this.lengthMs();
  }

  finish() {
    const minutes = Math.floor((this.timer.total ?? this.lengthMs()) / MINUTE);
    this.save({ state: "done" });
    this.setMinutes(DEFAULT_MIN); // 変えた長さはその 1 回かぎり。終わったら既定の長さに戻す
    notify({ title: "集中タイマー終了", body: `${minutes} 分経った。区切りがよければ休憩を。`, level: "success" });
    playSound("done");
  }

  // 時間の数字を押したとき: 設定モードに入る / 抜ける。動いている最中は何もしない
  toggleEditing() {
    if (this.timer.state === "running") return;
    this.editing = !this.editing;
    this.editedAt = Date.now();
    // 設定を変えるなら、止まっている回（一時停止・終了後）は捨てて最初からにする
    if (this.editing && this.timer.state !== "idle") this.save({ state: "idle" });
  }

  // 設定した長さ（ミリ秒）。秒単位に丸めて、99:59 のような端数でも計算の誤差が表示に出ないようにする
  lengthMs() {
    return Math.round(this.minutes * 60) * 1000;
  }

  // 設定モードの − / ＋: 5 分刻みの次の区切りへ動かす（99:59 から − を押すと 95 分）
  step(direction) {
    const m = this.minutes / STEP_MIN;
    this.setMinutes((direction > 0 ? Math.floor(m) + 1 : Math.ceil(m) - 1) * STEP_MIN);
  }

  // 長さを決める（5 分〜99:59 の範囲に収める）
  setMinutes(minutes) {
    this.minutes = Math.max(MIN_MIN, Math.min(MAX_MIN, minutes));
    this.editedAt = Date.now(); // 押している間は設定モードを続ける
    if (!checking()) localStorage.setItem(STORE_MIN, String(this.minutes));
  }

  // リセット: 最初の状態に戻し、長さも既定に戻す
  reset() {
    this.save({ state: "idle" });
    this.setMinutes(DEFAULT_MIN);
  }

  // 開始 / 一時停止 / 再開。終わったあとに押すと、もう 1 回最初から始まる
  toggle() {
    const now = Date.now(), s = this.timer;
    const total = this.lengthMs();
    if (s.state === "running") this.save({ state: "paused", left: this.left(now), total: s.total ?? total });
    else if (s.state === "paused") this.save({ state: "running", endAt: now + s.left, total: s.total ?? total });
    else this.save({ state: "running", endAt: now + total, total });
  }

  // 設定モードの − / ＋（direction: -1 で減らす、1 で増やす）
  stepButton(t, shape, direction) {
    return div().id(`focus-${shape}`).w(22).h(ROW_H).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .accessibility_label(`${STEP_MIN} 分${direction > 0 ? "増やす" : "減らす"}`) // ツールチップは出さない（読み上げ用の名前だけ持たせる）
      .on_click((_e, cx) => { this.step(direction); cx.notify(); })
      .child(div().relative().size(ICON).child(paint(SHAPES[shape](), t.accent)));
  }

  focusTimer(t) {
    // 設定モードの間は必ず待機の状態: 入るときに toggleEditing が待機に戻し、輪を押すと先に設定モードを抜けるため
    const s = this.timer, left = this.left(Date.now());
    const running = s.state === "running", editing = this.editing;
    const done = s.state === "done", stopped = done || s.state === "paused"; // 止まっている間はリセットできる
    const total = s.total ?? this.lengthMs();
    const secs = Math.ceil(left / 1000);
    // 終了の色は緑。テーマの done は青で、動作中（accent）と見分けがつかないため
    const finished = t.ansi2 ?? t.done;

    // 輪: 押すと開始 / 一時停止 / 再開（終了後はもう 1 回）。中の記号が「押すと何が起きるか」を表す
    // 設定モードの間も、輪は待機のときと同じ見た目のままにする（青くすると動いているように見える）
    const color = running ? t.accent : done ? finished : t.muted;
    const arc = done ? ringPath(1) : s.state === "idle" ? null : ringPath(left / total);
    const shape = running ? "pause" : done ? "check" : "play";
    const shapeColor = running ? t.accent : done ? finished : s.state === "paused" ? t.foreground : t.muted;
    const ring = div().id("focus-ring").relative().size(RING).flex_none().rounded(RING / 2).cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .accessibility_label(running ? "一時停止" : s.state === "paused" ? "再開" : "集中タイマーを開始")
      .on_click((_e, cx) => { this.editing = false; this.toggle(); cx.notify(); })
      .child(paint(ringPath(1), t.border))
      .when(Boolean(arc), (el) => el.child(paint(arc, color)))
      .child(div().absolute().top(0).left(0).size_full().flex().items_center().justify_center()
        .child(div().relative().size(ICON).child(paint(SHAPES[shape](), shapeColor))));

    // 残り時間の数字: 押すと設定モードに入る / 抜ける。動いている最中は押せない
    const time = div().id("focus-time").px(3).rounded(4).font_family(MONO()).text_size(13).font_semibold()
      .text_color(editing ? t.accent : s.state === "idle" ? t.muted : t.foreground)
      .when(!running, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover))
        .on_click((_e, cx) => { this.toggleEditing(); cx.notify(); }))
      .accessibility_label(editing ? "長さの設定を終える" : "タイマーの長さを変える")
      .child(`${two(Math.floor(secs / 60))}:${two(secs % 60)}`);

    // 数字の下の行。高さと右端をどの状態でも同じにして、数字がずれないようにする
    //   設定モード: − / ＋（5 分刻み）
    //   止まっている間: 「リセット」（押すと最初の状態に戻る）
    //   それ以外: 状態の文字
    const word = div().id("focus-word").px(3).text_size(10.5);
    const row = h_flex().h(ROW_H).flex_none().items_center().justify_end();
    const bottom = editing
      ? row.gap(2)
        .child(this.stepButton(t, "minus", -1))
        .child(this.stepButton(t, "plus", 1))
      : row.child(stopped
        ? word.text_color(t.dim).underline().cursor_pointer().hover((st) => st.text_color(t.foreground))
          .accessibility_label("タイマーをリセット")
          .on_click((_e, cx) => { this.reset(); cx.notify(); })
          .child("リセット")
        : word.text_color(running ? t.accent : t.dim).child(running ? "残り" : "待機"));

    // 設定モードは、タイマーの外側のどこかを押しても抜ける（数字をもう一度押す・輪を押して開始する、でも抜ける）
    return h_flex().id("focus-timer").flex_none().gap(6).items_center()
      .when(editing, (el) => el.on_mouse_down_out((_e, cx) => { this.editing = false; cx.notify(); }))
      .child(v_flex().w(TEXT_W).flex_none().items_end().gap(1).child(time).child(bottom))
      .child(ring);
  }

  render() {
    const t = theme(), now = new Date();
    appWindow()?.visible; // 読んでおくと、窓が見えるようになったときに描き直される
    const h = two(now.getHours()), m = two(now.getMinutes());
    if (sidebarWidth() < 160) {
      return v_flex().size_full().items_center().justify_center()
        .child(div().font_family(MONO()).text_size(11).font_semibold().text_color(t.muted).child(`${h}:${m}`));
    }
    const date = `${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAYS[now.getDay()]}曜日`;
    // 上の Spaces の一覧との区切り線はレイアウト（layouts/mine.json）が引くので、ここでは見出しだけ描く。
    // 見出しは下の Claude usage と同じ体裁にそろえる
    return v_flex().size_full().px(16).justify_center()
      .child(div().h(18).flex_none().text_size(11.5).font_medium().text_color(t.dim).child("Time"))
      .child(h_flex().flex_none().items_center().justify_between()
        .child(v_flex().flex_none().justify_center().gap(1)
          .child(h_flex().h(DIGIT_H).flex_none().items_center()
            .font_family(MONO()).text_size(TIME_PT).line_height(`${DIGIT_H}px`).font_semibold().text_color(t.foreground)
            .child(digit("clock-h1", Number(h[0]))).child(digit("clock-h2", Number(h[1])))
            .child(div().w(DIGIT_W).h(DIGIT_H).flex_none().flex().items_center().justify_center().child(":"))
            .child(digit("clock-m1", Number(m[0]))).child(digit("clock-m2", Number(m[1]))))
          .child(div().text_size(11.5).text_color(t.dim).child(date)))
        .child(this.focusTimer(t)));
  }
}
