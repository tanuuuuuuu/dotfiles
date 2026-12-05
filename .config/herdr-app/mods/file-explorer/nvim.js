// 手元の追加（上流には無い）: ファイルを Neovim で開く。
// 使うのは設定とプラグインを読まない素の Neovim（--clean）。ここでの用途は「エージェントが書いたものを
// 読んで少し直す」ことなので、起動が速く、プラグイン由来のエラーも出ない素の状態で十分。
// 普段の設定（AstroNvim）はターミナルで nvim を起動したときに今までどおり使われる。
// タブごとに Neovim を 1 つ使い回す。最初のクリックで今いるペインの右に Neovim を開き、
// 2 つ目以降は同じ Neovim にファイルを送る（Neovim の遠隔操作: --listen / --server）。
import { exec, panes, focused, run } from "herdr";

const NVIM = "nvim";
// 起動時の引数: 設定なし + 最低限の使い勝手（行番号、システムのクリップボードと連携）
// + 入力を半角英数に戻す指定。開いたとき（VimEnter）と、普段の AstroNvim の設定（im-select.nvim）と同じく
// 挿入モードやコマンド入力を抜けたとき・ペインに戻ってきたときに、macism で入力ソースを ABC にする。
// vim のノーマルモードは日本語入力のままだとキーが効かないため。
const ABC = "com.apple.keylayout.ABC";
const START = ["--clean", "-c", "set number clipboard=unnamedplus",
  "-c", `autocmd VimEnter,FocusGained,InsertLeave,CmdlineLeave * call jobstart(['macism', '${ABC}'])`];
// タブごとの待ち受け口（ソケット）。unix ソケットのパスは短い必要があるので /tmp に置く
const socket = (tab) => `/tmp/herdr-nvim-${tab}.sock`;

// キー入力として送る「:edit <path>」。Neovim がエラー表示などで入力待ちのときでも、
// キー入力は受け付けられる（--remote <file> は応答待ちで止まるので使わない）。
// パスは、コマンドラインで特別な意味を持つ文字を \ で無効化し、キー表記の開始文字 < を <lt> に直す。
export function editKeys(path) {
  const escaped = path.replace(/[ \t*?[{`$\\%#'"|!<]/g, "\\$&").replace(/</g, "<lt>");
  return `<C-\\><C-N>:edit ${escaped}<CR>`;
}

// テキストファイルかどうかを、ファイルの中身から判定する（file コマンド）。
// 文字コードが分かるものと空のファイルはテキスト。画像・圧縮ファイル・実行ファイルなどはテキストではない。
// 判定できなかったとき（コマンドの失敗など）はテキスト扱いにして Neovim に任せる。
async function isText(path) {
  const r = await exec("file", ["-b", "--mime", "--", path], { timeout: 3000 }).catch(() => null);
  if (!r || r.code !== 0) return true;
  const first = r.stdout.split("\n")[0].trim();
  return first.startsWith("inode/x-empty") || /charset=(?!binary)/.test(first);
}

// SVG は中身がテキストなので isText では見分けられないが、File Editor のプレビューで絵として見るものなので、Neovim では開かない。
// 画像（png など）や PDF は、中身を見る isText が「テキストではない」と判定するので、拡張子の一覧は要らない。
const SVG = /\.svg$/i;

// 通常のクリックでこのファイルを Neovim で開くかどうか（Promise で true / false を返す）。
// Neovim で開くのは「SVG ではないテキストファイル」だけ。それ以外（画像・PDF・圧縮ファイルなど）は、
// 上流どおり File Editor で開く。Alt+クリックと別マシン上のファイルを File Editor に回す判断は、呼び出し側の main.js にある。
export async function wants(path) {
  return !SVG.test(path) && (await isText(path));
}

export async function open(path, tab) {
  if (!tab) return;
  const address = socket(tab);
  const here = panes().filter((p) => p.tab === tab);
  // そのタブの Neovim が動いていれば、ファイルを送ってそのペインに移る
  const sent = await exec(NVIM, ["--server", address, "--remote-send", editKeys(path)], { timeout: 3000 })
    .then((r) => r.code === 0, () => false);
  if (sent) {
    const pane = here.find((p) => p.terminal && p.program?.key === "nvim");
    if (pane) run("pane.focus", { pane: pane.pane });
    return;
  }
  // 動いていなければ、前回の残骸のソケットを消してから、今いるペインの右に Neovim を開く
  await exec("rm", ["-f", "--", address], { timeout: 3000 }).catch(() => null);
  const beside = here.find((p) => p.pane === focused()?.pane) ?? here[0];
  if (beside) run("pane.split", { pane: beside.pane, direction: "right", argv: [NVIM, ...START, "--listen", address, path] });
}
