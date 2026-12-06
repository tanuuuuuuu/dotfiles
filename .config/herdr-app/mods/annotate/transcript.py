#!/usr/bin/env python3
"""annotate mod 用: Claude Code の会話の記録から、画面に出す発言を取り出して JSON で出す。

使い方:
  transcript.py --terminal t1 [--cwd DIR] [--limit 80 | --from 43]

  --limit N: 新しい方から N 件を出す（最初に開くとき）
  --from I : I 番目の発言から最後までを出す（開いている間の取り込み。会話が進んでも、出す範囲の頭が動かない）

出力:
  {"session": "...", "total": 123, "first": 43,   ← first は、出した範囲の頭が全体の何番目か
   "items": [{"id": "<記録の uuid>:<何番目の文章か>", "role": "user" | "assistant", "text": "..."}]}

どのセッションの記録か:
  1. ~/.local/state/herdr-summary/<ターミナル>.json の session（見出しのフックが発言のたびに書く）
  2. 無ければ、--cwd のフォルダで最後に動いた記録

取り出すもの: ユーザーが入力した発言と、アシスタントの文章。
ツールの呼び出しと結果・サブエージェントの発言・内部メッセージ・要約は出さない。
"""
import argparse
import json
import os
import re
import sys
from pathlib import Path

STATE_HOME = Path(os.environ.get("XDG_STATE_HOME", Path.home() / ".local/state"))
CLAUDE_DIR = Path(os.environ.get("CLAUDE_CONFIG_DIR", Path.home() / ".claude"))
PASTED = re.compile(r"</?pasted_content[^>]*>\n?")


def find_log(terminal, cwd):
    """そのターミナルで動いているセッションの記録ファイル。見つからなければ None。"""
    try:
        session = json.loads((STATE_HOME / "herdr-summary" / f"{terminal}.json").read_text()).get("session")
    except (OSError, ValueError):
        session = None
    if session:
        logs = list(CLAUDE_DIR.glob(f"projects/*/{session}.jsonl"))
        if logs:
            return logs[0]
    if cwd:
        # Claude Code は、フォルダのパスの英数字以外を - に置き換えた名前で記録を分けている
        project = CLAUDE_DIR / "projects" / re.sub(r"[^A-Za-z0-9]", "-", cwd)
        logs = sorted(project.glob("*.jsonl"), key=lambda p: p.stat().st_mtime)
        if logs:
            return logs[-1]
    return None


def items_of(entry):
    """記録の 1 行から、画面に出す発言を取り出す（無ければ空）。"""
    kind = entry.get("type")
    if kind not in ("user", "assistant") or entry.get("isSidechain"):
        return []
    if entry.get("isMeta") or entry.get("isCompactSummary"):
        return []
    content = (entry.get("message") or {}).get("content")
    if isinstance(content, str):
        texts = [content]
    elif isinstance(content, list):
        texts = [b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text"]
    else:
        return []
    out = []
    for n, text in enumerate(texts):
        if kind == "user":
            # 貼り付けた文章は <pasted_content> で囲まれて残る（この画面から送ったコメントもそう）。囲みだけ外して出す
            text = PASTED.sub("", text)
        text = text.strip()
        # <command-name> などタグで始まるユーザー側の行は、コマンド実行や通知の記録なので出さない。
        # 中断の記録（[Request interrupted ...]）も出さない
        if not text or (kind == "user" and text.startswith(("<", "[Request interrupted"))):
            continue
        out.append({"id": f"{entry.get('uuid', '')}:{n}", "role": kind, "text": text})
    return out


def read_items(log):
    items = []
    with open(log, encoding="utf-8") as lines:
        for line in lines:
            # 対象の行だけを解釈する（記録の大半はツールの結果で、全部を解釈すると遅い）
            if '"type":"user"' not in line and '"type":"assistant"' not in line:
                continue
            try:
                items.extend(items_of(json.loads(line)))
            except ValueError:
                continue
    return items


def main():
    parser = argparse.ArgumentParser(description="会話の記録から、画面に出す発言を取り出す")
    parser.add_argument("--terminal", required=True)
    parser.add_argument("--cwd")
    parser.add_argument("--limit", type=int, default=80, help="新しい方からいくつ出すか")
    parser.add_argument("--from", dest="first", type=int, help="何番目の発言から出すか（--limit より優先）")
    args = parser.parse_args()
    log = find_log(args.terminal, args.cwd)
    if not log:
        print(json.dumps({"session": None, "total": 0, "first": 0, "items": []}))
        return
    items = read_items(log)
    first = max(0, len(items) - args.limit) if args.first is None else min(max(0, args.first), len(items))
    print(json.dumps({"session": log.stem, "total": len(items), "first": first, "items": items[first:]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
