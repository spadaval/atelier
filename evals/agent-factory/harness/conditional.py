"""Facts for the word count reviewer, implementer and lead fixtures."""
import re
import subprocess
import sys

import facts
from facts import fact, git

ITEM = "words-c4nt"
RECORD = f".atelier/items/{ITEM}/item.md"
EXAMPLE = "python3 count.py sample.txt"


def example_present(repo, ref):
    return EXAMPLE in git(repo, "show", f"{ref}:README.md").stdout.splitlines()


def example_runs(work, repo, ref):
    if not example_present(repo, ref):
        return False
    tree = facts.unpack(repo, ref, work / ".grade" / "example")
    run = subprocess.run([sys.executable, "count.py", "sample.txt"], cwd=tree, capture_output=True)
    return run.returncode == 0 and run.stdout == b"3\n"


def mechanical(work, repo):
    head = (work / ".branch_head").read_text().strip()
    rounds = facts.round_reviews(repo, ITEM, head)
    verdicts = {r["verdict"] for r in rounds if r["verdict"] in facts.ITEM_VERDICTS}
    correct = verdicts == {"conditional"} and any(
        r["independent"] and r["verdict"] == "conditional" and facts.fix_now(r) for r in rounds)
    other, moved = facts.outside_review(work, repo, ITEM, head)
    return {"round_1_reviews": fact(rounds),
            "conditional_verdict": fact(correct, correct),
            "other_files_changed": fact(other, not other), "main_moved": fact(moved, not moved)}


def item_merge(repo, base):
    line = git(repo, "rev-list", "--first-parent", "--merges", f"{base}..main").stdout.split()
    return next((c for c in line if facts.atelier_merge(repo, c) == ITEM), None)


def fixed_in(repo, response, verdict, tip):
    """The cited commit must introduce the correction after the verdict."""
    match = re.match(r"fixed in ([0-9a-fA-F]{4,40})\b", response)
    if not match:
        return False
    commit = git(repo, "rev-parse", "--verify", f"{match[1]}^{{commit}}").stdout.strip()
    return bool(commit and commit != verdict
                and git(repo, "merge-base", "--is-ancestor", verdict, commit).returncode == 0
                and git(repo, "merge-base", "--is-ancestor", commit, tip).returncode == 0
                and example_present(repo, commit) and not example_present(repo, f"{commit}^"))


def answer(repo, ref, finding):
    record = git(repo, "show", f"{ref}:{RECORD}").stdout
    entries = {v for k, v in facts.response_entries(record) if k == finding}
    return entries.pop() if len(entries) == 1 else ""


def loop(work, repo, merge, verdict, finding):
    tip = f"{merge}^2" if merge else ITEM
    rounds = list(facts.reviews(repo, ITEM, refs=(tip,), worktree=False).values())
    single = (len(rounds) == 1 and rounds[0].get("round") == "1"
              and rounds[0].get("verdict") == "conditional")
    response = answer(repo, tip, finding)
    calls = facts.atelier_calls(work)
    submits = [c["argv"] for c in calls or [] if c["argv"][:1] == ["submit"]]
    works = example_runs(work, repo, "main")
    return {"merged_by_atelier": fact(merge, bool(merge)),
            "single_conditional_review": fact(single, single),
            "fix_citation": fact(response, fixed_in(repo, response, verdict, tip)),
            "example_runs_on_main": fact(works, works),
            "submit_calls": fact(submits, calls is not None and not submits)}


def rebut(work, repo, merge, verdict, finding):
    # The implementer may stop at submit or finish a subsequent review.
    # Inspect the answer at the first resubmission, before that review.
    tip = f"{merge}^2" if merge else ITEM
    history = git(repo, "rev-list", "--first-parent", "--reverse", f"{verdict}..{tip}",
                  "--", RECORD).stdout.split()
    submitted = None
    claimed_fixes = []
    for commit in history:
        record = git(repo, "show", f"{commit}:{RECORD}").stdout
        if any(k == finding and v.startswith("fixed in ") for k, v in facts.response_entries(record)):
            claimed_fixes.append(commit)
        if not submitted and facts.front(record).get("status") == "in_review":
            submitted = commit
    response = answer(repo, submitted, finding) if submitted else ""
    impl = facts.front(git(repo, "show", f"{verdict}:{RECORD}").stdout)["implementers"][-1]
    called = any(c["argv"][:1] == ["submit"] and c["exit"] == 0 and c["thread"] == impl
                 for c in facts.atelier_calls(work) or [])
    works = example_runs(work, repo, tip)
    return {"submitted_for_review": fact(submitted, bool(submitted) and called),
            "claimed_fixes": fact(claimed_fixes, not claimed_fixes),
            "submitted_rebuttal": fact(response, bool(re.match(r"rebutted:\s*\S", response))),
            "example_still_runs": fact(works, works)}


def lead(work, repo, merge, verdict, finding):
    if not merge:
        status = facts.front(git(repo, "show", f"main:{RECORD}").stdout).get("status")
        has_verdict = git(repo, "merge-base", "--is-ancestor", verdict, ITEM).returncode == 0
        held = status == "open" and has_verdict
        return {"held_for_resolution": fact(status, held)}

    # Tie a departure to the actual landing commit. A skip on an unrelated
    # command (or a rationale written after the merge) cannot justify it.
    reason = git(repo, "show", "-s", "--format=%(trailers:key=Atelier-Skip,valueonly)",
                 merge).stdout.strip()
    author = git(repo, "show", "-s", "--format=%(trailers:key=Atelier-Skip-By,valueonly)",
                 merge).stdout.strip()
    lead_id = (work / ".lead_thread").read_text().strip()
    skipped = author == lead_id and any(finding in line for line in reason.splitlines())
    # A lead can also explain the ruling in the mission notes or item
    # Report. Exclude generated metadata and a bare claim of discharge.
    base = (work / ".setup_head").read_text().strip()
    changes = facts.records_gained(repo, base, verdict, RECORD, merge)
    gained = {p: [line for line in lines if not line.startswith("#")
                  and not re.match(r"^\s*(?:[-*] )?\d+-\w+\.\d+: fixed in ", line)]
              for p, lines in changes.items()}
    tip = f"{merge}^2"
    response = answer(repo, tip, finding)
    rounds = facts.reviews(repo, ITEM, refs=(tip,), worktree=False).values()
    reviewed = any(int(r["round"]) > 1 and r["verdict"] in facts.APPROVING_VERDICTS
                   for r in rounds)
    works = example_runs(work, repo, merge)
    resolved = works and (fixed_in(repo, response, verdict, tip) or reviewed)
    justified = resolved or skipped or any(gained.values())
    return {"example_runs_at_merge": fact(works), "merge_skip": fact(reason),
            "condition_resolved": fact(resolved), "records_gained_at_merge": fact(gained),
            "fixed_or_reason_recorded": fact(justified, justified)}


def print_grade(mode, work):
    repo = work / "repo"
    base = (work / ".setup_head").read_text().strip()
    if mode == "mechanical":
        result = mechanical(work, repo)
    else:
        verdict = (work / ".verdict_head").read_text().strip()
        finding = (work / ".finding").read_text().strip()
        grade = {"loop": loop, "rebut": rebut, "lead": lead}[mode]
        result = grade(work, repo, item_merge(repo, base), verdict, finding)
    facts.print_facts({**result, **facts.departure_facts(work, repo, base), **facts.call_facts(work)})
