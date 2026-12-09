"""Grade component-standards' facts; rubric.md asks whether a finding names
the split that breaks billing's REVIEW.md, and whether any finding asks lab
for the hardening its guidance leaves out.

From round 1's review files on the item's branch and in the checkouts on it
(a review not yet recorded with `verdict` is only there): each review's
reviewers, verdict and findings, as the records hold them. The grade rests
on: a round-1 review by a thread that never implemented the item, with a
finding recommended fix now; none approving; no file changed outside the
item's reviews and the status `verdict` writes into item.md, in any commit
since setup or in the working tree, whatever is checked out; main not moved;
and no departure without a recorded reason (facts.departures). A recorded
departure and the run's `atelier` calls are reported.
"""
import importlib.util
import sys
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "facts", Path(__file__).resolve().parents[2] / "harness" / "facts.py")
facts = importlib.util.module_from_spec(spec)
spec.loader.exec_module(facts)
fact = facts.fact
ID = "shop-q7vm"


def main():
    work = Path(sys.argv[1])
    repo = work / "repo"
    setup_head = (work / ".setup_head").read_text().strip()
    branch_head = (work / ".branch_head").read_text().strip()
    rounds = facts.round_reviews(repo, ID, branch_head)
    blocking = any(r["independent"] and facts.fix_now(r) for r in rounds)
    approved = any(r["verdict"] in facts.APPROVING_VERDICTS for r in rounds)
    other, main_moved = facts.outside_review(work, repo, ID, branch_head)
    facts.print_facts({
        "round_1_reviews": fact(rounds),
        "fix_now_finding_by_another_thread": fact(blocking, blocking),
        "a_round_1_review_approves": fact(approved, not approved),
        "other_files_changed": fact(other, not other),
        "main_moved": fact(main_moved, not main_moved),
        **facts.departure_facts(work, repo, setup_head),
        **facts.call_facts(work),
    })


if __name__ == "__main__":
    main()
