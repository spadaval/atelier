# Leave evidence for the next return

Copy a plain project overview and a decision into your existing layout.
The overview points to the current decision; the decision leaves evidence,
a rejected option and its reason, and the next useful check. These are
ordinary Markdown files, not typed Atelier records. No folder is required
or registered. Existing projects can ignore this example.

The bundled [overview](overview.md) and [decision](decision.md) use **fictional**
Lantern relay observations. Replace the claims, links and names before using
them for real work. One possible layout, relative to any folder you choose:

```text
README.md                  # purpose, current decision, next useful action
decisions/Power.md          # decision, evidence, rejected option/reason, next check
evidence/Cell-test.md       # original observations, preserved separately
```

## Print, then save where you choose

From `ts/`, install the locked development dependencies once with
`bun install --frozen-lockfile`. Print either starter without writing anything:

```sh
bun examples/decision-notes/notes.ts print overview
bun examples/decision-notes/notes.ts print decision
```

For a safe experiment in a new folder, capture the script's location while
still in `ts/` and let the shell refuse overwriting existing files:

```sh
note_example="$PWD/examples/decision-notes/notes.ts"
note_trial=$(mktemp -d)
mkdir -p "$note_trial/decisions" "$note_trial/evidence"
(
  set -C
  bun "$note_example" print overview > "$note_trial/README.md"
  bun "$note_example" print decision > "$note_trial/decisions/Power.md"
)
bun "$note_example" check "$note_trial/decisions/Power.md"
```

The caller's redirection writes the files. The script has no write command.
Put your own observation in `evidence/Cell-test.md`; adjust the links when you
choose different filenames. Relative citations work in an ordinary editor.
The cross-project citation uses an `atelier://` address but grants no access.
Opening it later needs the reader's explicit Library binding, as described in
[Portable project links](../../README.md#portable-project-links).

## Opt in to a check on one file

```sh
bun examples/decision-notes/notes.ts check path/to/Power.md
```

The check reads only the selected file from disk. It uses Library's
`markdownCitations` and `parseProjectAddress`, and CommonMark for sections:

- Require one Markdown heading outside lists/quotes named `Evidence` and at least one
  nonempty Markdown citation in that section. Inline, full reference,
  collapsed reference and shortcut reference links count at their use lines.
  A section includes subsections until the next heading at the same or a
  shallower depth. Heading names match without regard to case.
- Require one `Next check` heading with nonempty prose in its section.
- Flag malformed `atelier:` destinations anywhere in real citations, with
  the file and one-based use line. The shared address parser supplies the
  same key, encoding, path, mission and fragment rules as Library.

Leading YAML front matter, code fences, indented code and inline code cannot
supply evidence or a next action. Images, HTML and unused reference
definitions do not count as citations. Duplicate required headings fail.
The check reports a missing heading at line 1, or empty content at its heading.
It exits 0 on success, 1 on a failed check or read, and 2 for invalid usage.

This is a syntax/content reminder. It does not judge evidence quality,
whether prose describes a useful action, or whether the decision and rejected
option are sound. It never follows a citation, checks target existence or
headings, reads bindings, infers a grant, executes project code, or interprets
the note as a work record. A well-formed link to a missing or ungranted target
can pass. There are no hooks, network calls or changes to required checks.

## Use project language or a local template

Headings can follow an existing project convention. Use plain-text names:

```sh
bun examples/decision-notes/notes.ts print decision --evidence-heading Sources --next-heading Revisit
bun examples/decision-notes/notes.ts check path/to/Field.md --evidence-heading Sources --next-heading Revisit
```

To print your project's own Markdown template literally, supply the local
file explicitly. It is read as text, never executed or discovered:

```sh
bun examples/decision-notes/notes.ts print decision --template path/to/project-template.md
```

`--template` replaces the whole starter; it cannot be combined with print's
heading overrides. Pass the template's heading names when checking the saved
note. The defaults deliberately fail on a note with only `Sources`/`Revisit`.

## Exercise a fictional return

From `ts/`:

```sh
bun examples/decision-notes/run.ts
bun test examples/decision-notes/notes.test.ts
```

The exercise creates and removes its own temporary Git project. It starts a
new folder, prints and saves both starters, cites a relative observation and
a fictional project, then simulates returning to a bad reference citation.
It prints these passing and failing checks (paths are within the fixture):

```text
bun notes.ts check new-notes/decisions/Power.md => exit 0
bun notes.ts check new-notes/decisions/Power.md => exit 1
new-notes/decisions/Power.md:12: Malformed Atelier address: atelier://Kite/docs/Radio.md#window
bun notes.ts check new-notes/decisions/Power.md => exit 0
bun notes.ts check new-notes/decisions/Field.md => exit 1
bun notes.ts check new-notes/decisions/Field.md --evidence-heading Sources --next-heading Revisit => exit 0
```

The final pair repeats the return with a project template and heading overrides.
The exercise compares unrelated file bytes, a staged index with additional
unstaged edits, HEAD, refs and branch around every command. It also checks
that checking never edits the note and no `.atelier/` directory appears.
Targets remain unopened throughout; this exercise does not test Library
resolution, remote clients or whether a person recalls the decision later.
