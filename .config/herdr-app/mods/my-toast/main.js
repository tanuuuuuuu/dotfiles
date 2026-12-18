// 通知（エージェントが終わった・入力を待っている、など）を、画面の左下に出す。
// レイアウト mine.json の "toast" にこの mod を指定してあり、同梱の toast の代わりに呼ばれる。
//
// なぜ左下か: 同梱の通知は画面の右下に出る。そこにはアプリ内ブラウザ（別の窓を Herdr の上に重ねている。
// ~/dotfiles/herdr-browser）が居て、通知はその下に隠れてしまう。以前は通知が出るたびにブラウザのほうを
// 数秒隠していたが、読んでいる最中に消えるのは困るので、通知のほうを重ならない場所へ移した。
//
// 通知を出す場所は Herdr が決めていて、この mod からは動かせない。そこで 2 役を 1 つの mod でこなす:
//   1. Herdr に呼ばれたとき（props に moved が無い）… その通知をすぐ閉じ、同じ中身を「窓」として左下に開き直す
//   2. 開き直されたとき（props.moved がある）      … 通知を描く。時間が来るか、押されたら閉じる
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, openOverlay, closeOverlay, run, theme, settings, checking } from "herdr";

const MOD = "my-toast";   // この mod の名前。mine.json の "toast" と herdr-browser/dock.js の PASSIVE にも同じ名前がある
const W = 340, H = 72;    // 同梱の通知と同じ大きさ
const EDGE = 16, GAP = 8; // 画面の端からの空きと、通知どうしの間
const SHOW_MS = 5000;     // 出しておく時間（通知に timeout の指定が無いとき。同梱と同じ）
const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };

// 通知が続けて来たら上へ積む。段（0 がいちばん下）ごとに「いつまで使っているか」を覚えておく
const busyUntil = new Map();
function takeSlot(ms) {
  const now = Date.now();
  let slot = 0;
  while ((busyUntil.get(slot) ?? 0) > now) slot++;
  busyUntil.set(slot, now + ms);
  return slot;
}

export default class MyToast extends View {
  init(_props, cx) {
    if (checking()) return;
    const p = props() ?? {};
    const ms = Number(p.timeout) > 0 ? Number(p.timeout) : SHOW_MS;
    if (p.moved) { cx.timer.after(ms, () => this.close()); return; }

    // 役 1: 右下に出かかった通知を閉じ、左下に開き直す。
    // at はウィンドウの中の位置（画面上の長さ）、width / height は mod が書く長さなので、位置だけ拡大率を掛ける
    const { overlay, ...rest } = p;
    closeOverlay(overlay);
    const slot = takeSlot(ms);
    const zoom = Number(settings()?.zoom) || 1;
    const bottom = window.viewport_size().height;
    openOverlay({
      mod: MOD, kind: "window", width: W, height: H,
      at: { x: EDGE * zoom, y: bottom - (EDGE + H + slot * (H + GAP)) * zoom },
      props: { ...rest, moved: true, slot },
    });
  }

  close() {
    const p = props() ?? {};
    busyUntil.delete(p.slot);
    closeOverlay(p.overlay);
  }

  render() {
    const p = props() ?? {};
    if (!p.moved) return div(); // 役 1 は何も描かない（すぐ閉じる）
    const t = theme();
    const line = (value) => div().truncate().child(String(value).split("\n", 1)[0]);
    return h_flex()
      .id("my-toast")
      .size_full()
      .px(18)
      .gap(12)
      .items_center()
      .bg(t.popover)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {}); // 押すと、そのエージェントへ移る
        this.close();
      })
      .child(p.icon ? image(p.icon).w(18).h(18).flex_none() : div().size(8).rounded(4).flex_none().bg(t[DOT[p.level] ?? "accent"]))
      .child(
        v_flex()
          .flex_1()
          .overflow_hidden()
          .child(line(p.title ?? "").font_semibold().text_size(13).text_color(t.foreground))
          .when(Boolean(p.body), (el) => el.child(line(p.body).text_size(12).text_color(t.muted))),
      );
  }
}
