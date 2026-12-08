#!/usr/bin/env python3
"""Claude Code PostToolUse フック。Claude がアーティファクトを公開したら、幅に合ったブラウザで開く。

開く先は 2 つ。どちらか一方だけで開く（両方で開くと、同じページが 2 か所に出て邪魔になる）:

- 列: Herdr アプリ内のブラウザ（herdr-browser。~/dotfiles/herdr-browser）。Herdr の窓の「browser」列に重ねて
  表示する。列の幅は 900px 弱なので、その幅に収まるページ向け
- 普段のブラウザ: 画面いっぱいに見たいページ向け（デザインのキャンバスや、幅の広いダッシュボードなど）

どちらで開くかは、公開した中身から決める（route）。中身から決められないとき（一部だけの書き換えなど）は、
同じアーティファクトを前にどちらで開いたかに合わせ、それも無ければ列で開く。
Herdr アプリの外（HC_TERMINAL_ID が無い）や herdr-browser が無い環境では、いつも普段のブラウザで開く。

開くのは、このフックだけにする。Claude Code 自身も、新しいアーティファクトを公開すると普段のブラウザを
開くので、settings.json の env で CLAUDE_CODE_ARTIFACT_AUTO_OPEN=0 にして止めてある（止めないと二重に開く）。

- 列で開くとき: ブラウザはセッション（Herdr のタブ）限定なので、このターミナル（HC_TERMINAL_ID）を渡して、
  公開したセッションに開いてもらう。同じアーティファクトが既に開いていれば何もしない（herdr-browser の add。
  公開し直しのたびにタブを切り替えたり、閉じておいた列を出し直したりしないため）
- 普段のブラウザで開くとき: 同じアーティファクトにつき 1 度だけ開く（公開し直しのたびにタブが増えないように。
  開いているページは自動で新しい版に切り替わる）。どちらで開いたかは STATE に覚えておく

全画面表示（tui: fullscreen）の Claude Code はマウス操作を自分で受け取るので、画面上のリンクを
Cmd+クリックしても Herdr のリンクの受け手（mod browser-link）には届かない。そこで、公開した時点で直接開く。

settings.json では async: true で登録する（Claude を待たせないため）。標準出力には何も出さない。
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

ARTIFACT_URL = re.compile(r"https://claude\.ai/(?:code/)?artifact/[A-Za-z0-9_-]+")
LAUNCHER = os.path.expanduser("~/dotfiles/herdr-browser/herdr-browser")
STATE = Path.home() / ".local/state/claude-artifact-open/routes.json"  # アーティファクトの URL → "pane" / "browser"
STATE_MAX = 200  # 覚えておく件数（古いものから捨てる）

# 公開するツールだけを相手にする。settings.json の matcher でも絞っているが、読むだけのツール
# （read_file など）でも呼ばれたことがあるので、ここでも確かめる
PUBLISH = re.compile(r"mcp__claude-artifacts__(publish_version|publish_files|edit_version)|Artifact")
READ_ONLY = {"read", "list"}  # 組み込みの Artifact ツールの、公開ではない操作

# 列に収まる幅の上限（px）。ページが決めている幅がこれを超えたら、普段のブラウザで開く。
# 本人の指定（「1000px 以下で収まりそうなら列」）。列そのものは 900px 弱だが、少し狭まる分には読める
WIDE_PX = 1000

# CSS の「幅を決めている宣言」。@media (max-width: 600px) のような条件は、幅の指定ではないので除く
# （直前が「(」のものを除く）。単位は px のほか rem / em（16px）と ch（およそ 8px）を読む
WIDTH = re.compile(r"(?<![(\w-])(?:max-width|min-width|width)\s*:\s*([0-9.]+)(px|rem|em|ch)\b")
UNIT_PX = {"px": 1, "rem": 16, "em": 16, "ch": 8}


def widest(html):
    """ページが決めているいちばん広い幅（px）。幅の宣言が無ければ None（幅に合わせて伸び縮みするページ）。"""
    found = [float(n) * UNIT_PX[unit] for n, unit in WIDTH.findall(html)]
    return max(found) if found else None


def published(tool_input):
    """公開した中身を (配る名前, 本文) の並びで返す。本文が手元に無いもの（読めないファイルなど）は None。

    - publish_version: content にページの全文が入っている
    - publish_files / 組み込みの Artifact: files に、配る名前とローカルのファイルの場所が入っている
    """
    out = []
    if isinstance(tool_input.get("content"), str):
        out.append(("index.html", tool_input["content"]))
    files = tool_input.get("files")
    if isinstance(files, dict):  # 組み込みの Artifact: { 配る名前: 場所 }
        files = [{"as": name, "path": path} for name, path in files.items()]
    for f in files if isinstance(files, list) else []:
        if isinstance(f, dict) and isinstance(f.get("as"), str):
            out.append((f["as"], _read(f.get("path"), tool_input.get("root"))))
    if isinstance(tool_input.get("file_path"), str):  # 組み込みの Artifact: 主になるファイル
        out.append((os.path.basename(tool_input["file_path"]), _read(tool_input["file_path"], None)))
    return out


def _read(path, root):
    if not isinstance(path, str):
        return None
    try:
        return (Path(root) / path if root and not os.path.isabs(path) else Path(path)).read_text(errors="replace")
    except OSError:
        return None


def route(files):
    """公開した中身から、開く先を決める: "browser"（普段のブラウザ）/ "pane"（列）/ None（中身からは決められない）。

    - デザインのキャンバス（canvas.json や .dc.html を持つもの）は、広い面を動かして見るので、普段のブラウザ
    - ページ（index.html）は、決めている幅が WIDE_PX を超えていれば普段のブラウザ、そうでなければ列
    - index.html が無い（一部のファイルだけの公開）や、本文が手元に無いときは None
    """
    names = [name for name, _ in files]
    if any(name.endswith("canvas.json") or name.endswith(".dc.html") for name in names):
        return "browser"
    for name, text in files:
        if os.path.basename(name) == "index.html" and text is not None:
            width = widest(text)
            return "browser" if width is not None and width > WIDE_PX else "pane"
    return None


def decide(payload, state, in_herdr):
    """何をするかを決める。返すのは (url, 開く先, 開くか)。相手にしない呼び出しなら None。

    state は URL → 前に開いた先。in_herdr は、列で開ける環境か（Herdr アプリの中で、herdr-browser がある）。
    """
    tool_input = payload.get("tool_input") or {}
    if not PUBLISH.fullmatch(payload.get("tool_name") or "") or tool_input.get("action") in READ_ONLY:
        return None
    # ツールの結果だけを見る（入力側には、ページの本文に書かれた別のリンクが混ざりうる）
    found = ARTIFACT_URL.search(json.dumps(payload.get("tool_response", ""), ensure_ascii=False))
    if not found:
        return None
    url = found.group(0)
    want = route(published(tool_input)) or state.get(url) or "pane"
    if not in_herdr:
        want = "browser"  # 列が無い環境では、普段のブラウザしかない
    # 列は、開いていれば何もしない命令（add）なので毎回頼む。普段のブラウザは、初めてのときだけ開く
    return url, want, want == "pane" or state.get(url) != "browser"


def load():
    try:
        v = json.loads(STATE.read_text())
        return v if isinstance(v, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def save(state):
    try:
        STATE.parent.mkdir(parents=True, exist_ok=True)
        STATE.write_text(json.dumps(dict(list(state.items())[-STATE_MAX:]), ensure_ascii=False))
    except OSError:
        pass


def main():
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        return
    terminal = os.environ.get("HC_TERMINAL_ID")
    state = load()
    decided = decide(payload, state, bool(terminal) and os.access(LAUNCHER, os.X_OK))
    if not decided:
        return
    url, want, go = decided
    if go:
        try:
            command = [LAUNCHER, "add", url, terminal] if want == "pane" else ["open", url]
            subprocess.run(command, capture_output=True, timeout=10)
        except (OSError, subprocess.SubprocessError):
            pass
    state.pop(url, None)  # 入れ直して、新しいものを後ろに置く（古いものから捨てるため）
    state[url] = want
    save(state)


if __name__ == "__main__":
    main()
