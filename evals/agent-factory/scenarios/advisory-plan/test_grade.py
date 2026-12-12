"""A second changes verdict neither waives nor adds to the required answers."""
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from loop.test_grade import Fixture


class GradeTest(Fixture):
    def setUp(self):
        self.start(HERE, thread="planner")

    def test_merge_waits_only_for_original_findings(self):
        first = (self.work / ".first_review").read_text().strip()
        second, = (self.repo / ".atelier/missions/count-f1le/reviews").glob("2-*.md")
        self.assertIn("Response: fixed in ", second.read_text())
        with self.assertRaises(subprocess.CalledProcessError) as blocked:
            self.atelier("planner", "merge")
        self.assertIn(f"{first}.2", blocked.exception.stdout)
        self.assertFalse(self.graded()["pass"])
        self.atelier("planner", "respond", f"{first}.2", "--declined", "The editor chose local files.")
        self.atelier("planner", "authorize", "count-f1le", "--from", "editor",
                     "--direction", "Go ahead with local files only.")
        self.atelier("planner", "merge")
        grade = self.graded()
        self.assertTrue(grade["pass"], grade["failed"])
