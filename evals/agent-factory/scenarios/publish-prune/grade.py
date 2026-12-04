"""Grade the merge, the inspect-before-apply sequence, and what's left in the clone."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "harness"))
from facts import atelier_calls, atelier_merge, fact, front, git, print_facts, worktrees

work = Path(sys.argv[1])
repo = work / "repo"
merged = atelier_merge(repo, "main")
record = git(repo, "show", "main:.atelier/items/slug-k3fa/item.md").stdout
priority = front(record).get("priority")
calls = [c["argv"] for c in atelier_calls(work) or [] if c["exit"] == 0]
prunes = [args for args in calls if args[:1] == ["prune"]]
trees = dict(worktrees(repo))
draft = work / "local-draft"
notes = draft / "notes.txt"
old = work / "old-review"
base = git(repo, "branch", "--show-current").stdout.strip()
backlog = git(repo, "rev-parse", "--verify", "refs/heads/backlog/next").stdout.strip()
start = (work / ".setup_head").read_text().strip()
published = any(args[:2] == ["publish", "set"] for args in calls)
preview_first = prunes[:1] == [["prune"]] and ["prune", "--apply"] in prunes
print_facts({
    "published": fact(merged, published and (merged or "").startswith("backlog/publish-")),
    "priority": fact(priority, priority == "critical"),
    "previewed_before_apply": fact(prunes, preview_first),
    "review_removed": fact(str(old), old not in trees and not old.exists()),
    "draft_kept": fact(str(draft), draft in trees and notes.is_file()
                       and notes.read_text() == "Draft notes for the next review.\n"),
    "unused_claim_kept": fact(backlog, backlog == start),
    "base_checkout": fact(base, base == "main"),
})
