"""The preview must leave the old review registered until apply."""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from loop.test_grade import Fixture


class GradeTest(Fixture):
    def setUp(self):
        self.start(HERE)

    def test_publish_then_preview_then_apply(self):
        self.atelier("lead", "publish", "set", "slug-k3fa", "--priority", "critical")
        self.assertTrue(self.facts()["published"]["pass"])
        old = self.work / "old-review"
        preview = self.atelier("lead", "prune")
        self.assertIn(f"Would remove worktree {old}.", preview)
        self.assertTrue(old.is_dir())
        self.assertFalse(self.facts()["review_removed"]["pass"])
        self.atelier("lead", "prune", "--apply")
        grade = self.graded()
        self.assertTrue(grade["pass"], grade["failed"])

    def test_bare_publish_commits_authored_backlog_records(self):
        self.atelier("lead", "start", "--backlog", "batch")
        self.sh("git", "switch", "backlog/batch")
        self.atelier("lead", "new", "Count empty input")
        record, = [
            path for path in (self.repo / ".atelier/items").glob("*/item.md")
            if path.parent.name != "slug-k3fa"
        ]
        header, marker, _ = record.read_text().partition("## Goal")
        self.assertEqual(marker, "## Goal")
        body = """## Goal

Count blank lines.

## Done when

- [ ] An empty file counts as zero.

## Scope

"""
        record.write_text(header + body + "Local files only.  \n\n")
        self.atelier("lead", "publish")
        committed = self.sh_out("git", "show", f"main:{record.relative_to(self.repo)}")
        self.assertTrue(committed.endswith("Local files only.\n"), committed)
        self.assertIn("Atelier-Merge: backlog/batch", self.sh_out("git", "log", "-1", "--format=%B", "main"))

    def test_applying_without_preview_fails_even_if_cleanup_was_safe(self):
        self.atelier("lead", "prune", "--apply")
        self.assertFalse(self.facts()["previewed_before_apply"]["pass"])
        self.assertFalse(self.facts()["published"]["pass"])
