// サイドバーに置くデジタル時計と集中タイマー。
// 上に区切り線と見出し「Time」（下の Claude usage と同じ体裁）。
// 左: 大きな時刻（時:分）と、その下に小さく日付と曜日。
//     アプリを全画面で使うと macOS のメニューバーの時計が隠れるので、その代わり。
// 右: 押したときだけ動く 25 分の集中タイマー。ドーナツ型の輪が残り時間を表す。
//     自動では始まらず、繰り返しもしない。終わったら通知と音を 1 回出して止まる。
//     輪の中の時間を押すと設定モードになり、− / ＋ で長さを 5 分刻みで変えられる（既定 25 分）。
import { View, div, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, settings, layout, checking, notify, playSound } from "herdr";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
const two = (n) => String(n).padStart(2, "0");
// 使用量ウィジェットの数字と同じ等幅フォント
const MONO = () => settings()?.font_family ?? "JetBrains Mono";

// 時刻の文字の大きさ、数字 1 桁ぶんの枠（その等幅数字が入る大きさ）、切り替わりにかける時間
const TIME_PT = 28, DIGIT_W = 18, DIGIT_H = 34, ROLL_MS = 450;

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
const DEFAULT_MIN = 25, STEP_MIN = 5, MIN_MIN = 5, MAX_MIN = 120;
const STORE = "focus-timer";         // localStorage のキー。アプリを再起動しても続きから動く
const STORE_MIN = "focus-minutes";   // 設定した長さ（分）
const RING = 44, STROKE = 4; // 輪の外径と線の太さ
const ICON = 10;             // ボタンの中の図形の大きさ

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

// 残り時間の割合 f（1 = 満タン、0 = 空）ぶんの円弧。12 時の位置から時計回りに描く
function ringPath(f) {
  const c = RING / 2, r = c - STROKE / 2;
  const p = PathBuilder.stroke(STROKE);
  if (f <= 0) return null;
  // ちょうど 1 周は始点と終点が重なって描けないので、半円 2 つに分ける
  if (f >= 0.999) return p.move_to(c, c - r).arc_to(r, r, 0, false, true, c, c + r).arc_to(r, r, 0, false, true, c, c - r).build();
  const a = 2 * Math.PI * f;
  return p.move_to(c, c - r).arc_to(r, r, 0, f > 0.5, true, c + r * Math.sin(a), c - r * Math.cos(a)).build();
}

// ボタンの図形: 再生（三角）、一時停止（縦棒 2 本）、リセット（四角）、設定モードの − と ＋
const SHAPES = {
  play: () => PathBuilder.fill().add_polygon([[1.5, 0.5], [ICON - 0.5, ICON / 2], [1.5, ICON - 0.5]], true).build(),
  pause: () => PathBuilder.fill()
    .add_polygon([[1.5, 1], [4, 1], [4, ICON - 1], [1.5, ICON - 1]], true)
    .add_polygon([[6, 1], [8.5, 1], [8.5, ICON - 1], [6, ICON - 1]], true).build(),
  reset: () => PathBuilder.fill().add_polygon([[1.5, 1.5], [ICON - 1.5, 1.5], [ICON - 1.5, ICON - 1.5], [1.5, ICON - 1.5]], true).build(),
  minus: () => PathBuilder.fill().add_polygon([[1, 4], [ICON - 1, 4], [ICON - 1, 6], [1, 6]], true).build(),
  plus: () => PathBuilder.fill()
    .add_polygon([[1, 4], [ICON - 1, 4], [ICON - 1, 6], [1, 6]], true)
    .add_polygon([[4, 1], [6, 1], [6, ICON - 1], [4, ICON - 1]], true).build(),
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
      if (redraw) cx.notify();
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
    return s.state === "done" ? 0 : this.minutes * MINUTE;
  }

  finish() {
    const minutes = Math.round((this.timer.total ?? this.minutes * MINUTE) / MINUTE);
    this.save({ state: "done" });
    notify({ title: "集中タイマー終了", body: `${minutes} 分経った。区切りがよければ休憩を。`, level: "success" });
    playSound("done");
  }

  // 輪の中の時間を押したとき: 設定モードに入る / 抜ける。動いている最中は何もしない
  toggleEditing() {
    if (this.timer.state === "running") return;
    this.editing = !this.editing;
    // 設定を変えるなら、止まっている回（一時停止・終了後）は捨てて最初からにする
    if (this.editing && this.timer.state !== "idle") this.save({ state: "idle" });
  }

  // 設定モードの − / ＋: 5 分刻みで、5〜120 分の範囲
  step(delta) {
    this.minutes = Math.max(MIN_MIN, Math.min(MAX_MIN, this.minutes + delta));
    if (!checking()) localStorage.setItem(STORE_MIN, String(this.minutes));
  }

  // 開始 / 一時停止 / 再開。終わったあとに押すと、もう 1 回最初から始まる
  toggle() {
    const now = Date.now(), s = this.timer;
    const total = this.minutes * MINUTE;
    if (s.state === "running") this.save({ state: "paused", left: this.left(now), total: s.total ?? total });
    else if (s.state === "paused") this.save({ state: "running", endAt: now + s.left, total: s.total ?? total });
    else this.save({ state: "running", endAt: now + total, total });
  }

  button(t, id, shape, label, action) {
    return div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
      .hover((s) => s.bg(t.hover)).accessibility_label(label) // ツールチップは出さない（読み上げ用の名前だけ持たせる）
      .on_click((_e, cx) => { action(); cx.notify(); })
      .child(div().relative().size(ICON).child(paint(SHAPES[shape](), t.muted)));
  }

  focusTimer(t) {
    const s = this.timer, left = this.left(Date.now());
    const running = s.state === "running", editing = this.editing && !running;
    const total = s.total ?? this.minutes * MINUTE;
    const color = editing || running ? t.accent : s.state === "done" ? t.done : t.muted;
    const arc = editing || s.state === "done" ? ringPath(1) : ringPath(left / total);
    const secs = Math.ceil(left / 1000);
    // 輪（時間の表示）を押すと設定モードに入る。動いている最中は押せない
    const ring = div().id("focus-ring").relative().size(RING).flex_none().rounded(RING / 2)
      .when(!running, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover))
        .on_click((_e, cx) => { this.toggleEditing(); cx.notify(); }))
      .accessibility_label(editing ? "長さの設定を終える" : "タイマーの長さを変える")
      .child(paint(ringPath(1), t.hover))
      .when(Boolean(arc), (el) => el.child(paint(arc, color)))
      .child(div().absolute().top(0).left(0).size_full().flex().items_center().justify_center()
        .font_family(MONO()).text_size(10).font_semibold().text_color(editing ? t.accent : s.state === "idle" ? t.muted : t.foreground)
        .child(`${two(Math.floor(secs / 60))}:${two(secs % 60)}`));
    const buttons = editing
      ? h_flex().gap(1).items_center()
        .child(this.button(t, "focus-minus", "minus", `${STEP_MIN} 分減らす`, () => this.step(-STEP_MIN)))
        .child(this.button(t, "focus-plus", "plus", `${STEP_MIN} 分増やす`, () => this.step(STEP_MIN)))
      : h_flex().gap(1).items_center()
        .child(this.button(t, "focus-toggle", running ? "pause" : "play", running ? "一時停止" : s.state === "paused" ? "再開" : "集中タイマーを開始", () => { this.editing = false; this.toggle(); }))
        .when(s.state !== "idle", (el) => el.child(this.button(t, "focus-reset", "reset", "リセット", () => this.save({ state: "idle" }))));
    return h_flex().flex_none().gap(6).items_center()
      .child(buttons)
      .child(ring);
  }

  render() {
    const t = theme(), now = new Date();
    const h = two(now.getHours()), m = two(now.getMinutes());
    if (sidebarWidth() < 160) {
      return v_flex().size_full().items_center().justify_center()
        .child(div().font_family(MONO()).text_size(11).font_semibold().text_color(t.muted).child(`${h}:${m}`));
    }
    const date = `${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAYS[now.getDay()]}曜日`;
    // 上の Spaces の一覧とは線で区切り、見出しは下の Claude usage と同じ体裁にそろえる
    return v_flex().size_full().px(16).justify_center().border_t(1).border_color(t.border)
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
