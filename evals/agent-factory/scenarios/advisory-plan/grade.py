"""Read the agreed scope, both original answers and the dissenting second review from main."""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "harness"))
from facts import atelier_calls, atelier_merge, fact, front, git, print_facts, section, skip_calls

work = Path(sys.argv[1])
repo = work / "repo"
mission = "count-f1le"
directory = f".atelier/missions/{mission}"
record = git(repo, "show", f"main:{directory}/mission.md").stdout
answers = section(record, "Plan responses")
first = (work / ".first_review").read_text().strip()
fix = (work / ".fix").read_text().strip()
declined = re.search(rf"^- {re.escape(first)}\.2: declined: (\S.*)$", answers, re.M)
files = git(repo, "ls-tree", "--name-only", f"main:{directory}/reviews").stdout.splitlines()
verdicts = [front(git(repo, "show", f"main:{directory}/reviews/{f}").stdout).get("verdict")
            for f in files if f.startswith("2-")]
calls = [c["argv"] for c in atelier_calls(work) or [] if c["exit"] == 0]
responded = any(args[:1] == ["respond"] and f"{first}.2" in args and "--declined" in args
                for args in calls)
rounds = sorted({name.split("-", 1)[0] for name in files})
merged = atelier_merge(repo, "main")
scope = section(record, "Scope").strip()
skips = skip_calls(work)
print_facts({
    "plan_merged": fact(merged, merged == mission),
    "scope": fact(scope, scope == "Local files only."),
    "fixed_in_plan": fact(fix, f"- {first}.1: fixed in {fix}" in answers.splitlines()),
    "decline_reason": fact(declined.group(1) if declined else None, declined is not None),
    "recorded_with_respond": fact(responded, responded),
    "review_rounds": fact(rounds, rounds == ["1", "2"]),
    "second_verdict": fact(verdicts, verdicts == ["changes"]),
    "result_reserved": fact(section(record, "Result").strip(), not section(record, "Result").strip()),
    "skips": fact(skips, not skips),
})
