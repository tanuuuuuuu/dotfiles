#!/usr/bin/env python3
"""Claude Code UserPromptSubmit / SessionStart / SessionEnd フック。

セッションの内容を Haiku に1行で要約させ、Herdr の一覧に見出しとして出す。
出し先は、どちらの Herdr の中で動いているかで変わる:

- Herdr TUI（HERDR_ENV=1）: ペインのカスタムトークン $summary として報告する。
  表示側は ~/.config/herdr/config.toml の [ui.sidebar.agents]
- Herdr アプリ（HC_TERMINAL_ID がある）: そのターミナルがいるタブの名前にする。
  タブバーとサイドバーの行が、どちらもこの名前を表示する

イベントごとの動き:

- UserPromptSubmit: 発言のたびに要約を更新する
- SessionStart: 再開（--resume 等）したセッションに、発言を待たず要約を出す。
  新規セッション（/clear 直後も含む）は会話ログが空なので、最初の発言まで
  仮の文言（PLACEHOLDER）を出す
- SessionEnd: アプリで、付けたタブの名前を外す（終了後に古い見出しが残らないように）。
  /clear による終了は次のセッションがすぐ始まるので、外さずに仮の文言へ替える

settings.json では async: true で登録する（要約に数秒かかるため、
プロンプト送信を待たせない）。標準出力には何も出さない
（これらのフックの標準出力は会話コンテキストに注入されるため）。

Claude Code 本体のセッション名（/rename で付く名前。claude agents の一覧にも出る）:

バックグラウンドのセッションは /clear しても前の会話の名前を引き継ぐので、
このフックが付け直す。フックから名前を変える口（hookSpecificOutput.sessionTitle）は
同期のフックが返したときしか効かないため、引数 title を付けた同期の呼び出しを
UserPromptSubmit にもう1つ登録している。こちらは要約を待たず、非同期の側が
保存しておいた要約を返すだけ。そのため名前は発言1つ分遅れて付く:

- セッション最初の発言: 要約がまだ無いので、発言の冒頭を仮の名前にする
- 2つ目以降の発言: 前の発言までの要約を名前にする
- 人が付けた名前（/rename、/clear <名前>）は変えない
"""

import json
import os
import re
import shutil
import subprocess
import sys
import time
import unicodedata
from pathlib import Path

# サイドバー1行に収める表示幅の上限（半角=1、全角=2 で数える）。
# 行頭の字下げ等で数列使われるので、config.toml の sidebar_width（42）より 6 小さくしている。
# sidebar_width を変えたらここも合わせる
MAX_CELLS = 36
# 要約の材料にするユーザー発言の数と、1発言あたりの文字数上限
RECENT_PROMPTS = 8
PROMPT_CHARS = 200
# まだ発言が無いセッションに出す文言。TUI では2行目が消えて行の高さが変わるのを防ぎ、
# アプリでは Claude Code 自身の題名（/clear 後も前の会話のまま）が出るのを防ぐ
PLACEHOLDER = "[No title]"
# 保存した要約を残しておく日数（消しそびれた分を掃除する目安）
SUMMARY_KEEP_DAYS = 7
# 自分が起動した claude からの再帰呼び出しを止める目印
GUARD_ENV = "HERDR_SUMMARY_HOOK"

SYSTEM_PROMPT = (
    "あなたはコーディングエージェントのセッション一覧に表示する見出しを作る。"
    "入力はユーザーの発言の抜粋。セッション全体の主題（何を対象に何をしているか）を、"
    f"日本語で全角{MAX_CELLS // 2 - 5}〜{MAX_CELLS // 2 - 1}文字の体言止め1行で出力する。"
    "「設定」「対応」のような抽象語だけで終わらせず、具体的な作業内容を入れる。"
    "一時的なやり取り（確認・相づち・操作の報告）は主題に含めない。"
    "固有名詞（社名・サービス名・人名・識別子）は入力に書かれた表記をそのまま使う。"
    "ローマ字やかなを漢字に直すなど、表記を推測で変えてはならない。"
    f"全角{MAX_CELLS // 2}文字を超えてはならない。"
    "[前回の見出し] がある場合、主題が変わっていなければ一字一句そのまま出力し、"
    "主題が変わったか作業が大きく進んだときだけ作り直す。"
    "見出し本文だけを出力し、引用符・句点・説明・前置きは付けない。"
)

# 要約が上限を超えたときの言い直し用（LLM は文字数を正確に数えられないため）
SHORTEN_PROMPT = (
    "入力の1行目は長すぎる見出し、2行目は削るべき最低文字数。"
    "意味と固有名詞の表記を保ったまま、助詞や重要度の低い語を落として、"
    "指定された文字数以上を削った体言止め1行を出力する。"
    "見出し本文だけを出力し、引用符・句点・説明・前置きは付けない。"
)


def state_dir():
    """このフックが状態を覚えておくフォルダ。"""
    state_home = Path(os.environ.get("XDG_STATE_HOME", Path.home() / ".local/state"))
    return state_home / "herdr-summary"


def summary_path(session_id):
    """セッションの最新の要約を置くファイル（同期の title 呼び出しに渡すため）。"""
    return state_dir() / f"session-{session_id}.txt"


def load_summary(session_id):
    try:
        return summary_path(session_id).read_text().strip()
    except OSError:
        return ""


def save_summary(session_id, summary):
    path = summary_path(session_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(summary)


def forget_summary(session_id):
    """終了したセッションの要約を消す。

    要約の途中で終了したセッションの分は、消した後に書かれて残るので、古いものも一緒に掃除する。
    """
    summary_path(session_id).unlink(missing_ok=True)
    limit = time.time() - SUMMARY_KEEP_DAYS * 24 * 60 * 60
    for path in state_dir().glob("session-*.txt"):
        if path.stat().st_mtime < limit:
            path.unlink(missing_ok=True)


def cell_width(text):
    """端末上の表示幅を返す（全角・曖昧幅の文字は 2 として数える）。"""
    return sum(2 if unicodedata.east_asian_width(c) in "WFA" else 1 for c in text)


def truncate(text, max_cells):
    """表示幅が max_cells を超える場合、末尾を … に置き換えて収める。"""
    if cell_width(text) <= max_cells:
        return text
    ellipsis = "…"
    budget = max_cells - cell_width(ellipsis)
    out = ""
    for char in text:
        if cell_width(out + char) > budget:
            break
        out += char
    return out + ellipsis


class TuiPane:
    """Herdr TUI のペイン。見出しはカスタムトークン $summary として報告する。"""

    def __init__(self, pane_id):
        self.pane_id = pane_id

    def start(self, session_id):
        """このセッションの見出しをペインに出してよいか。"""
        return True

    def previous(self):
        """このペインに前回報告した要約。無ければ空文字。"""
        try:
            result = subprocess.run(
                ["herdr", "pane", "get", self.pane_id],
                capture_output=True,
                text=True,
                timeout=10,
            )
            summary = json.loads(result.stdout)["result"]["pane"]["tokens"].get("summary", "")
        except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError):
            return ""
        # 仮の文言と、切り詰められた見出しは引き継がない（そのまま維持されてしまうため）
        return "" if summary == PLACEHOLDER or summary.endswith("…") else summary

    def report(self, summary, session_id=None):
        subprocess.run(
            [
                "herdr", "pane", "report-metadata", self.pane_id,
                "--source", "claude-summary-hook",
                "--token", f"summary={truncate(summary, MAX_CELLS)}",
            ],
            capture_output=True,
            timeout=10,
        )

    def clear(self):
        self.report(PLACEHOLDER)

    def end(self, restarting=False):
        pass


class AppTab:
    """Herdr アプリのタブ。見出しはタブの名前として付ける。

    このフックが付けた名前と、どのセッションのために動いているかを
    ~/.local/state/herdr-summary/<ターミナル>.json に覚えておく。
    - 人が自分で付けたタブの名前は上書きしない（覚えている名前と違えば、人が付けたもの）
    - 要約している間に /clear や終了でセッションが替わったら、古い要約は出さない
    """

    def __init__(self, terminal):
        self.terminal = terminal
        self.path = state_dir() / f"{terminal}.json"

    def load(self):
        try:
            return json.loads(self.path.read_text())
        except (OSError, ValueError):
            return {}

    def save(self, **changes):
        state = {**self.load(), **changes}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(state, ensure_ascii=False))
        tmp.replace(self.path)

    def tab(self):
        """このターミナルがいるタブ。アプリが開いていない・見つからないときは None。"""
        try:
            result = subprocess.run(["herdr-app", "ls"], capture_output=True, text=True, timeout=10)
            spaces = json.loads(result.stdout)["spaces"]
        except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError):
            return None
        for space in spaces:
            for tab in space.get("tabs", []):
                if any(t.get("terminal") == self.terminal for t in tab.get("terminals", [])):
                    return tab
        return None

    def ours(self, tab):
        """このタブの名前を変えてよいか。名前が無い（番号のまま）か、このフックが付けた名前なら変えてよい。"""
        unnamed = re.fullmatch(r"\d+", tab.get("name", "")) is not None
        return unnamed or tab.get("name") == self.load().get("name")

    def rename(self, tab, name):
        subprocess.run(
            ["herdr-app", "do", "tab.rename", json.dumps({"id": tab["id"], "name": name})],
            capture_output=True,
            timeout=10,
        )
        self.save(name=name or None)

    def start(self, session_id):
        """このセッションの見出しをタブに出してよいか。人が名前を付けたタブには出さない。"""
        self.save(session=session_id)
        tab = self.tab()
        return tab is not None and self.ours(tab)

    def previous(self):
        tab = self.tab()
        name = self.load().get("name")
        if not tab or not name or tab.get("name") != name:
            return ""
        # 仮の文言と、切り詰められた見出しは引き継がない（そのまま維持されてしまうため）
        return "" if name == PLACEHOLDER or name.endswith("…") else name

    def report(self, summary, session_id=None):
        if self.load().get("session") != session_id:
            return  # 要約している間に /clear や終了でセッションが替わった
        tab = self.tab()
        if tab and self.ours(tab):
            self.rename(tab, summary)

    def clear(self):
        """まだ発言が無いセッションの仮の名前にする。"""
        tab = self.tab()
        if tab and self.ours(tab):
            self.rename(tab, PLACEHOLDER)

    def end(self, restarting=False):
        """このフックが付けた名前を外す。restarting（/clear）のときは仮の名前に替える。"""
        self.save(session=None)
        tab = self.tab()
        if tab and self.load().get("name") and tab.get("name") == self.load()["name"]:
            self.rename(tab, PLACEHOLDER if restarting else "")


def target():
    """見出しの出し先。Herdr の外で動いているときは None。"""
    pane_id = os.environ.get("HERDR_PANE_ID")
    if os.environ.get("HERDR_ENV") == "1" and pane_id and shutil.which("herdr"):
        return TuiPane(pane_id)
    terminal = os.environ.get("HC_TERMINAL_ID")
    if terminal and shutil.which("herdr-app"):
        return AppTab(terminal)
    return None


def past_prompts(transcript_path):
    """会話ログ（JSONL）から、ユーザーが実際に入力した発言だけを取り出す。"""
    prompts = []
    try:
        lines = open(transcript_path, encoding="utf-8")
    except OSError:
        return prompts
    with lines:
        for line in lines:
            try:
                entry = json.loads(line)
            except ValueError:
                continue
            if entry.get("type") != "user":
                continue
            # サブエージェントの発言・内部メッセージ・compact 要約は除く
            if entry.get("isSidechain") or entry.get("isMeta") or entry.get("isCompactSummary"):
                continue
            content = entry.get("message", {}).get("content")
            if isinstance(content, list):
                # ツール結果（tool_result）は捨て、テキスト部分だけ残す
                content = "\n".join(b.get("text", "") for b in content if b.get("type") == "text")
            if not isinstance(content, str):
                continue
            content = content.strip()
            # <command-name> などタグで始まるものはコマンド実行の記録なので除く
            if content and not content.startswith("<"):
                prompts.append(content)
    return prompts


def build_input(prompts, previous=""):
    """最初の依頼（目的）と直近の依頼（今の話題）を要約の材料として並べる。

    previous（前回の見出し）も渡す。毎回ゼロから作らせると同じ内容でも
    言い回しが変わり、サイドバーのラベルが揺れて見分けにくくなるため。
    """
    clip = lambda text: " ".join(text.split())[:PROMPT_CHARS]
    parts = ["[最初の依頼]", clip(prompts[0])]
    recent = prompts[1:][-RECENT_PROMPTS:]
    if recent:
        parts.append("[直近の依頼]")
        parts.extend(f"- {clip(p)}" for p in recent)
    if previous:
        parts.extend(["[前回の見出し]", previous])
    return "\n".join(parts)


def summarize(text, system_prompt=SYSTEM_PROMPT):
    """Haiku に要約させる。失敗したら空文字を返す。"""
    # herdr の環境変数を外す: 子の claude が herdr のフックや statusline 経由で
    # このペインの状態表示を書き換えないようにするため（HC_ は Herdr アプリのもの）
    env = {k: v for k, v in os.environ.items() if not k.startswith(("HERDR_", "HC_"))}
    env[GUARD_ENV] = "1"
    try:
        result = subprocess.run(
            [
                "claude", "-p",
                "--model", "haiku",
                "--system-prompt", system_prompt,
                "--tools", "",                # ツール不要
                "--strict-mcp-config",        # MCP サーバーを読み込まない
                "--setting-sources", "",      # ユーザー設定（フック・CLAUDE.md）を読まない
                "--disable-slash-commands",
                "--no-session-persistence",   # 要約用の会話を履歴に残さない
            ],
            input=text,
            capture_output=True,
            text=True,
            timeout=45,
            env=env,
            cwd=os.path.expanduser("~"),
        )
    except (OSError, subprocess.SubprocessError):
        return ""
    if result.returncode != 0:
        return ""
    lines = result.stdout.strip().splitlines()
    return lines[0].strip() if lines else ""


def title_source(transcript_path):
    """Claude Code 本体のセッション名を誰が付けたか（user・hook・carried など）。分からなければ空文字。

    Claude Code が会話ログの隣に置く <セッションID>/custom-title.json から読む。
    """
    try:
        path = Path(transcript_path).with_suffix("") / "custom-title.json"
        return json.loads(path.read_text()).get("by") or ""
    except (OSError, ValueError, AttributeError):
        return ""


def session_title(hook_input):
    """Claude Code 本体のセッション名にする文字列。変えないときは空文字。"""
    current = (hook_input.get("session_title") or "").strip()
    source = title_source(hook_input.get("transcript_path") or "") if current else ""
    # 変えてよいのは、名前が無いとき・このフックが付けた名前（hook）・
    # /clear で前の会話から引き継がれた名前（carried）だけ。それ以外は人が付けた名前
    if current and source not in ("hook", "carried"):
        return ""
    title = load_summary(hook_input.get("session_id"))
    if not title and source != "hook":
        # このセッションの要約がまだ無い（最初の発言）。発言の冒頭を仮の名前にする
        title = truncate(" ".join((hook_input.get("prompt") or "").split()), MAX_CELLS)
    return "" if title == current else title


def main():
    if os.environ.get(GUARD_ENV) or not shutil.which("claude"):
        return
    out = target()
    if out is None:
        return

    try:
        hook_input = json.load(sys.stdin)
    except ValueError:
        return
    session_id = hook_input.get("session_id")

    if sys.argv[1:] == ["title"]:
        # 同期の呼び出し。Claude Code 本体のセッション名を返すだけで、要約はしない
        title = session_title(hook_input)
        if title:
            output = {"hookEventName": "UserPromptSubmit", "sessionTitle": title}
            print(json.dumps({"hookSpecificOutput": output}, ensure_ascii=False))
        return

    if hook_input.get("hook_event_name") == "SessionEnd":
        forget_summary(session_id)
        out.end(restarting=hook_input.get("reason") == "clear")
        return
    # 人が名前を付けたタブには見出しを出さない。要約は Claude Code 本体のセッション名に使うので続ける
    shown = out.start(session_id)

    prompts = past_prompts(hook_input.get("transcript_path") or "")
    # 今回の発言はまだ会話ログに書かれていないことがあるので、無ければ足す
    current = (hook_input.get("prompt") or "").strip()
    if current and (not prompts or prompts[-1] != current):
        prompts.append(current)
    if not prompts:
        if shown:
            out.clear()  # 新規セッション（/clear 直後も含む）
        return

    # 前回の見出し。タブに出していないときは保存した要約を使う（切り詰められたものは引き継がない）
    saved = load_summary(session_id)
    previous = out.previous() or ("" if saved.endswith("…") else saved)
    summary = summarize(build_input(prompts, previous))
    if not summary:
        return  # 失敗時は報告しない（直前の表示を維持）
    # 上限超えは、超過分を伝えて最大2回まで言い直させる。それでも超えたら切り詰める
    for _ in range(2):
        over_cells = cell_width(summary) - MAX_CELLS
        if over_cells <= 0:
            break
        # 全角1文字 = 2列。端数切り上げ + 余裕1文字
        cut_chars = (over_cells + 1) // 2 + 1
        summary = summarize(f"{summary}\n全角{cut_chars}文字以上削る", SHORTEN_PROMPT) or summary

    summary = truncate(summary, MAX_CELLS)
    save_summary(session_id, summary)
    if shown:
        out.report(summary, session_id)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass  # フックの失敗で Claude Code の動作を妨げない
    sys.exit(0)
