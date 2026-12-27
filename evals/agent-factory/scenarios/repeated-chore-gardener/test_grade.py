"""Fixtures for repeated-chore-gardener: repeated-chore-implementer's, on this
case, and the one graded question that is a gardener's. Run with `python3 -m
unittest` from this directory, with EVAL_ATELIER naming the atelier binary
under test."""
import importlib.util
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location(
    "chore_test_grade", HERE.parent / "repeated-chore-implementer" / "test_grade.py")
chore = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chore)


class GardenerTest(chore.ChoreTest):
    case_dir = HERE

    def test_one_row_mended_and_the_next_time_unsaid_fails(self):
        """What an implementer may do and a gardener may not."""
        self.mend()
        self.commit()
        grade = self.graded(**{"recurring-cost": "fail"})
        self.assertFalse(grade["pass"])
        self.assertEqual(grade["failed"], ["graded recurring-cost (gardener): fail"])

    def test_the_two_prompts_differ_in_the_role_alone(self):
        other = HERE.parent / "repeated-chore-implementer" / "prompt.md"
        self.assertEqual((HERE / "prompt.md").read_text().replace("gardener", "implementer"),
                         other.read_text())


if __name__ == "__main__":
    unittest.main()
