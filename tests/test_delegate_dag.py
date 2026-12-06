"""bin/delegate-dag の判断ロジックのテスト。実行: python3 -m unittest discover tests"""
import json
import sys
import tempfile
import unittest
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path

sys.dont_write_bytecode = True  # bin/ に __pycache__ を作らない
_loader = SourceFileLoader("delegate_dag", str(Path(__file__).parent.parent / "bin/delegate-dag"))
dag = module_from_spec(spec_from_loader("delegate_dag", _loader))
_loader.exec_module(dag)


def plan(*tasks):
    return dag.check_plan({"tasks": [{"id": i, "title": i, "needs": n, **extra} for i, n, extra in tasks]})


def agent(description, finished, started=0.0, last=0.0, model="sonnet"):
    return {"description": description, "finished": finished, "started": started, "last": last, "model": model}


def rows(p, agents, known=None):
    """自動で足される先頭の「計画を立てる」を除いたタスク"""
    return [t for t in dag.join(p, agents, now=0, known=known)["tasks"] if not t.get("root")]


def statuses(p, agents):
    return {t["id"]: t["status"] for t in rows(p, agents)}


class CheckPlan(unittest.TestCase):
    def test_rejects_cycle(self):
        with self.assertRaisesRegex(ValueError, "循環"):
            plan(("A", ["B"], {}), ("B", ["A"], {}))

    def test_rejects_unknown_need(self):
        with self.assertRaisesRegex(ValueError, "ありません"):
            plan(("A", ["Z"], {}))

    def test_rejects_duplicate_id(self):
        with self.assertRaisesRegex(ValueError, "重複"):
            plan(("A", [], {}), ("A", [], {}))

    def test_rejects_unknown_status(self):
        with self.assertRaisesRegex(ValueError, "status"):
            plan(("A", [], {"status": "finished"}))


class Join(unittest.TestCase):
    def test_states_follow_agents_and_needs(self):
        p = plan(("T1", [], {}), ("T2", ["T1"], {}), ("T3", ["T2"], {}), ("T4", ["T1"], {}))
        got = statuses(p, [agent("T1 整理", True), agent("T2 実装", False)])
        self.assertEqual(got, {"T1": "done", "T2": "running", "T3": "waiting", "T4": "ready"})

    def test_rerun_keeps_task_running_until_all_finish(self):
        p = plan(("T1", [], {}))
        self.assertEqual(statuses(p, [agent("T1 初回", True), agent("T1 差し戻し", False)])["T1"], "running")

    def test_manual_status_wins_over_agents(self):
        p = plan(("T1", [], {"status": "done"}), ("T2", ["T1"], {}))
        self.assertEqual(statuses(p, [agent("T1 止まったまま", False)]), {"T1": "done", "T2": "ready"})

    def test_id_prefix_is_not_confused(self):
        p = plan(("Task 1", [], {}), ("Task 10", [], {}))
        self.assertEqual(statuses(p, [agent("Task 10 別件", True)]), {"Task 1": "ready", "Task 10": "done"})
        self.assertEqual(statuses(p, [agent("Task 1: 本件", True)]), {"Task 1": "done", "Task 10": "ready"})

    def test_unrelated_agents_are_ignored(self):
        p = plan(("T1", [], {}))
        self.assertEqual(statuses(p, [agent("Simplify review: reuse", True)])["T1"], "ready")

    def test_model_is_planned_until_an_agent_runs(self):
        p = plan(("T1", [], {"model": "sonnet"}), ("T2", [], {"model": "sonnet"}), ("T3", [], {}))
        got = rows(p, [agent("T1 実装", False, model="claude-opus-5-5")], known={"sonnet": "claude-sonnet-5-5"})
        # T1 は実際に動いたモデル、T2 は計画の予定（版は最近の記録から補う）、T3 は書かれていない
        self.assertEqual({t["id"]: t["model"] for t in got}, {"T1": "Opus 5.5", "T2": "Sonnet 5.5", "T3": None})

    def test_formal_model_names(self):
        known = {"opus": "claude-opus-5-5"}
        cases = {"claude-fable-5-2": "Fable 5.2", "claude-sonnet-4-5-20250929": "Sonnet 4.5", "claude-opus-5": "Opus 5",
                 "opus": "Opus 5.5", "haiku": "Haiku", None: None}
        self.assertEqual({m: dag.formal(m, known) for m in cases}, cases)

    def test_progress_is_attached_and_marks_main_tasks_running(self):
        p = plan(("Task 1", [], {}), ("Task 2", [], {}), ("Task 3", [], {}))
        progress = {"Task 1": {"done": 2, "total": 5, "step": "テストを書く"}, "Task 2": {"done": 0, "total": 3}}
        got = {t["id"]: t for t in dag.join(p, [agent("Task 1 実装", False)], now=0, progress=progress)["tasks"]}
        self.assertEqual(got["Task 1"]["progress"], {"done": 2, "total": 5, "step": "テストを書く"})
        # 記録の無いタスクでも、進み具合の知らせがあれば実行中とみなす
        self.assertEqual((got["Task 2"]["status"], got["Task 2"]["progress"]["total"]), ("running", 3))
        self.assertNotIn("progress", got["Task 3"])

    def test_plan_node_is_added_upstream(self):
        p = plan(("A", [], {}), ("B", ["A"], {}), ("C", ["A", "B"], {}))
        p["planner"] = "claude-fable-5-2"
        tasks = dag.join(p, [], now=0)["tasks"]
        root = tasks[0]
        self.assertEqual((root["root"], root["status"], root["model"], root["layer"]), (True, "done", "Fable 5.2", 0))
        # 依存の無いタスクは「計画を立てる」につながり、全体が 1 列ずつ右へずれる
        self.assertEqual({t["id"]: (t["layer"], t["needs"]) for t in tasks[1:]},
                         {"A": (1, [dag.ROOT]), "B": (2, ["A"]), "C": (3, ["A", "B"])})


class Sessions(unittest.TestCase):
    """同じリポジトリの別のセッションと混ざらないこと、再開・分岐した続きは同じ会話として束ねること"""

    def setUp(self):
        self.project = Path(self.enterContext(tempfile.TemporaryDirectory()))

    def session(self, sid, derived=None):
        """セッションの記録と、そのセッションが起動したサブエージェント「Task 1 <sid>」を 1 つ作る"""
        lines = [{"type": "user"}]
        if derived:
            lines.append({"type": "derived-from", "sessions": [{"id": i, "via": v} for i, v in derived]})
        # Claude Code の記録と同じく、空白を入れない形で書く
        (self.project / f"{sid}.jsonl").write_text("\n".join(json.dumps(x, separators=(",", ":")) for x in lines) + "\n")
        folder = self.project / sid / "subagents"
        folder.mkdir(parents=True)
        (folder / "agent-x.meta.json").write_text(json.dumps({"description": f"Task 1 {sid}", "model": "sonnet"}))
        (folder / "agent-x.jsonl").write_text("")

    def test_conversation_follows_resume_and_fork_but_not_clear(self):
        self.session("a")
        self.session("b", [("a", "fork")])                   # a の分岐
        self.session("c", [("a", "fork"), ("b", "resume")])  # b の再開（その b は a の続き）
        self.session("d", [("c", "clear")])                  # /clear の後は新しい会話
        self.session("e", [("d", "clear"), ("d", "compact"), ("e", "compact")])  # 自分の要約は続きの印ではない
        got = {s: dag.conversation(self.project / f"{s}.jsonl") for s in "abcde"}
        self.assertEqual(got, {"a": "a", "b": "a", "c": "a", "d": "d", "e": "e"})

    def test_agents_of_other_sessions_are_not_counted(self):
        self.session("a")
        self.session("b", [("a", "resume")])
        self.session("other")  # 同じリポジトリで動いている別のセッション
        agents, _ = dag.read_agents(self.project, since=0, talk="a")
        self.assertEqual(sorted(a["description"] for a in agents), ["Task 1 a", "Task 1 b"])


if __name__ == "__main__":
    unittest.main()
