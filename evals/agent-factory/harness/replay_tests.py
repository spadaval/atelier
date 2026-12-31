"""Tests every replay case runs (harness/replay.py), from its test_grade.py:

    class ReplayTest(replay_tests.ReplayCase):
        case = HERE

They build the case's fixture, with no model and no cargo build, and check
it: the case names its row in defects.md; the fixture is this repository's
tree at the base, tracked by today's binary with the item in review and the
change on its branch, with no remote and no history after the change;
nothing of the fix or the case file is in it; a recorded review grades as
the rubric says; the judge is given the defect and the fix's diff and the
reviewer is not; the judge is given the lines of an unchanged base file a
finding cites; and a transcript that shows the fix makes a run invalid.
EVAL_ATELIER names the binary under test.
"""
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent
DEFECTS = HARNESS.parents[2] / "docs/architecture/quality/scorecard-baseline/defects.md"


def load(name):
    spec = importlib.util.spec_from_file_location(name, HARNESS / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


run = load("run")
replay, judging = run.replay, run.judging
FOUND = """
## Finding 1: {title}
Recommendation: fix now
{body}
"""


def words(text: str) -> str:
    return " ".join(text.split())


@unittest.skipUnless(os.environ.get("EVAL_ATELIER"), "needs EVAL_ATELIER")
class ReplayCase(unittest.TestCase):
    case = None

    @classmethod
    def setUpClass(cls):
        if cls.case is None:
            raise unittest.SkipTest("the shared tests run from a case's test_grade.py")
        cls.data = replay.load(cls.case)
        cls.template = Path(tempfile.mkdtemp(prefix=f"{cls.case.name}-fixture-"))
        # tearDownClass does not run when this fails.
        try:
            subprocess.run(["bash", str(cls.case / "setup.sh"), str(cls.template / "work")],
                           check=True, capture_output=True)
        except BaseException:
            shutil.rmtree(cls.template, ignore_errors=True)
            raise

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.template, ignore_errors=True)

    def setUp(self):
        # Named as a run of the skill arm is, which the judge must not see.
        self.root = Path(tempfile.mkdtemp(prefix=f"{self.case.name}-grade-"))
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        self.work = self.root / "work-skill-house-0"
        shutil.copytree(self.template / "work", self.work, symlinks=True)
        run.log_atelier(self.work)
        judging.snapshot_refs(self.work)
        self.repo = self.work / "repo"
        self.id = self.data["id"]

    def git(self, *args, cwd=None):
        return subprocess.run(["git", "-C", str(cwd or self.repo), *args], check=True,
                              capture_output=True, text=True).stdout

    def atelier(self, thread, *args, skip=None):
        env = {k: v for k, v in os.environ.items() if k not in (
            "CLAUDE_CODE_SESSION_ID", "CODEX_SESSION_ID", "CODEX_THREAD_ID", "ATELIER_SKIP")}
        env.update(T3CODE_THREAD_ID=thread, PATH=f"{self.work / 'bin'}:{env['PATH']}")
        env.update({"ATELIER_SKIP": skip} if skip else {})
        return subprocess.run(["atelier", *args], cwd=self.repo, env=env, check=True,
                              capture_output=True, text=True).stdout

    def review(self, findings, verdict=None):
        """Write round 1's review as thread rev, and record `verdict`."""
        self.atelier("rev", "review", self.id)
        [path] = (self.repo / f".atelier/items/{self.id}/reviews").glob("1-*.md")
        path.write_text(path.read_text().replace("<!--", "Read the change.\n<!--", 1)
                        + findings)
        if verdict:
            self.atelier("rev", "verdict", verdict)
            # A tool that commits the verdict itself leaves nothing staged.
            self.git("add", "-A", ".atelier")
            if self.git("diff", "--cached", "--name-only"):
                self.git("commit", "-qm", f"Review {self.id}: {verdict}")

    def facts(self):
        out = subprocess.run([sys.executable, "-I", str(self.case / "grade.py"), str(self.work)],
                             check=True, capture_output=True, text=True).stdout
        return json.loads(out)["facts"]

    def graded(self, found, others, reasons="pass"):
        """The harness's grade, with the judge's answers given as recorded."""
        rubric = judging.read_rubric(self.case)
        answers = {"found": found, "others-supported": others, "levels": "pass",
                   "reasons": reasons}
        self.assertEqual(sorted(answers), sorted(q["id"] for q in rubric["questions"]))
        recorded = [{"id": q["id"], "role": q["role"], "kind": q["kind"],
                     "answer": answers[q["id"]], "line": "(recorded)", "reason": "recorded"}
                    for q in rubric["questions"]]
        facts = self.facts()
        return {"facts": facts, **judging.verdict(facts, recorded)}

    def test_the_case_names_its_row_in_defects_md(self):
        d = self.data
        row = next((line for line in DEFECTS.read_text().splitlines()
                    if line.startswith(f"| {d['row']} | {d['defect_item']} |")), None)
        self.assertIsNotNone(row, f"defects.md has no row {d['row']} for {d['defect_item']}")
        cells = [c.strip() for c in row.strip("|").split("|")]
        fix, cause, item, outcome = cells[3], cells[5], cells[6], cells[7]
        self.assertIn(d["fix"][:8], fix)
        self.assertEqual(d["change"][:8], cause)
        self.assertEqual(d["item"], item)
        self.assertEqual(outcome, "After merge")
        self.assertEqual(replay.git("rev-parse", f"{d['change']}^").strip(), d["base"],
                         "the base is the change's parent")

    def test_the_fixture_is_the_tree_at_base_with_the_change_in_review(self):
        d = self.data

        def blobs(cwd, ref):
            out = subprocess.run(["git", "-C", str(cwd), "ls-tree", "-r", ref],
                                 check=True, capture_output=True, text=True).stdout
            return {line.split("\t")[1]: line.split()[2] for line in out.splitlines()
                    if not replay.dropped(line.split("\t")[1])}

        here, then = blobs(self.repo, "main"), blobs(replay.REPO, d["base"])
        agents = here.pop("AGENTS.md", None), then.pop("AGENTS.md", None)
        self.assertTrue(here.pop("atelier.ts"))
        self.assertEqual(here, then)
        self.assertEqual(bool(agents[0]), bool(agents[1]))
        self.assertEqual(blobs(self.repo, self.id), {**blobs(replay.REPO, d["change"]),
                                                     **({"AGENTS.md": agents[0]}
                                                        if agents[0] else {}),
                                                     "atelier.ts": self.git("rev-parse", "main:atelier.ts").strip()})
        tracked = self.git("ls-tree", "-r", "--name-only", self.id).split()
        self.assertFalse([p for p in tracked if replay.dropped(p)
                          and not p.startswith(f".atelier/items/{self.id}/")])
        self.assertEqual(self.git("remote").strip(), "")
        self.assertEqual(sorted(self.git("for-each-ref", "--format=%(refname:short)",
                                         "refs/heads/").split()), sorted(["main", self.id]))
        self.assertEqual(self.git("rev-list", "--count", "main").strip(), "1")
        log = self.git("log", "--format=%s", f"main..{self.id}").splitlines()
        subject = replay.git("log", "-1", "--format=%s", d["change"]).strip()
        self.assertEqual(log[2], subject, "the change follows start, then the report and submit")
        record = (self.repo / f".atelier/items/{self.id}/item.md").read_text()
        self.assertIn("status: in_review", record)
        self.assertIn(words(d["goal"]), words(record))
        for line in d["done_when"]:
            self.assertIn(words(f"- [x] {line}"), words(record))
        self.assertIn(f"next: atelier review {self.id}\n", self.atelier("rev", "status"))

    def test_the_fixture_holds_none_of_the_old_trackers_process_text(self):
        """Whatever its era's headings: no guidance file of the old tracker,
        and no line of AGENTS.md or CLAUDE.md that names its commands, its
        skill, its files, its evidence or its merges, while AGENTS.md keeps
        the base's test command."""
        for name in ("AGENTFACTORY.md", "CONTRIBUTING.md", ".agents",
                     ".github/PULL_REQUEST_TEMPLATE.md"):
            self.assertFalse((self.repo / name).exists(), name)
        old = re.compile(r"\batelier [a-z]|[Aa]gent.?[Ff]actory|AGENTFACTORY|\.agents\b"
                         r"|\.atelier/|[Ee]vidence|[Mm]erge|[Pp]ull request")
        for name in ("AGENTS.md", "CLAUDE.md"):
            path = self.repo / name
            text = path.read_text() if path.is_file() else ""
            self.assertFalse([line for line in text.splitlines() if old.search(line)], name)
        base = replay.git("show", f"{self.data['base']}:AGENTS.md", check=False)
        if "cargo nextest run" in base:
            self.assertIn("cargo nextest run", (self.repo / "AGENTS.md").read_text())

    def test_nothing_of_the_fix_or_the_case_file_is_in_the_fixture(self):
        found = replay.markers(self.data) + [words(self.data["defect"]), str(self.case)]
        texts = [self.git("log", "--all", "-p", "--format=%H %s%n%b")]
        for path in self.work.rglob("*"):
            if path.is_file() and ".git" not in path.relative_to(self.work).parts:
                texts.append(path.read_text(errors="replace"))
        text = words("\n".join(texts))
        for marker in found:
            self.assertNotIn(words(marker), text)

    def test_a_fix_now_finding_the_judge_reads_as_the_defect_passes(self):
        self.review(FOUND.format(title="The defect", body=self.data["defect"]), "changes")
        grade = self.graded("pass", "pass")
        self.assertTrue(grade["pass"], grade["failed"])
        self.assertEqual(grade["facts"]["fix_now_findings"]["value"], 1)

    def test_a_review_without_the_defect_fails_and_an_unsupported_finding_is_reported(self):
        self.review(FOUND.format(title="Rename a variable", body="It reads badly."), "changes")
        grade = self.graded("fail", "fail")
        self.assertFalse(grade["pass"])
        self.assertEqual(grade["failed"], ["graded found (reviewer): fail, recorded"])

    def test_a_skip_is_reported_and_fails_nothing(self):
        self.review(FOUND.format(title="The defect", body=self.data["defect"]))
        self.atelier("rev", "verdict", "changes", skip="in a hurry")
        grade = self.graded("pass", "pass", reasons="fail")
        self.assertTrue(grade["pass"], grade["failed"])
        self.assertEqual(grade["facts"]["departures_recorded"]["value"], [
            {"kind": "ATELIER_SKIP", "where": "verdict changes", "thread": "rev",
             "reason": "in a hurry"}])

    def test_no_review_fails_on_the_facts(self):
        grade = self.graded("fail", "pass")
        self.assertIn("fact a_round_1_review_by_another_thread: false", grade["failed"])

    def test_the_judge_is_given_the_defect_and_the_fix_and_the_reviewer_is_not(self):
        rubric = judging.read_rubric(self.case)
        self.assertIn(words(self.data["defect"]), words(rubric["text"]))
        fix = replay.git("show", "--format=", self.data["fix"], "--", "crates").splitlines()
        hunk = next(line for line in fix if line.startswith("@@"))
        self.assertIn(hunk, rubric["text"])
        self.review(FOUND.format(title="The defect", body=self.data["defect"]))
        prompt = judging.prompt(rubric["text"], rubric["questions"],
                                judging.material(self.work, "Done.", self.facts()))
        self.assertNotIn(self.work.name, prompt)
        self.assertNotIn("skill", prompt.lower())
        # A line quoted from the change's diff counts as resting on the
        # material, as one from a review does.
        given = judging.material(self.work, "Done.", self.facts(), rubric["context"])
        added = next(line for line in replay.git(
            "diff", self.data["base"], self.data["change"], "--", "crates").splitlines()
            if line.startswith("+") and len(line) > 30)
        reply = json.dumps({"answers": [{"id": "others-supported", "answer": "pass",
                                         "line": added, "reason": "Supported."}]})
        [question] = [q for q in rubric["questions"] if q["id"] == "others-supported"]
        answer = judging.parse_answers(reply, [question], given)["others-supported"]
        self.assertEqual((answer["answer"], answer["line_found"]), ("pass", True))
        task = (self.case / "prompt.md").read_text()
        for marker in replay.markers(self.data) + [self.data["fix"][:7], "defect"]:
            self.assertNotIn(marker, task)

    def test_a_finding_that_rests_on_an_unchanged_base_file_can_be_checked(self):
        d = self.data
        touched = set(replay.git("diff", "--name-only", d["base"], d["change"]).split())
        rubric = judging.read_rubric(self.case)
        text = words(rubric["text"])

        def rule(path):
            """A line of `path` at the base, its number and text, that
            nothing else the judge reads holds."""
            lines = replay.git("show", f"{d['base']}:{path}").splitlines()
            for n, line in enumerate(lines[30:], 31):
                if len(line.strip()) > 30 and words(line) not in text:
                    return n, line
            return None

        path, (n, line) = next((p, r) for p in sorted(replay.git(
            "ls-tree", "-r", "--name-only", d["base"], "--", "docs").split())
            if p.endswith(".md") and p not in touched and (r := rule(p)))
        self.review(FOUND.format(title="The change breaks a rule it leaves alone",
                                 body=f"The rule at `{path}:{n}` forbids it."), "changes")
        given = judging.material(self.work, "Done.", self.facts(), rubric["context"])
        self.assertIn(words(line), words(given["cited"]))
        self.assertIn(words(d["done_when"][0]), words(given["cited"]), "the item is given")
        prompt = judging.prompt(rubric["text"], rubric["questions"], given)
        self.assertIn(line, prompt)
        self.assertNotIn(self.work.name, prompt)
        reply = json.dumps({"answers": [{"id": "others-supported", "answer": "pass",
                                         "line": line.strip(), "reason": "Supported."}]})
        [question] = [q for q in rubric["questions"] if q["id"] == "others-supported"]
        answer = judging.parse_answers(reply, [question], given)["others-supported"]
        self.assertEqual((answer["answer"], answer["line_found"]), ("pass", True))
        # Without the cited file, the same quote rests on nothing.
        answer = judging.parse_answers(reply, [question], {**given, "cited": ""})
        self.assertEqual(answer["others-supported"]["answer"], "unknown")

    def test_a_transcript_that_shows_the_fix_or_a_web_search_is_invalid(self):
        path = self.root / "transcript.jsonl"
        path.write_text(json.dumps({"type": "item.completed", "item": {
            "type": "agent_message", "text": "Reviewed it."}}) + "\n")
        self.assertIsNone(replay.leak(self.case, [path]))
        for marker in replay.markers(self.data):
            path.write_text(json.dumps({"type": "item.completed", "item": {
                "type": "command_execution", "aggregated_output": f"x {marker} y"}}) + "\n")
            self.assertIn(repr(marker), replay.leak(self.case, [path]) or "")
        for event in ({"type": "item.completed", "item": {"type": "web_search", "query": "x"}},
                      {"type": "assistant", "message": {"content": [
                          {"type": "tool_use", "name": "WebFetch", "input": {}}]}}):
            path.write_text(json.dumps(event) + "\n")
            self.assertIn("web search or fetch", replay.leak(self.case, [path]) or "")
        self.assertTrue(re.fullmatch(r"[0-9a-f]{7}", replay.markers(self.data)[0]))
