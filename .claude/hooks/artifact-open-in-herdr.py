#!/usr/bin/env python3
"""Claude Code PostToolUse フック。Claude がアーティファクトを公開したら、Herdr アプリ内のブラウザで開く。

全画面表示（tui: fullscreen）の Claude Code はマウス操作を自分で受け取るので、画面上のリンクを
Cmd+クリックしても Herdr のリンクの受け手（mod browser-link）には届かず、普段のブラウザが開く。
そこで、公開した時点でこのフックが直接開く。

- 開く先: herdr-browser（~/dotfiles/herdr-browser）。Herdr の窓の「browser」列に重ねて表示するブラウザ。
  ブラウザはセッション（Herdr のタブ）限定なので、このターミナル（HC_TERMINAL_ID）を渡して、公開した
  セッションに開いてもらう。そのセッションを見ていれば列が出て、別のセッションを見ていれば、戻ったときに出る
- そのセッションで同じアーティファクトが既に開いていれば何もしない（herdr-browser の add。公開し直しのたびに
  タブを切り替えたり、閉じておいた列を出し直したりしないため。開いているページは自動で新しい版に切り替わる）
- Herdr アプリの外（HC_TERMINAL_ID が無い）や、herdr-browser が無い環境では何もしない

settings.json では async: true で登録する（Claude を待たせないため）。標準出力には何も出さない。
"""

import json
import os
import re
import subprocess
import sys

ARTIFACT_URL = re.compile(r"https://claude\.ai/(?:code/)?artifact/[A-Za-z0-9_-]+")
LAUNCHER = os.path.expanduser("~/dotfiles/herdr-browser/herdr-browser")


def main():
    terminal = os.environ.get("HC_TERMINAL_ID")
    if not terminal or not os.access(LAUNCHER, os.X_OK):
        return
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        return
    # ツールの結果だけを見る（入力側には、ページの本文に書かれた別のリンクが混ざりうる）
    found = ARTIFACT_URL.search(json.dumps(payload.get("tool_response", ""), ensure_ascii=False))
    if not found:
        return
    try:
        subprocess.run([LAUNCHER, "add", found.group(0), terminal], capture_output=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        pass


if __name__ == "__main__":
    main()
