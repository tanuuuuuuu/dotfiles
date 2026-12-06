#!/usr/bin/env python3
"""Claude Code PostToolUse フック。Claude がアーティファクトを公開したら、Herdr アプリ内のブラウザで開く。

全画面表示（tui: fullscreen）の Claude Code はマウス操作を自分で受け取るので、画面上のリンクを
Cmd+クリックしても Herdr のリンクの受け手（mod browser-link）には届かず、普段のブラウザが開く。
そこで、公開した時点でこのフックが直接開く。

- 開く先: herdr-browser（~/dotfiles/herdr-browser）。Herdr の窓の「browser」列に重ねて表示するブラウザ。
  新しいタブで開き、列が隠れていれば出す
- 同じアーティファクトが既に開いていれば何もしない（公開し直しのたびにタブを切り替えたり、
  閉じておいた列を出し直したりしないため。開いているページは自動で新しい版に切り替わる）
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
STATE = os.path.expanduser("~/.local/state/herdr-browser/state.json")


def already_open(url):
    """herdr-browser が動いていて、その URL のタブが既にあるか"""
    try:
        with open(STATE) as f:
            state = json.load(f)
    except (OSError, json.JSONDecodeError):
        return False
    return bool(state.get("running")) and any(str(tab.get("url", "")).startswith(url) for tab in state.get("tabs", []))


def main():
    if not os.environ.get("HC_TERMINAL_ID") or not os.access(LAUNCHER, os.X_OK):
        return
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        return
    # ツールの結果だけを見る（入力側には、ページの本文に書かれた別のリンクが混ざりうる）
    found = ARTIFACT_URL.search(json.dumps(payload.get("tool_response", ""), ensure_ascii=False))
    if not found or already_open(found.group(0)):
        return
    try:
        subprocess.run([LAUNCHER, "open", found.group(0)], capture_output=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        pass


if __name__ == "__main__":
    main()
