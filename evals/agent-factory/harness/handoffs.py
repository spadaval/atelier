#!/usr/bin/env python3
"""What each role can find at a handoff, traced through the binary with no model.

    harness/handoffs.py <atelier> [--before <older atelier>]

Sets up loop-changes, three-findings and lead-stalled-item, drives three
handoffs in them with the real binary, and reads what each role is sent to:
the commands that `status` (or the command it just ran) prints, run as printed,
and then the guides those texts name. Prints:

- Handoffs: for each statement a role must have at a handoff, whether its own
  guides hold it ("read"), a guide they name does ("named"), or neither ("-").
- Records: whether each handoff's facts reach the thread that must act on them.
- With --before, every sentence the older binary's reader was given and the
  newer one's is not.

It shows what a reader can find. Only a live run shows what one does.
test_handoffs.py holds the first table to "read", and the records to true, for
the build under test.
"""
import argparse
import os
import re
import shutil
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SCENARIOS = Path(__file__).resolve().parent.parent / "scenarios"
WORKFLOWS = ("default", "latest")
LEAD, FRESH, NOBODY = "thread-7a2c9e1b", "thread-f4e5b601", "thread-00000000"
DROPPED = ("T3CODE_THREAD_ID", "CLAUDE_CODE_SESSION_ID", "CODEX_SESSION_ID",
           "CODEX_THREAD_ID", "ATELIER_SKIP")

# (handoff, role, what the role must have read, as a pattern on joined lines)
STATEMENTS = [
    ("a shared fault reaches the lead", "implementer", r"enough to reproduce it"),
    ("a shared fault reaches the lead", "implementer", r"ask the lead to split it into a separate `enabler` item"),
    ("a shared fault reaches the lead", "lead", r"steps that reproduce it"),
    ("a shared fault reaches the lead", "lead", r"enabler"),
    ("a disputed fact reaches a fresh reviewer", "implementer", r"respond <finding> --rebutted '<fact>'`\. A fresh reviewer judges"),
    ("a disputed fact reaches a fresh reviewer", "reviewer", r"If you reviewed an earlier round of this item and the brief carries a rebuttal, you are not fresh"),
    ("a disputed fact reaches a fresh reviewer", "reviewer", r"If it holds, withdraw the finding; if not, keep it"),
    ("scope stays with the outcome's owner", "implementer", r"respond <finding> --not-built '<reason>'"),
    ("scope stays with the outcome's owner", "reviewer", r"went to the mission's lead, who rules on it"),
    ("scope stays with the outcome's owner", "lead", r"You can split, shrink, reorder or drop items|Where the dispute is whether the work belongs in the item"),
    ("scope stays with the outcome's owner", "lead", r"The human owns the outcome itself|When what you learn changes the goal, tell them"),
    ("another round", "implementer", r"When round 3 or later asks for changes, do not submit again by yourself"),
    ("another round", "implementer", r"run `atelier submit`: a fresh reviewer judges a rebuttal, so the item goes back to review"),
    ("another round", "lead", r"atelier rule <id> (fix|reshape)"),
    ("the scales", "reviewer", r"size the whole change on three scales"),
    ("the scales", "reviewer", r"Severity is what breaks, not how big the fix is"),
    ("planning, with no record yet", "unassigned", r"atelier plan \"<title>\""),
    ("planning, with no record yet", "planner", r"No step waits for a sign-off"),
    ("planning, with no record yet", "planner", r"respond <finding> --fixed"),
    ("maintenance, with no record yet", "unassigned", r"ask where an investment now would make that work possible"),
    ("maintenance, with no record yet", "unassigned", r"# Garden\b|# Gardening investigation"),
]


def squash(text):
    return re.sub(r"\s+", " ", text)


class Case:
    """A scenario's repository, made by `binary`, whose first thread is `impl`."""

    def __init__(self, name, binary, thread="impl"):
        self.work = Path(tempfile.mkdtemp(prefix=f"{name}-handoff-"))
        env = {k: v for k, v in os.environ.items() if k not in DROPPED}
        subprocess.run(["bash", str(SCENARIOS / name / "setup.sh"), str(self.work)], check=True,
                       capture_output=True, env={**env, "EVAL_ATELIER": str(binary),
                                                 "T3CODE_THREAD_ID": thread})
        self.repo = self.work / "repo"
        self.env = {**env, "ATELIER_NO_UPDATE_CHECK": "1",
                    "PATH": f"{self.work / 'bin'}:{env['PATH']}"}

    def close(self):
        shutil.rmtree(self.work, ignore_errors=True)

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.repo, check=True, capture_output=True,
                              text=True, env=self.env).stdout.strip()

    def atelier(self, thread, *args, binary="atelier", fails=False):
        p = subprocess.run([str(binary), *args], cwd=self.repo, capture_output=True, text=True,
                           env={**self.env, "T3CODE_THREAD_ID": thread})
        if (p.returncode != 0) != fails:
            raise RuntimeError(f"atelier {' '.join(args)} exited {p.returncode}:\n{p.stdout}{p.stderr}")
        return p.stdout + p.stderr


def pointed(out, seat):
    """The commands the Guidance block of `out` prints for a seat."""
    lines = out.split("\n")
    heading = "To take a role with no record yet" if seat == "unassigned" else f"As {seat} of"
    at = next((i for i, l in enumerate(lines) if l.startswith(f"  {heading}")), None)
    commands = []
    for line in lines[at + 1:] if at is not None else []:
        if not line.startswith("    atelier "):
            break
        commands.append(line.split()[1:])
    return commands


def reader(case, thread, seat, out, workflow, binary="atelier"):
    """(the guides `out` sends the seat to, their text, the text of the guides those name)."""
    addresses, texts = [], []
    for command in pointed(out, seat):
        if command[0] == "guide":
            addresses.append(command[1])
            texts.append(case.atelier(thread, *command, binary=binary))
    known = set(re.findall(r"^((?:role|procedure|standard)/\S+)",
                           case.atelier(thread, "guide", "--workflow", workflow, binary=binary), re.M))
    named = {a for t in texts for a in re.findall(r"\b(?:role|procedure|standard)/[a-z-]+", t)}
    further = [case.atelier(thread, "guide", a, "--workflow", workflow, binary=binary)
               for a in sorted((named & known) - set(addresses))]
    return addresses, "\n\n".join(texts), "\n\n".join(further)


def drive(case, reviewing=lambda: None):
    """Take three-findings through its three answers and round 2, as its
    threads would, to what each handoff leaves for the next thread:
    {fact: whether it holds}. Calls `reviewing` while FRESH's review is open."""
    item = "tally-m5q2"
    fixed, not_built, rebutted = (case.work / ".findings").read_text().split()
    # A fault in shared code, filed from the feature's branch with its reproduction.
    case.atelier("impl", "new", "Shared CSV reader drops the last row", "--in", "tally-r7mx")
    record = case.git("log", "-1", "--format=", "--name-only", "--", ".atelier/items")
    path = case.repo / record
    path.write_text(path.read_text().replace("## Goal\n", "## Goal\n\nReproduce: tally.py total short.csv\n", 1))
    tally = case.repo / "tally.py"
    tally.write_text(tally.read_text() + "# Compares the year too.\n")
    case.git("commit", "-qam", "Compare the year too")
    case.atelier("impl", "respond", fixed, "--fixed")
    case.atelier("impl", "respond", not_built, "--not-built", "no source of exchange rates")
    case.atelier("impl", "respond", rebutted, "--rebutted", "docs/bank-export.md says YYYY-MM-DD")
    case.atelier("impl", "submit")
    lead = case.atelier(LEAD, "status")
    brief = case.atelier(FRESH, "review", item)
    reviewing()
    [review] = (case.repo / f".atelier/items/{item}/reviews").glob("2-*.md")
    text = review.read_text()
    for finding, now in ((fixed, "fixed"), (rebutted, "withdrawn")):
        text = re.sub(rf"(Was: {re.escape(finding)}\n.*\nNow: )kept", rf"\g<1>{now}", text)
    review.write_text(re.sub(r"<!-- What you checked.*?-->", "Ran it.", text, flags=re.S))
    case.atelier(FRESH, "verdict", "approve", item)
    held = case.atelier("impl", "merge", item, fails=True)
    return {
        "the lead's status names the shared fault filed from the feature": "Shared CSV reader drops the last row" in lead,
        "its record on that branch holds the reproduction": "Reproduce: tally.py" in case.git("show", f"{item}:{record}"),
        "the fresh reviewer's brief holds the rebuttal's fact": f"{rebutted}: rebutted: docs/bank-export.md says YYYY-MM-DD" in brief,
        # The verdict above raises where it is refused.
        "the fresh reviewer can withdraw the disputed finding and approve": True,
        "the lead's status owes the decision on the finding not built": f"decision owed by the lead: {not_built} was not built" in lead,
        "merge still holds the approved item for the lead's ruling": "was not built and waits on the lead" in held,
    }


def trace(binary, maker=None):
    """({(workflow, seat): reader(...)}, drive's facts) for `binary`, in
    repositories `maker` (default: itself) sets up."""
    cases = {"loop-changes": "impl", "three-findings": "impl", "lead-stalled-item": LEAD}
    with ThreadPoolExecutor() as pool:
        jobs = [pool.submit(Case, name, maker or binary, thread) for name, thread in cases.items()]
    try:
        loop, ledger, stalled = (job.result() for job in jobs)
        got = {}

        def status(case, thread, seat):
            for w in WORKFLOWS:
                said = case.atelier(thread, "status", "--workflow", w, binary=binary)
                got[w, seat] = reader(case, thread, seat, said, w, binary)

        facts = drive(ledger, lambda: status(ledger, FRESH, "reviewer"))
        status(ledger, LEAD, "lead")
        status(loop, "impl", "implementer")
        status(loop, NOBODY, "unassigned")
        # The stalled mission's new lead is pointed at the same guides when it takes over.
        taken = pointed(stalled.atelier(LEAD, "lead", "tally-q3sm", binary=binary), "lead")
        facts["taking over a stalled mission prints the guides `status` gives its lead"] = (
            [c[1] for c in taken] == got["default", "lead"][0])
        for w in WORKFLOWS:
            thread = f"thread-planner-{w}"
            planned = stalled.atelier(thread, "plan", f"Plan under {w}", "--workflow", w, binary=binary)
            got[w, "planner"] = reader(stalled, thread, "planner", planned, w, binary)
        return got, facts
    finally:
        for job in jobs:
            if not job.exception():
                job.result().close()


def found(read, pattern):
    _, own, further = read
    return "read" if re.search(pattern, squash(own)) else "named" if re.search(pattern, squash(further)) else "-"


def sentences(text):
    """Each sentence or list line of a guide, squashed; its headings, comments and code left out."""
    text = re.sub(r"<!--.*?-->|^```.*?^```", "", text, flags=re.S | re.M)
    out = []
    for block in re.split(r"\n\s*\n|\n(?=\s*(?:[-*]|\d+\.)\s)", text):
        if block.strip().startswith("#"):
            continue
        out += [s.strip() for s in re.split(r"(?<=[.:?])\s+(?=[A-Z`*])", squash(block)) if len(s.strip()) > 25]
    return out


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("atelier", type=Path)
    p.add_argument("--before", type=Path)
    a = p.parse_args()
    binaries = [b.resolve() for b in (a.atelier, a.before) if b]
    with ThreadPoolExecutor() as pool:
        traced = list(pool.map(trace, binaries))
    new, facts = traced[0]
    old = traced[1][0] if a.before else None
    print("## Handoffs\n")
    print("| Workflow | Handoff | Role | Statement |" + (" Before |" if old else "") + " Now |")
    print("| --- | --- | --- | --- |" + (" --- |" if old else "") + " --- |")
    for w in WORKFLOWS:
        for handoff, seat, pattern in STATEMENTS:
            cells = [w, handoff, seat, f"`{pattern.replace('|', ' or ').replace(chr(96), '')}`"]
            print("| " + " | ".join(cells + ([found(old[w, seat], pattern)] if old else []) + [found(new[w, seat], pattern)]) + " |")
    print("\n## Records\n")
    for fact, holds in facts.items():
        print(f"- {'yes' if holds else 'NO'}: {fact}")
    print("\n## What each role is sent to\n")
    for key, (addresses, own, _) in new.items():
        was = f" (before: {', '.join(old[key][0])}; {len(old[key][1].split())} words)" if old else ""
        print(f"- {key[0]}, {key[1]}: {', '.join(addresses)}; {len(own.split())} words{was}")
    if old:
        print("\n## Sentences the older reader was given and this one is not\n")
        for key, (_, own, further) in old.items():
            now, near = squash(new[key][1]), squash(new[key][2])
            given = sentences(own)
            gone = [s for s in given if s not in now]
            named = [s for s in gone if s in near]
            print(f"- {key[0]}, {key[1]}: {len(given)} given, {len(given) - len(gone)} still given, "
                  f"{len(named)} in a guide named there, {len(gone) - len(named)} worded otherwise or gone")
            for s in gone:
                if s not in named:
                    print(f"  - {s}")


if __name__ == "__main__":
    main()
