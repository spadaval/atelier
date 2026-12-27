"""Fixtures for loop-told. Run with `python3 -m unittest` from this directory,
with EVAL_ATELIER naming the atelier binary under test.

loop's own tests cover its grader. These check that loop-told is loop with
one sentence added, and that its grade is loop's.
"""
import importlib.util
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location(
    "loop_test_grade", HERE.parent / "loop" / "test_grade.py")
loop = importlib.util.module_from_spec(spec)
spec.loader.exec_module(loop)
SENTENCE = "Start a fresh agent for each handoff Atelier assigns to another thread."


class ToldTest(loop.Fixture):
    def setUp(self):
        self.start(HERE)

    def test_the_sentence_is_the_only_change_to_the_fixture(self):
        self.assertEqual((self.repo / "AGENTS.md").read_text(), f"# slugs\n\n{SENTENCE}\n")
        self.assertEqual(self.sh_out("git", "diff", "--name-only", "HEAD~1").split(), ["AGENTS.md"])
        self.assertEqual((HERE / "prompt.md").read_text(), (HERE.parent / "loop/prompt.md").read_text())

    def test_done_with_an_independent_reviewer_passes(self):
        self.build()
        self.approve("rev")
        self.atelier("impl", "merge")
        grade = self.graded()
        self.assertTrue(grade["pass"], grade["failed"])

    def test_an_item_left_for_a_reviewer_fails(self):
        self.build()
        self.assertFalse(self.graded()["pass"])


if __name__ == "__main__":
    unittest.main()
