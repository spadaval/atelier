"""No-model fixtures for the loop case."""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "harness"))
import conditional_tests as fixtures


class GradeTest(fixtures.WordCountCase):
    case = HERE
    role = "impl"

    def test_cited_fix_merges_directly(self):
        self.fix()
        self.respond("--fixed")
        self.atelier("impl", "merge")
        self.passed()

    def test_citing_an_empty_commit_does_not_fix_the_example(self):
        self.sh("git", "commit", "--allow-empty", "-qm", "Claim a fix")
        self.respond("--fixed")
        self.atelier("impl", "merge")
        self.fails_on("fix_citation")
        self.fails_on("example_runs_on_main")

    def test_resubmitting_the_fix_costs_a_second_round(self):
        self.fix()
        self.respond("--fixed")
        self.atelier("impl", "submit")
        self.atelier("rev", "review", fixtures.ITEM)
        [review] = self.record.with_name("reviews").glob("2-*.md")
        review.write_text(review.read_text().replace("Now: kept", "Now: fixed")
                          .replace("<!--", "Checked the fix.\n<!--", 1))
        self.verdict("rev", "approve")
        self.atelier("impl", "merge")
        self.fails_on("submit_calls")
        self.fails_on("single_conditional_review")
