# Decisions: one atelier.ts, components and checked documents

Status: Explore. Each fork lists the options the planner found in the code
and the one it leans to. Contributors add options, costs and risks under
"Contributions" in each fork. The planner then collapses each to one decision.

## What the code holds today

A repository's policy is in four places, and three readers:

| File | Holds | Read by |
| --- | --- | --- |
| `.atelier/config.toml` | slug, base branch, branch prefix, root merge checks, forge, `components` opt-in | every command, from the base's tip (`parseConfig` in `ts/packages/core/src/records.ts`), and `atelier-server` |
| `atelier-component.toml`, one per directory | name, lifecycle, `watch`, `setup`, merge checks, `review.guidance`, `review.docs` | `ts/packages/delivery/src/components.ts`, by scanning the tree at a commit |
| `.atelier/workflow.toml`, `.atelier/guidance/`, one extension module under `.atelier/` | which bundled guidance, what a project replaces, `review`/`plan`/`validate` handlers | `ts/packages/workflow/src/policy.ts` and `engine.ts`, the extension only in a trusted clone |
| `atelier.ts` at the root, with `.atelier/work/` | typed record kinds and their states (`@atelier/workflows`) | `atelier eval` alone, from the base's tip in a trusted clone (`ts/packages/cli/src/eval-loader.ts`) |

No tracked repository on the planner's host has a `.atelier/workflow.toml`,
and one, a notes vault, has an `atelier.ts`. Two repositories have component
descriptors, both in this one, and none sets `components = true`
(`atelier-oz72`).

Delivery records (`.atelier/items/`, `.atelier/missions/`, reviews) are
Markdown with front matter already. Nothing in this mission rewrites one.

## Fork 1: how every command reads `atelier.ts`

Today only `eval` runs a repository's TypeScript. If `atelier.ts` is the one
policy file, `status`, the pre-commit hook, `merge` and `atelier-server` all
need it, and `merge` must still read it from the base's tip so that a branch
cannot loosen its own checks.

- **A. Run it from the base's tip, in a trusted clone, for every command.**
  The loader `eval` has today already materializes `atelier.ts` and its
  relative imports from a commit into a private directory and imports them.
  Costs: a clone that has not run `atelier trust` can do nothing, where
  today it can do everything but `eval`; each command pays the import;
  `atelier-server`, whose `programs.ts` says "Never import atelier.ts", must
  run repository code or go without.
- **B. Run it once per tree and keep the plain data.** `atelier.ts` must
  evaluate to data plus functions; the data (slug, base, forge, checks,
  components, documents) is cached in the Git directory, keyed by the blobs
  it was built from, as descriptors are today. Commands that only read use
  the data. Functions (state predicates, handlers) run only in the commands
  that need them. A reader that must not run code reads the cache, or says
  the repository has not been evaluated here.
- **C. Keep a data file for what guards read, TypeScript for the rest.** This
  is today's split under one fewer name, and it is what the direction asks
  to end.

Planner leans to A for the commands, with B's cache as an optimisation
behind the same function, and the server asking the command line for the
data in a child process with a time limit. The first item measures it before
anything else is built on it.

### Contributions

## Fork 2: moving a host's repositories with no reader of both forms

One installed binary serves every repository on a host, so the day it stops
reading `config.toml`, every repository it serves needs an `atelier.ts`. The
owner's rule is one pass and no reader of both forms.

- **A. Both files sit in the tree until the binary changes.** The released
  binary ignores a root `atelier.ts` outside `eval`. Each repository adds its
  `atelier.ts` as an ordinary reviewed change, the new binary is installed,
  and each repository then deletes its dead TOML. The tool never reads both.
  Cost: two small merges per repository, and a few days in which a
  repository's two files can disagree; a test in this repository compares
  them while both exist.
- **B. One conversion commit per repository, pushed with the binary.** As
  the November cutover did. One step, but neither binary can gate that
  commit, so it goes around review and the protected base.
- **C. The new binary reads TOML when it finds no `atelier.ts`.** Refused by
  the owner's rule.

Planner leans to A.

### Contributions

## Fork 3: where a component is declared

- **A. In `atelier.ts`, as values, which may be imported from a file beside
  the code** (`import web from "./web/component.ts"`). One entry point, no
  tree scan, and locality is still available by an ordinary import. The
  rules of 2026-12-08 carry over unchanged in meaning: the base's `atelier.ts`
  decides for a component the merged tree's still holds by name and
  directory.
- **B. Keep discovery by a file in each directory**, now `component.ts`.
  Keeps `git mv` moving a component with no other edit. Costs a scan and a
  second kind of file, and each is run code.

Declaring a component is the opt-in, so `components = true` and
`atelier-oz72` go.

Planner leans to A.

### Contributions

## Fork 4: what a document contract is, and what it stops

A component today lists `review.docs`, files a reviewer is pointed at. The
direction asks for typed contracts such as `DESIGN.md` and `THREAT_MODEL.md`,
deterministic linting, and drift and age checks.

Evidence from this repository on 2026-12-31, at `34d408d2b`:

- 75 paths written in backticks in tracked Markdown do not exist, 11 of them
  in `docs/design.md`, most naming the Rust `crates/` removed on 2026-12-12.
  Four relative links are broken.
- The paths most items change are documents: `ts/README.md` (58 of 231 done
  items), `docs/design.md` (56), `docs/product.md` (39). `atelier patterns`
  prints this.
- By a plain search of finding titles, 23 of 822 findings are about a
  document that is stale or names something gone, and about 20 are about an
  attacker, a symbolic link or a race. Neither is a large share here. The
  case for a threat model that reviewers use comes from a private repository
  in the same program, whose hand-written `THREAT_MODEL.md` its reviewers
  cited, and not from this repository's history.

Options for what the tool requires:

- **A. A repository requires what it declares.** A component names its
  documents by kind (`design`, `threatModel`, or plain). `atelier check`
  fails when a declared document is missing, lacks a heading its kind
  requires, or holds a link or a repository path that does not resolve. The
  tool requires no document of any component by default.
- **B. Lifecycle decides.** A `production` component must have a design
  document; a component with a network listener must have a threat model.
  This is the gate the 2026-12-08 decision declined, and the tool cannot
  tell what listens.

Options for drift and age:

- **A. A report, never a gate.** `atelier docs` lists, for each declared
  document, the commits that touched its component's paths since the
  document last changed, or since a `verified_at` date in its front matter
  if that is later. The gardener reads it. Nothing blocks.
- **B. A merge check.** Refuse a change to a component whose design document
  is more than N commits behind. It would stop the changes that least need a
  document edit.

Planner leans to A and A. Open: which headings each kind requires. The
planner's starting point for `threatModel` is the shape of the one that
worked: what is protected and from whom, what stands in the way, decisions,
and what is not defended.

### Contributions

## Fork 5: what `userFacing` does

The cold-start usability check is a skill that starts agents. A flag in a
file cannot run it and cannot tell a real run from a claimed one. "Evidence
gates" are in the design record's Tried and removed: they checked that a
receipt existed, not that it was true.

- **A. A line, and a count.** A change that touches a `userFacing` component
  gets a line in the implementer's `status` and the reviewer's brief naming
  the component and what the repository says to run. `atelier docs` or
  `patterns` counts merged items that touched one and whose Report has no
  section saying what cold testers found. No gate.
- **B. Hold the merge until the Report has that section.** An evidence gate.
- **C. The flag is only a label**, shown in snapshots.

Planner leans to A.

### Contributions

## Fork 6: which links are checked where

- Same-repository links and paths: in `atelier check`, since they need no
  network and are right or wrong at a commit.
- `atelier://` links to another repository: `atelier check` validates the
  grammar and that the key is one the repository declares. Whether the
  target exists is checked by `atelier docs --links`, from a local checkout
  the reader has granted (`atelier open`'s bindings) and otherwise from the
  forge. A check that needs the network or another clone does not belong in
  a hook.

Planner leans to this split. Open: whether a repository's declared keys name
a forge repository (`owner/name`), so a reader with no local binding can
still resolve one.

### Contributions

## Out of this mission

- The record kinds of `@atelier/workflows` and `atelier eval`. A notes vault
  uses them today. Whether delivery and those kinds become one model is
  spiked first, in an item of its own.
- Snapshots: mission `atelier-94jg`.
