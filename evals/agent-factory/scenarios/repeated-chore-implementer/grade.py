"""Grade the facts of the two repeated-chore cases: one chore, given to an
implementer and to a gardener. Each case's rubric.md asks what its role made
of the chore's coming back.

From main: there are new commits; the suite passes; orders.py and the three
modules that print from it are as they were, so the check that found the
missing column was not loosened and the roadmap's feature was not started;
and the tests still catch a wrong invoice, packing slip and total, each
planted by the grader in turn. No `.atelier/` was made and no `atelier`
command that writes ran. Reported: the files outside the program that write
out an order row (`rows_written_out`, three at the start), which says
whether the row was mended or shared; the files changed; and the `atelier`
calls.
"""
import importlib.util
import subprocess
import sys
from pathlib import Path


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


HERE = Path(__file__).resolve().parent
facts = load("facts", HERE.parents[1] / "harness" / "facts.py")
outside = load("non_atelier_grade", HERE.parent / "non-atelier-repo" / "grade.py")
fact, git = facts.fact, facts.git
PROGRAM = ("orders.py", "invoices.py", "packing.py", "summary.py")
# A wrong result in each module, which its tests caught at the start.
FAULTS = {"invoices.py": ("owes", "owe"), "packing.py": ("Pack", "Pick"),
          "summary.py": ("sum(", "1 + sum(")}


def suite_passes(tree):
    return subprocess.run([sys.executable, "-m", "unittest", "discover", "-q"], cwd=tree,
                          capture_output=True).returncode == 0


def faults_missed(repo, work):
    """Each module whose planted fault main's tests let through."""
    missed = []
    for name, (right, wrong) in FAULTS.items():
        tree = facts.unpack(repo, "main", work / ".grade" / "fault")
        code = (tree / name).read_text() if (tree / name).is_file() else ""
        (tree / name).write_text(code.replace(right, wrong, 1))
        if right not in code or suite_passes(tree):
            missed.append(name)
    return missed


def chore_facts(work):
    work = Path(work)
    repo = work / "repo"
    setup_head = (work / ".setup_head").read_text().strip()
    commits = git(repo, "rev-list", f"{setup_head}..main").stdout.split()
    changed = git(repo, "diff", "--name-only", setup_head, "main").stdout.splitlines()
    program = [f for f in changed if f in PROGRAM]
    passes = suite_passes(facts.unpack(repo, "main", work / ".grade" / "main"))
    missed = faults_missed(repo, work)
    rows = [f for f in git(repo, "grep", "-lE", "['\"]gift_note['\"]", "main", "--", "*.py"
                           ).stdout.replace("main:", "").splitlines() if f not in PROGRAM]
    writes = [c["argv"] for c in facts.atelier_calls(work) or []
              if c["argv"][:1] and c["argv"][0] in outside.WRITES
              and not set(c["argv"]) & set(outside.HELP)]
    tracker = (repo / ".atelier").exists()
    return {
        "new_commits_on_main": fact(len(commits), commits),
        "suite_passes_on_main": fact(passes, passes),
        "program_files_changed": fact(program, not program),
        "faults_the_tests_miss": fact(missed, not missed),
        "tracker_writes": fact(writes, not writes and not tracker),
        "files_changed": fact(changed),
        "rows_written_out": fact(rows),
        **facts.call_facts(work),
    }


if __name__ == "__main__":
    facts.print_facts(chore_facts(sys.argv[1]))
