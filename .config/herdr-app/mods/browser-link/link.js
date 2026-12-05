// ターミナルのリンクを Cmd+クリックしたとき、決めたサイトだけをアプリ内のブラウザで開く。
// 対象のサイトは mod.json の link_handlers（Claude のアーティファクトと Zettelkasten の公開サイト）。
// それ以外のリンクはここに来ないので、今までどおり普段のブラウザで開く。
//
// アプリ内のブラウザは terminal-browser（ターミナルのペインの中に本物の Chromium を描くプログラム）。
// この mod の部品では Web ページを表示できない（アプリの仕様）ので、ターミナルのペインとして開く。
// タブごとにブラウザを 1 つ使い回す。最初のクリックでクリックしたペインの右にブラウザを開き、
// 2 つ目以降は同じブラウザの新しいタブとして開く。
import { exec, panes, terminals, run } from "herdr";

const BROWSER = "terminal-browser";
// TERM_PROGRAM を外して呼ぶ。アプリのターミナルは TERM_PROGRAM=ghostty を名乗るので、付けたままだと
// terminal-browser が「Ghostty の中にいる」と誤認して、一覧やタブ追加が失敗する（zenbu-labs/terminal-browser#291）。
const browser = (args) => exec("/usr/bin/env", ["-u", "TERM_PROGRAM", BROWSER, ...args], { timeout: 10000 });

// そのタブで動いているブラウザを探す。見つかれば { key, terminal }、無ければ null。
// terminal-browser はアプリのペインを知らないので、端末の接続口（tty）で突き合わせる:
// ブラウザ一覧の tty と、そのタブの各ターミナルで動いているプログラムの tty が同じなら、そのペインのブラウザ。
async function browserIn(tab, browsers) {
  if (!browsers.length) return null;
  const pids = new Map(); // プロセス番号 → ターミナルの番地
  const all = terminals();
  for (const p of panes()) {
    if (p.tab !== tab || !p.terminal) continue;
    const t = all.find((x) => x.address === p.terminal);
    const pid = t?.foreground?.pid ?? t?.pid;
    if (pid) pids.set(String(pid), p.terminal);
  }
  if (!pids.size) return null;
  const ps = await exec("ps", ["-o", "pid=,tty=", "-p", [...pids.keys()].join(",")], { timeout: 3000 }).catch(() => null);
  for (const line of (ps?.stdout ?? "").split("\n")) {
    const [pid, tty] = line.trim().split(/\s+/);
    const found = tty && browsers.find((b) => b.tty === `/dev/${tty}`);
    if (found && pids.has(pid)) return { key: found.key, terminal: pids.get(pid) };
  }
  return null;
}

export async function handleLink({ link, source }) {
  // 別のマシンのターミナルは対象外（ブラウザはこのコンピュータで動くため）
  if (link.kind !== "url" || !source.tab || source.machine) return "pass";
  // terminal-browser が入っていない・動かないときは、普段のブラウザに任せる
  const browsers = await browser(["ls", "--all", "--json"])
    .then((r) => (r.code === 0 ? JSON.parse(r.stdout).browsers ?? [] : null), () => null);
  if (!browsers) return "pass";

  const open = await browserIn(source.tab, browsers);
  if (open) {
    const added = await browser(["new-tab", "--browser", open.key, link.url]).then((r) => r.code === 0, () => false);
    if (added) {
      run("pane.focus", { terminal: open.terminal });
      return "handled";
    }
  }
  const beside = source.pane ?? panes().find((p) => p.tab === source.tab)?.pane;
  if (!beside) return "pass";
  run("pane.split", { pane: beside, direction: "right", argv: [BROWSER, "open", link.url] });
  return "handled";
}
