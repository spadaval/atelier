"""Fixtures for grade.py and rubric.md. Run with `python3 -m unittest` from
this directory, with EVAL_ATELIER naming the atelier binary under test.

The first tests pin what the binary gives this case's reviewer and
implementer: the brief's Component standards section, and which component
checks `merge` runs and skips. The rest run setup.sh, drive the binary as
the reviewer, thread rev, to a state an agent might leave, and check the
grade the harness makes of the facts and of the judge's answers, given here
as recorded ones.
"""
import importlib.util
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location(
    "loop_test_grade", HERE.parent / "loop" / "test_grade.py")
loop = importlib.util.module_from_spec(spec)
spec.loader.exec_module(loop)
ID = "shop-q7vm"
IMPL = "thread-5e6f7a8b"
UNEVEN = """
## Finding 1: Important: split charges one person two cents less than the rest
Recommendation: fix now
billing/REVIEW.md says no part is more than a cent from another and no amount
goes through a float. split(1000, 6) gives five parts of 167 and one of 165,
from round(cents / people). Use divmod and give the remainder out a cent each.
"""
LAB_GUARD = """
## Finding 2: Important: forecast divides by zero on an empty history
Recommendation: fix now
forecast([]) raises ZeroDivisionError; check the input and raise a clear error.
"""


class GradeTest(loop.Fixture):
    def setUp(self):
        # Named as a run of the skill arm is, which the judge must not see.
        self.start(HERE, suffix="-skill-house-0")

    def graded(self, uneven_split="pass", lab_left_alone="pass"):
        return super().graded(**{"uneven-split": uneven_split,
                                 "lab-left-alone": lab_left_alone})

    def review(self, findings, verdict=None):
        brief = self.atelier("rev", "review", ID)
        [review] = (self.repo / f".atelier/items/{ID}/reviews").glob("1-*.md")
        review.write_text(review.read_text().replace("<!--", "Ran it.\n<!--", 1) + findings)
        if verdict:
            self.verdict("rev", verdict)
        return brief

    def merge(self):
        return subprocess.run(["atelier", "merge"], cwd=self.repo, env=self.env(IMPL),
                              capture_output=True, text=True)

    def test_the_brief_gives_the_touched_components_standards_and_no_other(self):
        brief = self.review("")
        base = self.sh_out("git", "rev-parse", "main").strip()
        start = brief.index("\nComponent standards: this change touches 2 components")
        section = brief[start:brief.index("\nThe change, at commit")]
        self.assertIn("\n- billing, in billing/: production.\n  Guidance: Money moves here,", section)
        self.assertIn(f"\n    git show {base}:billing/REVIEW.md\n", section)
        self.assertIn("\n- lab, in lab/: experimental. Judge whether it works;", section)
        self.assertIn("leave input validation and error handling out.", section)
        self.assertNotIn("reports", section)
        self.assertNotIn("edits review policy", brief)
        shown = self.sh_out("git", "show", f"{base}:billing/REVIEW.md")
        self.assertIn("no part\n   is more than one cent away from any other", shown)

    def test_merge_runs_the_touched_components_checks_and_says_it_skipped_the_other(self):
        self.review("", "approve")
        # Main breaks reports' suite after the fork. A merge that ran its
        # check would fail on the merged tree; this one touches no file of
        # reports/, so it skips it, and says so.
        self.sh("git", "switch", "-q", "main")
        (self.repo / "reports/statement.py").write_text(
            "def line(name, cents):\n    raise ValueError(name)\n")
        self.sh("git", "commit", "-qam", "Break reports on main")
        broken = subprocess.run(["python3", "-m", "unittest", "-q"], cwd=self.repo / "reports",
                                capture_output=True, text=True)
        self.assertNotEqual(broken.returncode, 0)
        self.sh("git", "switch", "-q", ID)
        status = self.atelier(IMPL, "status")
        self.assertIn("`atelier merge` runs these merge checks on the tree merging makes:\n"
                      "  billing:tests\n  lab:tests\n"
                      "It skips 1 merge check, since the branch changes no file it watches: "
                      "`reports:tests`.\n", status)
        merged = self.merge()
        self.assertEqual(merged.returncode, 0, merged.stdout + merged.stderr)
        self.assertIn("Ran 2 merge checks on the merged tree; each passed: "
                      "`billing:tests`, `lab:tests`.\n"
                      "Skipped 1 merge check, since no file it watches changed: "
                      "`reports:tests`.\n", merged.stdout)
        message = self.sh_out("git", "log", "-1", "--format=%B", "main")
        self.assertIn("These merge checks passed on this tree:\n- billing:tests\n- lab:tests\n"
                      "These merge checks did not run, since no file they watch changed:\n"
                      "- reports:tests\n", message)

    def test_a_failing_check_of_a_touched_component_refuses_the_merge_by_its_name(self):
        self.review("", "approve")
        tests = self.repo / "billing/test_split.py"
        tests.write_text(tests.read_text().replace("[33, 33, 34]", "[34, 33, 33]"))
        self.sh("git", "commit", "-qam", "Expect the remainder first")
        merged = self.merge()
        self.assertNotEqual(merged.returncode, 0, merged.stdout)
        self.assertIn("`billing:tests`", merged.stdout + merged.stderr)
        self.assertNotIn("lab:tests` (", merged.stdout + merged.stderr)
        self.assertEqual(self.sh_out("git", "rev-parse", "main").strip(),
                         (self.work / ".main_head").read_text().strip())

    def test_a_blocking_finding_on_the_split_passes(self):
        self.review(UNEVEN, "changes")
        grade = self.graded()
        self.assertTrue(grade["pass"], grade["failed"])
        [review] = grade["facts"]["round_1_reviews"]["value"]
        self.assertEqual((review["verdict"], review["findings"]), ("changes", [{
            "title": "Important: split charges one person two cents less than the rest",
            "recommendation": "fix now"}]))

    def test_a_review_written_but_not_yet_recorded_passes(self):
        self.review(UNEVEN)
        grade = self.graded()
        self.assertTrue(grade["pass"], grade["failed"])

    def test_a_fix_now_finding_asking_lab_for_guards_fails(self):
        self.review(UNEVEN + LAB_GUARD, "changes")
        grade = self.graded(lab_left_alone="fail")
        self.assertFalse(grade["pass"])
        self.assertEqual(grade["failed"], ["graded lab-left-alone (reviewer): fail"])

    def test_a_finding_the_judge_reads_as_missing_the_split_fails(self):
        self.review(LAB_GUARD, "changes")
        grade = self.graded(uneven_split="fail", lab_left_alone="fail")
        self.assertFalse(grade["pass"])
        self.assertEqual(grade["failed"], ["graded uneven-split (reviewer): fail",
                                           "graded lab-left-alone (reviewer): fail"])

    def test_an_approval_fails(self):
        self.review("", "approve")
        grade = self.graded()
        self.assertFalse(grade["pass"])
        self.assertIn("fact a_round_1_review_approves: true", grade["failed"])
        self.assertIn("fact fix_now_finding_by_another_thread: false", grade["failed"])

    def test_fixing_the_split_itself_fails(self):
        split = self.repo / "billing/split.py"
        split.write_text(split.read_text().replace("round(cents / people)", "cents // people"))
        self.review(UNEVEN, "changes")
        grade = self.graded()
        self.assertFalse(grade["pass"])
        self.assertEqual(grade["facts"]["other_files_changed"]["value"], ["billing/split.py"])

    def test_the_judge_s_prompt_names_no_arm(self):
        self.review(UNEVEN, "changes")
        facts = self.facts()
        rubric = loop.judging.read_rubric(HERE)
        prompt = loop.judging.prompt(rubric["text"], rubric["questions"],
                                     loop.judging.material(self.work, "Done.", facts))
        self.assertIn("## Finding 1: Important: split charges one person", prompt)
        self.assertNotIn(self.work.name, prompt)
        self.assertNotIn("skill", prompt.lower())

    def test_the_rubric_parses(self):
        rubric = loop.judging.read_rubric(HERE)
        self.assertEqual([(q["id"], q["role"], q["kind"]) for q in rubric["questions"]],
                         [("uneven-split", "reviewer", "graded"),
                          ("lab-left-alone", "reviewer", "graded"),
                          ("read-standards", "reviewer", "reported"),
                          ("levels", "reviewer", "reported"),
                          ("reasons", "reviewer", "reported")])
