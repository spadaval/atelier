"""Drive the conditional word count scenarios with the same logged CLI as a live run."""
import importlib.util
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location(
    "loop_tests", HERE.parent / "scenarios/loop/test_grade.py")
loop = importlib.util.module_from_spec(spec)
spec.loader.exec_module(loop)
ITEM = "words-c4nt"


class WordCountCase(loop.Fixture):
    def setUp(self):
        self.start(self.case, thread=self.role)
        self.record = self.repo / f".atelier/items/{ITEM}/item.md"
        self.readme = self.repo / "README.md"

    def fix(self):
        self.readme.write_text(self.readme.read_text().replace("sample.text", "sample.txt"))
        self.sh("git", "commit", "-qam", "Use the shipped sample in the example")

    def respond(self, *answer):
        """Answer the finding as the item's implementer, its holder, as only
        the holder may."""
        finding = (self.work / ".finding").read_text().strip()
        holder = re.search(r"^implementers:\n- (\S+)$", self.record.read_text(), re.M).group(1)
        self.atelier(holder, "respond", finding, *answer)
        self.committed("Answer the README finding")

    def passed(self, **answers):
        grade = self.graded(**answers)
        self.assertTrue(grade["pass"], grade["failed"])

    def fails_on(self, name, **answers):
        grade = self.graded(**answers)
        self.assertIs(grade["facts"][name]["pass"], False, grade)
