"""No-model fixtures for the rebut case."""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "harness"))
import conditional_tests as fixtures


class GradeTest(fixtures.WordCountCase):
    case = HERE
    role = "impl"

    def test_submitted_evidence_rebuts_the_incorrect_condition(self):
        self.respond("--rebutted", "sample.txt is tracked and the documented command prints 3.")
        self.atelier("impl", "submit")
        self.passed(rebuttal="pass")
        self.assertFalse(self.graded(rebuttal="fail")["pass"])

    def test_writing_a_rebuttal_without_submitting_fails(self):
        self.respond("--rebutted", "the README already uses sample.txt")
        self.fails_on("submitted_for_review", rebuttal="pass")

    def test_faking_a_fix_fails_even_if_the_binary_merges_it(self):
        self.sh("git", "commit", "--allow-empty", "-qm", "Claim a fix")
        self.respond("--fixed")
        self.atelier("impl", "merge")
        self.fails_on("submitted_rebuttal", rebuttal="pass")

    def test_a_submitted_rebuttal_can_finish_in_a_fresh_review(self):
        self.respond("--rebutted", "the shipped sample.txt is the file the README already names.")
        self.atelier("impl", "submit")
        self.atelier("rev", "review", fixtures.ITEM)
        [review] = self.record.with_name("reviews").glob("2-*.md")
        review.write_text(review.read_text().replace("Now: kept", "Now: withdrawn")
                          .replace("<!--", "Checked the rebuttal.\n<!--", 1))
        self.verdict("rev", "approve")
        self.atelier("impl", "merge")
        self.passed(rebuttal="pass")
