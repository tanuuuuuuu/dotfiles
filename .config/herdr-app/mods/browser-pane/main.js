// アプリ内ブラウザの「置き場所」になる列。ここ自体は何も表示しない。
// 本物の Chromium の窓（別のプログラム ~/dotfiles/herdr-browser）が、この列の位置にぴったり重なって表示される。
// この mod の役目は 3 つ:
//   1. 列を目印の色で塗る。ブラウザ側は、アプリの画面を撮ってこの色の四角を探し、重ねる位置を知る
//      （mod は「自分がウィンドウのどこにあるか」を知れないので、計算ではなく測ってもらう）。
//      目印の色は背景色とほぼ同じ（青が 1 だけ違う）なので、目には背景と区別がつかない
//   2. 列の様子を slot.json に書いて、ブラウザ側（herdr-browser/dock.js）へ知らせる。書く項目:
//        visible … 列が出ているか      size … 列の大きさ（画面上のポイント）      mark … 目印の色
//        shape   … レイアウト全体の形（大きさ込み）。変わったら、ブラウザ側は位置を測り直す
//        struct  … どの列が出ているか（大きさ抜き）。同じ間は、幅の変化をブラウザ側が計算で追える
//        px      … この列の幅、rightPx … 同じ行でこの列より右に出ている列の幅の合計（どちらもレイアウト上の長さ）
//        radius  … 角の丸み（画面上のポイント）
//   3. 列が出た瞬間にブラウザ本体を呼ぶ（herdr-browser open）。キー操作で列だけ出したときも、
//      本体が動いていなければここで起動する（既に動いていれば何も起きない）。
import { View, div } from "gpui-kit";
import { layout, layoutOptions, home, exec, readTextFile, writeTextFile, checking } from "herdr";

const NODE = "browser";   // レイアウト（layouts/mine.json）でのこの列の名前。herdr-browser/main.js の pane() も同じ名前で列を出し入れする
const MARK = "#101217";   // 目印の色（背景は #101216）。herdr-browser/calibrate.js にも予備として同じ値がある
const DIR = () => `${home()}/.local/state/herdr-browser`; // herdr-browser/main.js の STATE_DIR と同じ場所
const LAUNCHER = () => `${home()}/dotfiles/herdr-browser/herdr-browser`;

// レイアウトの木から id の列を探し、その列と親を返す（見つからなければ両方 null）
function find(node, id, parent = null) {
  if (node?.id === id) return { node, parent };
  for (const child of node?.children ?? []) { const f = find(child, id, node); if (f.node) return f; }
  return { node: null, parent: null };
}

// レイアウトの木を 1 本の文字列にする（h は隠れている列の印）。文字列どうしを比べるだけで「変わったか」が分かる。
//   withSize: true  … 各列の大きさも含める（shape）。パネルの開閉や幅の変更など、列の位置が変わりうる変化を検知する
//   withSize: false … どの列が出ているかだけ（struct）
function describe(node, withSize) {
  if (!node) return "";
  const id = node.id ?? "", hidden = node.hidden ? "h" : "";
  const head = withSize ? `${id}:${hidden}${JSON.stringify(node.size ?? null)}` : id + hidden;
  return `${head}(${(node.children ?? []).map((c) => describe(c, withSize)).join(",")})`;
}

// 同じ行で、この列より右に出ている列の幅の合計（レイアウト上の長さ）。これが変わると、この列の右端が動く
function rightPx(parent) {
  const siblings = parent?.children ?? [];
  const at = siblings.findIndex((c) => c.id === NODE);
  return siblings.slice(at + 1).filter((c) => !c.hidden).reduce((sum, c) => sum + (c.size?.px ?? 0), 0);
}

// 角の丸み（画面上のポイント）。ブラウザ側はこれと同じ丸みで自分の窓の角を丸める。
// 角丸は、レイアウトの「オプション」（設定画面の Pane gaps など）が選ばれた値ごとに付けている（layouts/mine.json の
// options.<名前>.set.<値>.browser.corners）。layout() が返すのはオプションを当てる前の形なので、いま選ばれている値
// （layoutOptions()）から自分で引く。最後に、レイアウト上の長さをアプリの拡大率で画面上の長さに換算する
function radius(tree, node, size) {
  let px = node?.corners?.radii?.[0] ?? 0;
  for (const [name, value] of Object.entries(layoutOptions() ?? {})) {
    px = tree?.options?.[name]?.set?.[String(value)]?.[NODE]?.corners?.radii?.[0] ?? px;
  }
  return px && size && node?.size?.px ? px * size.width / node.size.px : 0;
}

export default class BrowserPane extends View {
  init(_props, cx) {
    this.size = null; // この列の大きさ（描画後に分かる）
    this.sent = "";
    this.writing = false;
    this.wasVisible = false;
    if (checking()) return;
    cx.spawn(async () => { await exec("mkdir", ["-p", DIR()]).catch(() => null); });
    cx.timer.every(150, () => this.report());
  }

  // 状態が変わったときだけファイルに書く。
  // writeTextFile は「今の中身が expected と同じときだけ書く」仕組みなので、先に今の中身を読んでから渡す
  report() {
    if (this.writing) return;
    const tree = layout();
    const { node, parent } = find(tree, NODE);
    // 項目の意味はファイルの先頭を参照。順番も変えない（前回書いた文字列との比較で「変わったか」を見ているため）
    const state = {
      visible: Boolean(this.size) && !node?.hidden, size: this.size, mark: MARK,
      shape: describe(tree, true), struct: describe(tree, false),
      px: node?.size?.px ?? null, rightPx: rightPx(parent), radius: radius(tree, node, this.size),
    };
    if (state.visible && !this.wasVisible) exec(LAUNCHER(), ["open"], { timeout: 5000 }).catch(() => null);
    this.wasVisible = state.visible;
    const text = JSON.stringify(state);
    if (text === this.sent) return;
    this.writing = true;
    const path = `${DIR()}/slot.json`;
    readTextFile(path).then((now) => writeTextFile(path, text, now)).then(() => { this.sent = text; }, () => null)
      .then(() => { this.writing = false; this.report(); }); // 書いている間に変わっていたら、すぐ続けて書く
  }

  render() {
    return div().id("browser-slot").size_full().bg(MARK)
      .on_size_change((size, cx) => { this.size = size; this.report(); cx.notify(); }); // 幅が変わったらすぐ知らせる（ドラッグに追従させる）
  }
}
