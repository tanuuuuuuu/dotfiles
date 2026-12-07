// キーひとつで、いまのタブに「コミットしていない変更」の差分（Git Diff）を出し入れする。
//
// Git Diff は「依頼を共有の値 git-diff.open に置く → ペインを開く」の 2 手で開く作りで、
// キーには命令を 1 つしか割り当てられない。そこでこの mod が 2 手をまとめる
// （Files パネルが差分を開くときの手順、file-explorer/ops.js の openPane と同じ）。
// もう一度押すと、そのタブの Git Diff を閉じる。
//
// 画面には何も描かない。レイアウト mine.json の高さ 0 のブロック diff-keys に置いて、
// サイドバーや右パネルを隠していてもキー（diff-key.toggle）を受け取れるようにしている。
import { View, div } from "gpui-kit";
import { nextCommand, focused, panes, spaces, exec, run, setShared, notify, checking } from "herdr";

const DIFF = "git-diff";

export default class DiffKey extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "toggle") await this.toggle().catch((e) => this.fail(String(e?.message ?? e)));
        cx.notify();
      }
    });
  }

  fail(body) {
    notify({ title: "差分を開けません", body, level: "warning" });
  }

  async toggle() {
    const at = focused(), tab = at?.tab;
    if (!tab) return;
    const here = panes().filter((p) => p.tab === tab);
    const open = here.find((p) => p.mod === DIFF);
    if (open) return run("pane.close", { pane: open.pane });

    // どのリポジトリか: フォーカスしているターミナルのいる場所（無ければスペースのフォルダ）から上へ探す
    const space = spaces().find((s) => s.id === at.space);
    const cwd = at.cwd ?? space?.folder, on = space?.machine ?? null;
    if (!cwd) return this.fail("いまの場所が分かりません");
    const root = (await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on })).stdout.trim();
    if (!root) return this.fail(`Git のリポジトリではありません: ${cwd}`);

    const beside = here.find((p) => p.pane === at.pane) ?? here[0];
    if (!beside) return;
    setShared(`${DIFF}.open`, { root, on, source: { kind: "work" }, tab, at: Date.now() });
    run("pane.split", { pane: beside.pane, direction: "right", mod: DIFF, props: { tab } });
  }

  render() {
    return div();
  }
}
