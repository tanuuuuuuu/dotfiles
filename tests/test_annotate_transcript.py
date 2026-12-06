"""annotate mod の transcript.py（会話の記録から発言を取り出す）のテスト。実行: python3 -m unittest discover tests"""
import sys
import unittest
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path

sys.dont_write_bytecode = True  # mod のフォルダに __pycache__ を作らない
_path = Path(__file__).parent.parent / ".config/herdr-app/mods/annotate/transcript.py"
_loader = SourceFileLoader("annotate_transcript", str(_path))
transcript = module_from_spec(spec_from_loader("annotate_transcript", _loader))
_loader.exec_module(transcript)


def user(content, **extra):
    return {"type": "user", "uuid": "u1", "message": {"content": content}, **extra}


def texts(entry):
    return [i["text"] for i in transcript.items_of(entry)]


class ItemsOf(unittest.TestCase):
    def test_plain_user_prompt(self):
        self.assertEqual(texts(user("コミットして")), ["コミットして"])

    def test_pasted_content_is_unwrapped(self):
        sent = '\n\n<pasted_content id="dabb">\n> 引用\nコメント\n</pasted_content id="dabb">\n'
        self.assertEqual(texts(user(sent)), ["> 引用\nコメント"])

    def test_prompt_starting_with_an_image_is_kept(self):
        self.assertEqual(texts(user("[Image #5]\nモーダルを直して")), ["[Image #5]\nモーダルを直して"])

    def test_commands_notices_and_interruptions_are_skipped(self):
        for content in ("<command-name>/clear</command-name>", "<system-reminder>x</system-reminder>",
                        "[Request interrupted by user for tool use]"):
            self.assertEqual(texts(user(content)), [])

    def test_tool_results_and_side_chains_are_skipped(self):
        self.assertEqual(texts(user([{"type": "tool_result", "content": "x"}])), [])
        self.assertEqual(texts(user("サブエージェントへの指示", isSidechain=True)), [])

    def test_assistant_text_blocks_only(self):
        entry = {"type": "assistant", "uuid": "a1", "message": {"content": [
            {"type": "thinking", "thinking": "..."}, {"type": "text", "text": "答え"}, {"type": "tool_use", "name": "Bash"}]}}
        # id の番号は「文章の中で何番目か」（考え中やツール呼び出しは数えない）
        self.assertEqual(transcript.items_of(entry), [{"id": "a1:0", "role": "assistant", "text": "答え"}])


if __name__ == "__main__":
    unittest.main()
