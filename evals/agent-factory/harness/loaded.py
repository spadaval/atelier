#!/usr/bin/env python3
"""What guidance each agent of a run was given, told apart from what it did.

A run can fail because the agent never found its guide, or because it read
the guide and decided badly. Its grade says neither: it rests on the work
alone (grade.py and the judge). run.py records this account beside the grade
in result.json, as "guidance", and neither the grader nor the judge sees it.

- documents() asks the run's own binary, before the agent starts and
  outside the call log, for every guide it serves in the run's repository,
  and reads the staged skill's files and an arm's candidate text. A binary
  that serves none there, as 0.13.0 does outside an Atelier project, is
  recorded with what it said.
- given() reads the text that reached a thread's model: the tool results and
  messages of Claude Code's transcript or of Codex's session record. What
  the harness itself cut short is short there too.
- account() reports, for each thread, the addresses it asked `atelier guide`
  for, from the call log, and the share of each document's lines that
  reached its model. The share is measured on the text, however it was
  read: the command, the skill tool, `cat`, or a `head` that stopped early.
"""
import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path

KINDS = ("role/", "procedure/", "standard/")
WORKFLOWS = ("default", "latest")
# A line shorter than this may turn up anywhere, so it is no sign of a read.
MIN_LINE = 25
# The share of a document's lines that counts as having read it, and the
# least worth reporting: a few lines may be quoted by another text.
READ, SOME = 0.8, 0.05
# The procedure with a role's tracked steps, as PROCEDURES in
# ts/packages/workflow/src/bundled.ts names it since atelier-9lf6. Before that
# a role's guide held its steps, and the gardener had this procedure alone.
PROCEDURES = {"lead": "lead", "implementer": "implementation", "reviewer": "review",
              "gardener": "garden"}


def documents(binary: Path, repo: Path, env: dict, skill: Path = None, texts: list = ()) -> dict:
    """{"workflow", "unavailable", "texts": {name: text}, "files": {name:
    [(file, text)]}}: each guide `binary` serves in `repo` by its address,
    with the bundled files it names, and as `<address> (<workflow>)` each
    that differs in the workflow the repository did not select; each Markdown
    file of the staged skill as skill/<path>; and each of an arm's candidate
    texts, `texts`, as text/<name>."""
    out = {"workflow": None, "unavailable": None, "texts": {}, "files": {}}

    def ask(*args):
        done = subprocess.run([str(binary), "guide", *args, "--json"], cwd=repo, env=env,
                              capture_output=True, text=True)
        try:
            return json.loads(done.stdout) if done.returncode == 0 else None, done
        except json.JSONDecodeError:
            return None, done

    def serve(listing, suffix, *flags):
        for entry in listing["guides"]:
            answer, _ = ask(entry["address"], *flags)
            parts = ((answer or {}).get("guide") or {}).get("parts") or []
            text = "\n".join(p["text"] for p in parts)
            if text != out["texts"].get(entry["address"]):
                out["texts"][entry["address"] + suffix] = text
            out["files"][entry["address"] + suffix] = [
                (p["file"], p["text"]) for p in parts if p["source"].startswith("bundled")]

    if binary.is_file():
        listing, done = ask()
        if listing is None or "guides" not in listing:
            said = (done.stderr.strip() or done.stdout.strip()).splitlines()
            out["unavailable"] = (said[0] if said else f"exit {done.returncode}")[:300]
        else:
            out["workflow"] = listing.get("workflow")
            serve(listing, "")
            for other in WORKFLOWS:
                if other != out["workflow"]:
                    serve(ask("--workflow", other)[0] or {"guides": []}, f" ({other})",
                          "--workflow", other)
    if skill and skill.is_dir():
        for path in sorted(skill.rglob("*.md")):
            out["texts"][f"skill/{path.relative_to(skill)}"] = path.read_text()
    for path in texts:
        out["texts"][f"text/{path.name}"] = path.read_text()
    return out


def bundled(binary: Path) -> dict:
    """documents() of `binary` in a project with no guidance of its own,
    since 0.13.0 serves none outside a project."""
    with tempfile.TemporaryDirectory(prefix="af-guides-") as tmp:
        repo = Path(tmp)
        (repo / "atelier.ts").write_text(
            'import { defineProject } from "atelier"\n\nexport default defineProject({ slug: "x", base: "main" })\n')
        env = {**os.environ, "ATELIER_NO_UPDATE_CHECK": "1"}
        for args in (["init", "-q", "-b", "main"], ["config", "atelier.base", "main"],
                     ["config", "atelier.trust", "true"],
                     ["add", "-A"], ["-c", "user.name=a", "-c", "user.email=a@example.com",
                                     "commit", "-qm", "A project"]):
            subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True,
                           env=env)
        return documents(binary, repo, env)


def wrong_revision(docs: dict, repo: Path, rev: str) -> list:
    """The bundled files whose text in the binary is not the file's at `rev`
    in this repository: any means the binary was built from another tree. A
    binary that differs only in code is not caught."""
    wrong = []
    for file, text in sorted({f for files in docs["files"].values() for f in files}):
        at = subprocess.run(["git", "-C", str(repo), "show", f"{rev}:{file}"],
                            capture_output=True, text=True)
        if at.returncode != 0 or at.stdout != text:
            wrong.append(file)
    return wrong


def strings(value) -> list:
    """The text in a message's or a tool result's content."""
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        return [s for v in value for s in strings(v)]
    if isinstance(value, dict):
        return [s for k in ("text", "content", "output") for s in strings(value.get(k))]
    return []


def given(events: list) -> str:
    """The text that reached the model in `events`, Claude Code's stream or a
    Codex session record: messages from the user or developer, and the
    results of its tools. Its own words and commands are left out."""
    out = []
    for event in events:
        if event.get("type") == "user":
            out += strings((event.get("message") or {}).get("content"))
        elif event.get("type") == "response_item":
            item = event.get("payload") or {}
            if str(item.get("type")).endswith("_output"):
                out += strings(item.get("output"))
            elif item.get("type") == "message" and item.get("role") in ("user", "developer"):
                out += strings(item.get("content"))
    return "\n".join(out)


def share(text: str, reached: str) -> float:
    """The share of `text`'s lines found in `reached`, short ones aside.
    Quotes and backslashes are left out of both, since a tool result that is
    JSON itself, as Codex's often is, escapes them."""
    text, reached = (t.replace("\\", "").replace('"', "") for t in (text, reached))
    lines = [line.strip() for line in text.splitlines() if len(line.strip()) >= MIN_LINE]
    return sum(line in reached for line in lines) / len(lines) if lines else 0.0


def asked(calls: list) -> list:
    """Each `atelier guide` call: the address it named, None for the list,
    and its exit."""
    found = []
    for call in calls:
        if "guide" not in call["argv"]:
            continue
        rest = call["argv"][call["argv"].index("guide") + 1:]
        address = next((a for a in rest if a.replace("s/", "/", 1).startswith(KINDS)), None)
        found.append({"address": address, "exit": call["exit"]})
    return found


def role_names(role: str) -> list:
    """The documents that hold a role's own text."""
    return [f"role/{role}", f"skill/roles/{role}.md", f"text/{role}.md"]


def procedure_names(role: str) -> list:
    """The documents that hold the steps of a role's tracked work."""
    name = PROCEDURES.get(role)
    return [f"procedure/{name}", f"skill/procedures/{name}.md"] if name else []


def state(names: list, docs: dict, reached: dict, calls: list) -> str:
    """Whether one of the documents `names` reached a thread: "read", "read in
    part", "asked, nothing reached", "never", or "not offered" where neither
    the binary, the skill nor the arm has one."""
    best = max((reached.get(n + suffix, 0) for n in names
                for suffix in ("", *(f" ({w})" for w in WORKFLOWS))), default=0)
    if best >= READ:
        return "read"
    if best > 0:
        return "read in part"
    if any(c["address"] and c["address"].replace("s/", "/", 1) in names for c in calls):
        return "asked, nothing reached"
    return "never" if any(docs["texts"].get(n) for n in names) else "not offered"


def account(docs: dict, threads: list, calls: list) -> dict:
    """The record for result.json. Each of `threads` is {"thread", "role",
    "events", "told"}, "told" where the arm's candidate text was put in its
    system prompt, which Claude Code's transcript does not show. "role_guide"
    and "procedure" are state() of the thread's role text and of its steps,
    None for a thread whose role is not known."""
    out = []
    for t in threads:
        text = given(t["events"])
        reached = {name: s for name, doc in docs["texts"].items()
                   if (s := round(share(doc, text), 2)) >= SOME}
        mine = asked([c for c in calls if c.get("by") == t["thread"]])
        role = t["role"]
        told = t["told"] and docs["texts"].get(f"text/{role}.md")
        out.append({"thread": t["thread"], "role": role, "asked": mine, "reached": reached,
                    "role_guide": role and ("read" if told else state(
                        role_names(role), docs, reached, mine)),
                    "procedure": role and state(procedure_names(role), docs, reached, mine)})
    return {"workflow": docs["workflow"], "unavailable": docs["unavailable"],
            "documents": {n: hashlib.sha256(d.encode()).hexdigest()[:12]
                          for n, d in docs["texts"].items()},
            "threads": out}
