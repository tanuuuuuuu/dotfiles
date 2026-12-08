""".claude/hooks/artifact-open-in-herdr.py の判断ロジックのテスト。実行: python3 -m unittest discover tests"""
import sys
import tempfile
import unittest
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path

sys.dont_write_bytecode = True  # hooks/ に __pycache__ を作らない
_loader = SourceFileLoader("artifact_open", str(Path(__file__).parent.parent / ".claude/hooks/artifact-open-in-herdr.py"))
hook = module_from_spec(spec_from_loader("artifact_open", _loader))
_loader.exec_module(hook)

URL = "https://claude.ai/artifact/AbC123xyz"
NARROW = "<style>main{max-width:720px}@media (max-width: 1400px){main{padding:8px}}</style>"
WIDE = "<style>.board{max-width: 1280px}</style>"
FLUID = "<style>main{width:100%}</style>"


def payload(tool="mcp__claude-artifacts__publish_version", tool_input=None, url=URL):
    return {"tool_name": tool, "tool_input": tool_input or {}, "tool_response": {"url": url}}


class Widest(unittest.TestCase):
    def test_幅の宣言のうち一番広いものを返す(self):
        self.assertEqual(hook.widest("a{max-width:720px}b{width: 960px}c{min-width:300px}"), 960)

    def test_メディアクエリの条件は幅の指定に数えない(self):
        self.assertEqual(hook.widest(NARROW), 720)

    def test_rem_と_ch_も_px_に直す(self):
        self.assertEqual(hook.widest("a{max-width:72rem}"), 1152)
        self.assertEqual(hook.widest("a{max-width:70ch}"), 560)

    def test_幅の宣言が無ければ_None(self):
        self.assertIsNone(hook.widest(FLUID))
        self.assertIsNone(hook.widest("a{border-width:2000px;line-width:1px}"))


class Route(unittest.TestCase):
    def test_幅が上限以下のページは列(self):
        self.assertEqual(hook.route([("index.html", NARROW)]), "pane")
        self.assertEqual(hook.route([("index.html", "a{max-width:1000px}")]), "pane")

    def test_幅が上限を超えるページは普段のブラウザ(self):
        self.assertEqual(hook.route([("index.html", WIDE)]), "browser")

    def test_幅を決めていないページは列(self):
        self.assertEqual(hook.route([("index.html", FLUID)]), "pane")

    def test_キャンバスは普段のブラウザ(self):
        self.assertEqual(hook.route([("project/canvas.json", "{}"), ("project/Main.dc.html", NARROW)]), "browser")
        self.assertEqual(hook.route([("project/B.dc.html", None)]), "browser")

    def test_中身から決められなければ_None(self):
        self.assertIsNone(hook.route([]))
        self.assertIsNone(hook.route([("css/site.css", "a{max-width:2000px}")]))
        self.assertIsNone(hook.route([("index.html", None)]))


class Published(unittest.TestCase):
    def test_publish_version_は_content_がページの全文(self):
        self.assertEqual(hook.published({"content": WIDE}), [("index.html", WIDE)])

    def test_publish_files_は_ローカルのファイルを読む(self):
        with tempfile.TemporaryDirectory() as d:
            page = Path(d) / "page.html"
            page.write_text(WIDE)
            got = hook.published({"files": [{"as": "index.html", "path": str(page)}, {"as": "a.png", "path": str(Path(d) / "none")}]})
        self.assertEqual(got, [("index.html", WIDE), ("a.png", None)])


class Decide(unittest.TestCase):
    def test_公開ではないツールは相手にしない(self):
        self.assertIsNone(hook.decide(payload(tool="mcp__claude-artifacts__read_file"), {}, True))
        self.assertIsNone(hook.decide(payload(tool="Artifact", tool_input={"action": "read"}), {}, True))

    def test_結果に_URL_が無ければ相手にしない(self):
        self.assertIsNone(hook.decide(payload(url="なし"), {}, True))

    def test_狭いページは列で開く_開いていても毎回頼む(self):
        p = payload(tool_input={"content": NARROW})
        self.assertEqual(hook.decide(p, {}, True), (URL, "pane", True))
        self.assertEqual(hook.decide(p, {URL: "pane"}, True), (URL, "pane", True))

    def test_広いページは普段のブラウザで_1_度だけ開く(self):
        p = payload(tool_input={"content": WIDE})
        self.assertEqual(hook.decide(p, {}, True), (URL, "browser", True))
        self.assertEqual(hook.decide(p, {URL: "browser"}, True), (URL, "browser", False))

    def test_中身から決められなければ前に開いた先に合わせる(self):
        p = payload(tool="mcp__claude-artifacts__edit_version", tool_input={"edits": []})
        self.assertEqual(hook.decide(p, {URL: "browser"}, True), (URL, "browser", False))
        self.assertEqual(hook.decide(p, {}, True), (URL, "pane", True))

    def test_Herdr_の外では普段のブラウザで_1_度だけ開く(self):
        p = payload(tool_input={"content": NARROW})
        self.assertEqual(hook.decide(p, {}, False), (URL, "browser", True))
        self.assertEqual(hook.decide(p, {URL: "browser"}, False), (URL, "browser", False))

    def test_列で開いていたページが広くなったら普段のブラウザで開く(self):
        p = payload(tool_input={"content": WIDE})
        self.assertEqual(hook.decide(p, {URL: "pane"}, True), (URL, "browser", True))


if __name__ == "__main__":
    unittest.main()
