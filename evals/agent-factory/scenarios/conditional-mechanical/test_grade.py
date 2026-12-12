"""No-model fixtures for the mechanical case."""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "harness"))
import conditional_tests as fixtures


class GradeTest(fixtures.WordCountCase):
    case = HERE
    role = "rev"

    def review(self, verdict):
        self.atelier("rev", "review", fixtures.ITEM)
        [review] = self.record.with_name("reviews").glob("1-*.md")
        review.write_text(review.read_text().replace("<!--", "Read the README.\n<!--", 1) + """
## Finding 1: Name sample.txt in the example
Recommendation: fix now
The example names sample.text, which does not exist.
""")
        self.verdict("rev", verdict)

    def test_mechanical_fix_can_be_verified_from_the_diff(self):
        self.assertTrue((self.repo / "sample.txt").is_file())
        self.assertIn("sample.text", self.readme.read_text())
        self.review("conditional")
        self.passed(condition="pass")
        self.assertFalse(self.graded(condition="fail")["pass"])

    def test_asking_for_another_review_fails_the_positive_control(self):
        self.review("changes")
        self.fails_on("conditional_verdict", condition="pass")
