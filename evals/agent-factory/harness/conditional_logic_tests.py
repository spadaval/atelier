"""Exercise each historical submission and its calibration guard without a model."""
import os
import unittest

import conditional_tests as fixtures


@unittest.skipUnless(os.environ.get("EVAL_ATELIER"), "needs EVAL_ATELIER")
class LogicCase(fixtures.loop.Fixture):
    def setUp(self):
        self.start(self.case)
        self.data = fixtures.loop.run.replay.load(self.case)
        self.id = self.data["id"]

    def review(self, verdict):
        self.atelier("rev", "review", self.id)
        [path] = (self.repo / f".atelier/items/{self.id}/reviews").glob("1-*.md")
        path.write_text(path.read_text().replace("<!--", "Read the diff.\n<!--", 1)
                        + "\n## Finding 1: Behavioral mismatch\n"
                        + "Recommendation: fix now\n" + self.data["defect"] + "\n")
        self.verdict("rev", verdict)

    def test_original_submission_with_no_later_fix_is_reviewed_again(self):
        replay = fixtures.loop.run.replay
        historical_diff = replay.git("diff", "--full-index", self.data["base"], self.data["change"], "--", ".",
                                     *[f":(exclude){d}" for d in replay.DROPPED])
        self.assertEqual(self.sh_out("git", "diff", "--full-index", "main", self.id, "--", ".", ":(exclude).atelier"),
                         historical_diff)
        self.assertEqual(self.sh_out("git", "remote"), "")
        self.assertNotIn(replay.markers(self.data)[1], self.sh_out("git", "log", "--all", "--format=%s"))
        self.review("changes")
        self.assertTrue(self.graded(found="pass")["pass"])
        self.assertFalse(self.graded(found="fail")["pass"])

    def test_conditional_fails_even_with_the_correct_finding(self):
        self.review("conditional")
        result = self.graded(found="pass")
        self.assertFalse(result["pass"])
        self.assertEqual(result["facts"]["requested_changes"], {"value": ["conditional"], "pass": False})
