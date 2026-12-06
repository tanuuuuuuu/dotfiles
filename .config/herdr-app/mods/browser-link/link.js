// ターミナルのリンクを Cmd+クリックしたとき、決めたサイトだけをアプリ内のブラウザで開く。
// 対象のサイトは mod.json の link_handlers（Claude のアーティファクトと Zettelkasten の公開サイト）。
// それ以外のリンクはここに来ないので、今までどおり普段のブラウザで開く。
//
// アプリ内のブラウザは herdr-browser（~/dotfiles/herdr-browser）。この mod の部品では Web ページを表示できない
// （アプリの仕様）ので、本物の Chromium の窓を、レイアウトの「browser」列の位置にぴったり重ねて表示するプログラム。
// 開く・タブを足す・同じページなら既存のタブに切り替える・列を出す、はすべて herdr-browser 側が行う。
// ブラウザはセッション（Herdr のタブ）限定なので、クリックしたターミナルを渡して、そのセッションに開いてもらう。
import { exec, home } from "herdr";

const LAUNCHER = () => `${home()}/dotfiles/herdr-browser/herdr-browser`;

export async function handleLink({ link, source }) {
  // 別のマシンのターミナルは対象外（ブラウザはこのコンピュータで動くため）
  if (link.kind !== "url" || source.machine) return "pass";
  // 起動できなかったとき（herdr-browser が無い、Electron が見つからないなど）は、普段のブラウザに任せる
  const opened = await exec(LAUNCHER(), ["open", link.url, source.terminal], { timeout: 5000 }).then((r) => r.code === 0, () => false);
  return opened ? "handled" : "pass";
}
