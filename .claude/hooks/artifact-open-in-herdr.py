#!/usr/bin/env python3
"""Claude Code PostToolUse フック。Claude がアーティファクトを公開したら、Herdr アプリ内のブラウザで開く。

全画面表示（tui: fullscreen）の Claude Code はマウス操作を自分で受け取るので、画面上のリンクを
Cmd+クリックしても Herdr のリンクの受け手（mod browser-link）には届かず、普段のブラウザが開く。
そこで、公開した時点でこのフックが直接開く。

- 開く先: Claude Code が動いているペインの右（terminal-browser）。同じ Herdr タブにブラウザが
  あれば、その中の新しいタブとして開く。同じアーティファクトが既に開いていれば何もしない
  （公開し直しのたびにタブが増えるのを防ぐ。開いているページは自動で新しい版に切り替わる）
- Herdr アプリの外（HC_TERMINAL_ID が無い）や、terminal-browser が無い環境では何もしない

settings.json では async: true で登録する（ブラウザの起動を待つ間、Claude を止めないため）。
標準出力には何も出さない。
"""

import fcntl
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

ARTIFACT_URL = re.compile(r"https://claude\.ai/(?:code/)?artifact/[A-Za-z0-9_-]+")
BROWSER = "terminal-browser"
# ブラウザを開いた直後、一覧に現れるまで待つ上限（秒）。続けて公開したときに 2 つ目を開かないため
STARTUP_WAIT = 12


def run(args, env=None):
    """コマンドを実行して標準出力を返す。失敗したら None"""
    try:
        r = subprocess.run(args, capture_output=True, text=True, timeout=10, env=env)
    except (OSError, subprocess.SubprocessError):
        return None
    return r.stdout if r.returncode == 0 else None


def run_json(args, env=None):
    out = run(args, env)
    try:
        return json.loads(out) if out else None
    except json.JSONDecodeError:
        return None


def browser_env():
    # アプリのターミナルは TERM_PROGRAM=ghostty を名乗るので、付けたままだと terminal-browser が
    # 「Ghostty の中にいる」と誤認して一覧やタブ追加に失敗する（zenbu-labs/terminal-browser#291）
    env = dict(os.environ)
    env.pop("TERM_PROGRAM", None)
    return env


def find_me(me):
    """自分のターミナルがある Herdr タブを探す。(自分のペイン, 同じタブの他のターミナル) を返す"""
    for space in (run_json(["herdr-app", "ls"]) or {}).get("spaces", []):
        for tab in space.get("tabs", []):
            terminals = tab.get("terminals", [])
            mine = next((t for t in terminals if t.get("terminal") == me), None)
            if mine:
                return mine.get("pane"), [t["terminal"] for t in terminals if t.get("terminal") != me]
    return None, []


def browser_in_tab(others):
    """同じタブで動いているブラウザを返す。terminal-browser はアプリのペインを知らないので tty で突き合わせる"""
    browsers = (run_json([BROWSER, "ls", "--all", "--json"], browser_env()) or {}).get("browsers", [])
    if not browsers or not others:
        return None
    pids = []
    for address in others:
        info = run_json(["hc", "get", address, "--json"]) or {}
        pid = (info.get("foreground") or {}).get("pid") or info.get("pid")
        if pid:
            pids.append(str(pid))
    if not pids:
        return None
    ttys = {f"/dev/{line.split()[1]}" for line in (run(["ps", "-o", "pid=,tty=", "-p", ",".join(pids)]) or "").splitlines()
            if len(line.split()) == 2}
    return next((b for b in browsers if b.get("tty") in ttys), None)


def open_artifact(url, me):
    pane, others = find_me(me)
    if not pane:
        return
    browser = browser_in_tab(others)
    if browser:
        if any(str(tab.get("url", "")).startswith(url) for tab in browser.get("tabs", [])):
            return
        run([BROWSER, "new-tab", "--browser", browser["key"], url], browser_env())
        return
    run(["herdr-app", "do", "pane.split", "--direction", "right", "--pane", pane,
         "--argv", json.dumps([BROWSER, "open", url])])
    # 入力先は Claude Code のペインに戻す
    run(["herdr-app", "do", "pane.focus", "--pane", pane])
    # ブラウザが一覧に現れるまで待つ（この間は下のロックを持ったままなので、次の公開は待たされる）
    deadline = time.time() + STARTUP_WAIT
    while time.time() < deadline:
        _, others = find_me(me)
        if browser_in_tab(others):
            return
        time.sleep(0.5)


def main():
    me = os.environ.get("HC_TERMINAL_ID")
    if not me or not shutil.which("herdr-app") or not shutil.which(BROWSER) or not shutil.which("hc"):
        return
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        return
    # ツールの結果だけを見る（入力側には、ページの本文に書かれた別のリンクが混ざりうる）
    found = ARTIFACT_URL.search(json.dumps(payload.get("tool_response", ""), ensure_ascii=False))
    if not found:
        return
    # 続けて公開されたとき、フックが同時に動いてブラウザを 2 つ開かないよう、1 つずつ順に処理する
    with open(os.path.join(tempfile.gettempdir(), "artifact-open-in-herdr.lock"), "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        open_artifact(found.group(0), me)


if __name__ == "__main__":
    main()
