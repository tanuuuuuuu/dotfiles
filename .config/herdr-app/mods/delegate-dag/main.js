// サブエージェントへ委譲したタスクを、依存関係の図（DAG）で見せる全体表示。
// 左から右へ「先にやるもの → 後にやるもの」の順に列を並べ、依存を矢印でつなぐ。
//
// 図の中身はこの mod では決めない。~/dotfiles/bin/delegate-dag が
//   - 依存: メインセッションが登録した計画（delegate-dag plan）
//   - 進捗: Claude Code が残すサブエージェントの記録
// を突き合わせて JSON にしたもの（delegate-dag status）を、開いている間 2 秒ごとに読んで描くだけ。
// 開いたときにフォーカスしていたターミナルの計画を出す。無ければ、いちばん新しい計画を出す。
// どのカードにも、そのタスクをやるモデルの札を出す（動く前は予定、動いた後は実際のモデル）。
// 進捗率は、担当が delegate-dag progress で知らせた「終えた手順の数/全体の数」を棒で出す。
// いちばん左には、計画を立てたメインセッションのカードが自動で付く（delegate-dag が足す）。
import { View, div, svg, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, settings, home, exec, focused, checking } from "herdr";
import { place, edgePath, arrowHead, CARD_W, CARD_H } from "./graph.js";

const TOOL = () => `${home()}/dotfiles/bin/delegate-dag`;
const POLL_MS = 2000;
const STALE_S = 180; // 実行中なのに記録がこの秒数動かなければ、「動きなし」と色を変えて知らせる
const MONO = () => settings()?.font_family ?? "JetBrains Mono";
const CARD_PX = 12; // カードの左右の余白

const LABEL = { done: "完了", running: "実行中", ready: "着手できる", waiting: "依存の完了待ち" };

function span(seconds) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}秒`;
  if (s < 3600) return `${Math.floor(s / 60)}分${String(s % 60).padStart(2, "0")}秒`;
  return `${Math.floor(s / 3600)}時間${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}分`;
}
const clock = (epoch) => {
  const d = new Date(epoch * 1000), two = (n) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

export default class DelegateDag extends View {
  init(_props, cx) {
    this.plan = null;      // delegate-dag status の plan
    this.error = null;     // 読めなかったときの理由
    this.loaded = false;
    this.other = false;    // フォーカス中のターミナルではない計画を出している
    this.terminal = focused()?.terminal ?? null;
    if (checking()) return;
    cx.timer.every(POLL_MS, (cx) => this.refresh(cx));
    this.refresh(cx);
  }

  refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        let plan = this.terminal ? await this.read(["--terminal", this.terminal]) : null;
        this.other = !plan;
        plan ??= await this.read([]);
        this.plan = plan;
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.loaded = true;
      this.busy = false;
      cx.notify();
    });
  }

  async read(args) {
    const r = await exec(TOOL(), ["status", ...args], { timeout: 5000 });
    if (r.code !== 0) throw new Error(r.stderr.trim() || `delegate-dag が失敗しました（${r.code}）`);
    return JSON.parse(r.stdout).plan;
  }

  // 状態ごとの色。完了はテーマの done が実行中と同じ青なので、緑（ansi2）にして見分ける
  color(t, status) {
    return { done: t.ansi2, running: t.working, ready: t.foreground, waiting: t.dim }[status] ?? t.dim;
  }

  mark(t, status) {
    const c = this.color(t, status);
    const slot = div().w(14).h(14).flex_none().flex().items_center().justify_center();
    if (status === "running") return slot.child(svg("mods/workspace-chrome/spinner.svg").size(13).text_color(c).spin(900));
    if (status === "done") return slot.child(div().text_size(13).text_color(c).child("✓"));
    return slot.child(div().w(9).h(9).rounded(5).border(1.5).border_color(c));
  }

  // カード 1 枚。行の数と高さはどの状態でも同じにして、状態が変わっても中身が動かないようにする。
  //   1 行目: 状態の印、id、右に状態とかかった時間
  //   2 行目: 題名
  //   3 行目: モデルの札、その右に「いま何をしているか」（担当が知らせた手順。止まっていれば警告）
  //   4 行目: 進捗率の棒
  card(t, task, at, now) {
    const c = this.color(t, task.status), waiting = task.status === "waiting";
    const running = task.status === "running", done = task.status === "done";
    const quiet = running && task.last ? now - task.last : 0;
    const stalled = quiet > STALE_S;
    const time = running && task.started ? span(now - task.started)
      : done && task.started ? span(task.last - task.started) : "";
    const p = task.progress;
    // 手順をすべて終えても、担当が報告を書き終えるまでは実行中のまま（次のタスクはまだ始められない）。
    // 担当の言葉（「完了」など）をそのまま出すと、実行中の色と食い違って見えるので、言い換える
    const step = p && p.done >= p.total ? "報告をまとめ中" : p?.step;
    const doing = stalled ? `${Math.floor(quiet / 60)}分 動きなし` // 札の横に収まるよう、短い言葉で出す
      : running && p ? `${p.done}/${p.total} ${step}`.trim() : "";
    const detail = [doing, task.runs > 1 ? `${task.runs} 回目` : ""].filter(Boolean).join(" · ");
    return v_flex().id(`card-${task.id}`).absolute().left(at.x).top(at.y).w(CARD_W).h(CARD_H)
      .px(CARD_PX).py(9).gap(3).rounded(9).bg(t.background)
      .border(1).border_color(running ? c : t.border)
      .when(waiting, (el) => el.opacity(0.6))
      .child(h_flex().items_center().gap(6)
        .child(this.mark(t, task.status))
        .child(div().font_family(MONO()).text_size(11).text_color(t.muted).child(task.root ? "メインセッション" : task.id))
        .child(div().flex_1())
        .child(div().text_size(11).text_color(c).child([LABEL[task.status] ?? task.status, time].filter(Boolean).join(" · "))))
      .child(div().text_size(13).font_semibold().truncate().child(task.title))
      .child(h_flex().items_center().gap(7).h(18)
        .child(this.model(t, task))
        .child(div().text_size(11).text_color(stalled ? t.blocked : t.dim).truncate().child(detail)))
      .child(this.bar(t, task, c));
  }

  // 進捗率の棒。完了は端まで、実行中は担当が知らせた割合まで塗る。
  // 知らせが無い実行中のタスクと、まだ動いていないタスクは、空の棒のままにする（割合を作らない）。
  bar(t, task, color) {
    const p = task.progress;
    const ratio = task.status === "done" ? 1 : task.status === "running" && p ? p.done / p.total : 0;
    const width = CARD_W - CARD_PX * 2 - 2; // カードの枠線の分を引く
    return div().mt(4).w(width).h(3).flex_none().rounded(2).bg(t.border).overflow_hidden()
      .child(div().h(3).w(Math.round(width * ratio)).rounded(2).bg(color));
  }

  // モデルの札。どのカードにも同じ位置に出す。まだ動いていないタスクは枠だけの薄い札、
  // 動いたタスク（実行中・完了）は塗った札にする。
  model(t, task) {
    const pill = div().flex_none().px(6).h(17).rounded(4).flex().items_center()
      .font_family(MONO()).text_size(10).border(1);
    if (!task.model) return pill.border_color(t.border).text_color(t.dim).child("モデル未指定");
    return task.status === "ready" || task.status === "waiting"
      ? pill.border_color(t.border).text_color(t.muted).child(task.model)
      : pill.border_color(t.raised).bg(t.raised).text_color(t.foreground).child(task.model);
  }

  graph(t, plan) {
    const now = Date.now() / 1000;
    const { at, width, height } = place(plan.tasks);
    const status = Object.fromEntries(plan.tasks.map((k) => [k.id, k.status]));
    // 矢印: 先のタスクが終わっていれば緑、まだなら薄い線
    const lines = [];
    for (const task of plan.tasks) {
      for (const need of task.needs) {
        const color = status[need] === "done" ? t.ansi2 : t.input;
        lines.push(window.paint_path(edgePath(at[need], at[task.id]), color).absolute().top(0).left(0).size_full());
        lines.push(window.paint_path(arrowHead(at[task.id]), color).absolute().top(0).left(0).size_full());
      }
    }
    return div().id("dag-scroll").flex_1().min_h(0).overflow_scrollbar()
      .child(div().relative().w(width).h(height).flex_none()
        .children(lines)
        .children(plan.tasks.map((task) => this.card(t, task, at[task.id], now))));
  }

  header(t, plan) {
    // 先頭の「計画を立てる」（root）は自動で置いたものなので、数には入れない
    const tasks = plan.tasks.filter((k) => !k.root);
    const n = (s) => tasks.filter((k) => k.status === s).length;
    const parts = [`${n("done")} / ${tasks.length} 完了`];
    if (n("running")) parts.push(`${n("running")} 実行中`);
    if (n("ready")) parts.push(`${n("ready")} 着手できる`);
    const where = [plan.terminal, plan.cwd?.replace(home(), "~"), plan.created ? `${clock(plan.created)} 登録` : ""].filter(Boolean).join(" · ");
    return h_flex().flex_none().items_center().gap(12).px(20).h(52).border_b(1).border_color(t.border)
      .child(div().text_size(15).font_semibold().truncate().child(plan.title || "委譲したタスク"))
      .child(div().text_size(12).text_color(t.muted).flex_none().child(parts.join(" · ")))
      .child(div().flex_1())
      .when(this.other, (el) => el.child(div().text_size(11).text_color(t.blocked).flex_none().child("このターミナルの計画ではありません")))
      .child(div().text_size(11).text_color(t.dim).flex_none().child(where));
  }

  message(t, title, body) {
    return v_flex().flex_1().items_center().justify_center().gap(8)
      .child(div().text_size(15).font_semibold().child(title))
      .child(div().text_size(12).text_color(t.muted).child(body));
  }

  render(_cx) {
    const t = theme();
    const root = v_flex().id("delegate-dag").size_full().min_h(0).bg(t.popover).text_color(t.foreground);
    if (this.error) return root.child(this.message(t, "進捗を読めませんでした", this.error));
    if (!this.loaded) return root;
    if (!this.plan) {
      return root.child(this.message(t, "登録された計画がありません",
        "/delegate で委譲を始めると、メインセッションが delegate-dag plan で計画を登録します"));
    }
    return root.child(this.header(t, this.plan)).child(this.graph(t, this.plan));
  }
}
