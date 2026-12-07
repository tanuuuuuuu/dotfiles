// 命令 1 つでは足りないキー操作をまとめる。キーには命令を 1 つしか割り当てられないので、
// 2 手以上かかる操作はここに命令（my-keys.<名前>）として書き、keys.json から呼ぶ。
//
//   my-keys.diff     いまのタブに「コミットしていない変更」の差分（Git Diff）を出し入れする
//   my-keys.palette  入力を半角英数（ABC）にしてから、コマンドパレットを開く
//   my-keys.unread   入力待ち・未読（終わったがまだ見ていない）のエージェントへ飛ぶ
//
// 画面には何も描かない。レイアウト mine.json の高さ 0 のブロック my-keys に置いて、
// サイドバーや右パネルを隠していてもキーを受け取れるようにしている。
import { View, div } from "gpui-kit";
import { nextCommand, focused, panes, spaces, agents, exec, run, setShared, notify, checking } from "herdr";
import { nextUnread } from "./unread.js";

const DIFF = "git-diff";
const ABC = "com.apple.keylayout.ABC"; // .zshrc や Neovim の設定と同じ、半角英数の入力ソース

export default class MyKeys extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "diff") await this.diff().catch((e) => this.fail("差分を開けません", e));
        else if (command === "palette") this.palette();
        else if (command === "unread") this.unread();
        cx.notify();
      }
    });
  }

  fail(title, e) {
    notify({ title, body: String(e?.message ?? e), level: "warning" });
  }

  // パレットは待たせずにすぐ開く。入力の切り替え（macism、0.04 秒ほど）は並行して走らせる。
  // 日本語入力のままだと、打った文字が変換待ちになってコマンドを探せない。
  palette() {
    run("app.palette");
    exec("macism", [ABC]).catch((e) => this.fail("入力を半角英数にできません", e));
  }

  // アプリには「次へ／前へ」しか無いので、状態を見て飛び先を選ぶ（選び方は unread.js）
  unread() {
    const next = nextUnread(agents());
    if (next) run("agent.focus", { terminal: next.address });
    else notify({ title: "未読・入力待ちのエージェントはありません", timeout: 1500 });
  }

  // Git Diff は「依頼を共有の値 git-diff.open に置く → ペインを開く」の 2 手で開く作り
  // （Files パネルが差分を開くときの手順、file-explorer/ops.js の openPane と同じ）。
  // そのタブにもう開いていれば閉じる。
  async diff() {
    const at = focused(), tab = at?.tab;
    if (!tab) return;
    const here = panes().filter((p) => p.tab === tab);
    const open = here.find((p) => p.mod === DIFF);
    if (open) return run("pane.close", { pane: open.pane });

    // どのリポジトリか: フォーカスしているターミナルのいる場所（無ければスペースのフォルダ）から上へ探す
    const space = spaces().find((s) => s.id === at.space);
    const cwd = at.cwd ?? space?.folder, on = space?.machine ?? null;
    if (!cwd) throw new Error("いまの場所が分かりません");
    const root = (await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on })).stdout.trim();
    if (!root) throw new Error(`Git のリポジトリではありません: ${cwd}`);

    const beside = here.find((p) => p.pane === at.pane) ?? here[0];
    if (!beside) return;
    setShared(`${DIFF}.open`, { root, on, source: { kind: "work" }, tab, at: Date.now() });
    run("pane.split", { pane: beside.pane, direction: "right", mod: DIFF, props: { tab } });
  }

  render() {
    return div();
  }
}
