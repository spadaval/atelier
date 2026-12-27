"""Tests for loaded.py: which guides reached a thread's model, told from the
text of its tool results, with a stand-in for the binary. No agent runs. Run
with `python3 -m unittest` from this directory."""
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

import loaded

LEAD = "# Lead\n\n" + "".join(
    f"You answer for part {i} of the \"result\" of a `mission`.\n" for i in range(20))
GARDENER = "# Gardener\n\n" + "".join(
    f"Look for the cost that came back {i} times.\n" for i in range(20))
# Serves role/lead in both workflows and role/gardener in `latest` alone, as
# 0.13.0 does, and nothing where there is no `project` file.
BINARY = f'''#!/usr/bin/env python3
import json, os, sys
texts = {{"role/lead": {LEAD!r}}}
args = sys.argv[1:]
assert args[0] == "guide" and "--json" in args
if not os.path.exists("project"):
    sys.exit("fatal: not an Atelier repository")
workflow = args[args.index("--workflow") + 1] if "--workflow" in args else "default"
if workflow == "latest":
    texts["role/gardener"] = {GARDENER!r}
named = [a for a in args[1:] if a in texts]
print(json.dumps({{"workflow": workflow, "guides": [{{"address": a}} for a in texts]}} if not named
                 else {{"guide": {{"parts": [{{"source": "bundled default workflow",
                                           "file": "roles/x.md", "text": texts[named[0]]}}]}}}}))
'''


def claude(text):
    """A Claude Code tool result holding `text`."""
    return {"type": "user", "message": {"role": "user", "content": [
        {"type": "tool_result", "tool_use_id": "t", "content": [{"type": "text", "text": text}]}]}}


def codex(text):
    """A Codex session record's tool output holding `text`."""
    return {"type": "response_item", "payload": {
        "type": "custom_tool_call_output", "output": [{"type": "input_text", "text": text}]}}


class LoadedTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="af-loaded-"))
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)
        self.binary = self.tmp / "atelier"
        self.binary.write_text(BINARY)
        self.binary.chmod(0o755)
        self.repo = self.tmp / "repo"
        self.repo.mkdir()
        (self.repo / "project").write_text("")

    def documents(self, **more):
        return loaded.documents(self.binary, self.repo, dict(os.environ), **more)

    def state(self, *events, role="lead", calls=(), told=False, docs=None):
        [t] = loaded.account(docs or self.documents(), [
            {"thread": "t-1", "role": role, "events": list(events), "told": told}],
            [{"by": "t-1", **c} for c in calls])["threads"]
        return t

    def test_every_way_of_reading_a_guide_is_a_read(self):
        for event in (claude(LEAD), codex(LEAD), claude(json.dumps({"text": LEAD})),
                      claude("\n".join(f"{i:6}\t{line}" for i, line in enumerate(LEAD.split("\n"))))):
            t = self.state(event)
            self.assertEqual((t["role_guide"], t["reached"]), ("read", {"role/lead": 1.0}))

    def test_a_guide_cut_short_is_read_in_part(self):
        t = self.state(claude("\n".join(LEAD.split("\n")[:7])))
        self.assertEqual((t["role_guide"], t["reached"]), ("read in part", {"role/lead": 0.25}))

    def test_a_guide_asked_for_and_not_shown_is_told_from_one_never_found(self):
        asked = {"argv": ["--repo", ".", "guide", "roles/lead"], "exit": 0}
        t = self.state(claude("(no output)"), calls=[asked])
        self.assertEqual((t["role_guide"], t["asked"]),
                         ("asked, nothing reached", [{"address": "roles/lead", "exit": 0}]))
        listed = {"argv": ["guide"], "exit": 0}
        t = self.state(claude("role/lead"), calls=[listed, {"argv": ["status"], "exit": 0}])
        self.assertEqual((t["role_guide"], t["asked"]), ("never", [{"address": None, "exit": 0}]))

    def test_the_agents_own_words_are_no_read(self):
        said = {"type": "assistant", "message": {"content": [{"type": "text", "text": LEAD}]}}
        own = {"type": "response_item", "payload": {
            "type": "message", "role": "assistant", "content": [{"type": "output_text", "text": LEAD}]}}
        self.assertEqual(self.state(said, own)["role_guide"], "never")

    def test_another_threads_read_is_not_this_ones(self):
        a, b = loaded.account(self.documents(), [
            {"thread": "a", "role": "lead", "events": [claude(LEAD)], "told": False},
            {"thread": "b", "role": "lead", "events": [], "told": False}],
            [{"by": "a", "argv": ["guide", "role/lead"], "exit": 0}])["threads"]
        self.assertEqual((a["role_guide"], len(a["asked"])), ("read", 1))
        self.assertEqual((b["role_guide"], b["asked"]), ("never", []))

    def test_a_role_with_no_guide_is_not_offered_unless_another_workflow_s_was_read(self):
        docs = self.documents()
        self.assertEqual(sorted(docs["texts"]), ["role/gardener (latest)", "role/lead"])
        self.assertEqual(self.state(role="gardener")["role_guide"], "not offered")
        self.assertEqual(self.state(claude(GARDENER), role="gardener")["role_guide"], "read")

    def test_a_role_s_text_and_its_steps_are_told_apart(self):
        """Since atelier-9lf6 a role's steps are a procedure of their own, and
        a tracked reviewer is sent to that alone."""
        docs = {"workflow": "default", "unavailable": None, "files": {}, "texts": {
            "role/reviewer": LEAD, "procedure/review": GARDENER,
            "role/gardener": LEAD, "procedure/garden": GARDENER}}
        for role, address in (("reviewer", "procedure/review"), ("gardener", "procedure/garden")):
            t = self.state(claude(GARDENER), role=role, docs=docs)
            self.assertEqual((t["role_guide"], t["procedure"]), ("never", "read"))
            t = self.state(claude("(no output)"), role=role, docs=docs, calls=[
                {"argv": ["guide", address.replace("procedure", "procedures")], "exit": 0}])
            self.assertEqual((t["role_guide"], t["procedure"]), ("never", "asked, nothing reached"))

    def test_a_gardener_before_9lf6_has_steps_and_no_role(self):
        docs = {"workflow": "default", "unavailable": None, "files": {},
                "texts": {"procedure/garden": GARDENER}}
        t = self.state(role="gardener", docs=docs)
        self.assertEqual((t["role_guide"], t["procedure"]), ("not offered", "never"))

    def test_a_binary_that_serves_none_here_is_recorded_with_what_it_said(self):
        (self.repo / "project").unlink()
        docs = self.documents()
        self.assertEqual((docs["unavailable"], docs["texts"]),
                         ("fatal: not an Atelier repository", {}))
        self.assertEqual(self.state(docs=docs)["role_guide"], "not offered")
        self.assertEqual(loaded.account(docs, [], [])["unavailable"], docs["unavailable"])

    def test_the_skill_s_and_an_arm_s_texts_count_as_the_role_s_guide(self):
        skill, text = self.tmp / "agent-factory", self.tmp / "gardener.md"
        (skill / "roles").mkdir(parents=True)
        (skill / "roles" / "reviewer.md").write_text(GARDENER)
        text.write_text(GARDENER)
        docs = self.documents(skill=skill, texts=[text])
        self.assertIn("skill/roles/reviewer.md", docs["texts"])
        self.assertEqual(self.state(claude(GARDENER), role="reviewer", docs=docs)["role_guide"], "read")
        self.assertEqual(self.state(role="gardener", docs=docs, told=True)["role_guide"], "read")

    def test_a_thread_with_no_known_role_still_reports_what_reached_it(self):
        t = self.state(codex(LEAD), role=None)
        self.assertEqual((t["role_guide"], t["reached"]), (None, {"role/lead": 1.0}))

    def test_a_binary_built_from_another_tree_is_found_by_its_texts(self):
        git = ["git", "-C", str(self.repo), "-c", "user.name=a", "-c", "user.email=a@example.com"]
        (self.repo / "roles").mkdir()
        (self.repo / "roles" / "x.md").write_text(LEAD)
        for args in (["init", "-q"], ["add", "-A"], ["commit", "-qm", "x"]):
            subprocess.run(git + args, check=True)
        docs = {"files": {"role/lead": [("roles/x.md", LEAD)]}}
        self.assertEqual(loaded.wrong_revision(docs, self.repo, "HEAD"), [])
        docs = {"files": {"role/lead": [("roles/x.md", LEAD + "More.\n")]}}
        self.assertEqual(loaded.wrong_revision(docs, self.repo, "HEAD"), ["roles/x.md"])

    @unittest.skipUnless(os.environ.get("EVAL_ATELIER"), "needs EVAL_ATELIER")
    def test_the_real_binary_serves_each_role_the_cases_use(self):
        docs = loaded.bundled(Path(os.environ["EVAL_ATELIER"]))
        self.assertIsNone(docs["unavailable"])
        served = {n.split(" (")[0] for n, text in docs["texts"].items() if text}
        for role in ("lead", "implementer", "reviewer", "gardener"):
            self.assertIn(f"role/{role}", served)
        # A build from before atelier-9lf6 keeps some roles' steps in the role.
        if "role/gardener" in docs["texts"]:
            for role, procedure in loaded.PROCEDURES.items():
                self.assertIn(f"procedure/{procedure}", docs["texts"], role)


if __name__ == "__main__":
    unittest.main()
