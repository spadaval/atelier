# Architecture: one atelier.ts

Living document. The lead updates it as items land. Facts were read from
the code at `34d408d2b`; a guess is marked as an assumption with what will
verify it.

## What reads policy today

| Reader | Where | Reads |
| --- | --- | --- |
| `parseConfig` | `ts/packages/core/src/records.ts` | `.atelier/config.toml` into `Config`: slug, base branch, branch prefix, forge remote and provider, CI workflow |
| root merge checks | `ts/packages/delivery/src/checks.ts`, `merge.ts`, `forecast.ts` | `[[merge_check]]` entries and the `components` key, from the base's tip |
| component catalog | `ts/packages/delivery/src/components.ts` (`catalogAt`) | every `atelier-component.toml` in a tree, listed and read on each call. The cache `docs/design.md` describes is not in the Bun build |
| a second component scan | `ts/packages/core/src/patterns.ts` (`componentsAt`) | the same files, read on its own |
| policy | `ts/packages/workflow/src/policy.ts` | `.atelier/workflow.toml` and `.atelier/guidance/` at the base's tip |
| extension | `ts/packages/workflow/src/engine.ts` (`loadExtension`) | one module under `.atelier/`, written to a private directory and imported; a relative import fails |
| project kinds | `ts/packages/cli/src/eval-loader.ts` | `atelier.ts` and its relative imports, materialized from the base's commit, with `@atelier/workflows` and `effect` supplied by the binary |
| presence | `ts/packages/core/src/presence.ts` (`TRACES`) | which files mean "there is a project here" |
| server | `ts/packages/server/src/config.ts` (`isRepository`), `server.ts` (`Desk.github`, which parses the TOML itself), `programs.ts` | each served repository's config; `programs.ts` states it never imports `atelier.ts` |
| what counts as code | `ts/packages/core/src/changes.ts` (`isCode`) | treats almost everything under `.atelier/` as records |
| hooks | `ts/packages/cli/src/hooks.ts` | config and descriptors in the index |

Repository code already runs outside `eval`: `sources` and `validate` in
`engine.ts` load a trusted extension, the second from `land` in `merge.ts`.

Measured at `34d408d2b` by a contributor: the installed `atelier status`
takes a median 1,227 ms in this repository over seven runs. Loading an
example `atelier.ts` through today's loader takes a median 71 ms in a fresh
process and 49 ms inside one that is already running, of which resolving
the base is 34 ms.

Trust is one decision already: `trusted` in `policy.ts` reads the clone's
local Git setting `atelier.trust`, or `ATELIER_TRUST_EXTENSIONS=1` for one
process, and `unanchored` refuses a base that only the checkout names.
Worktrees of one repository share that setting.

## The shape, as a sketch

The names are the first item's to choose. What is fixed is that the file
is one default export of plain data and functions, that everything a guard
reads is data, and that the binary supplies the types and the functions, as
it supplies `@atelier/workflows` to `eval` today.

```ts
import { defineProject, component, design, threatModel } from "atelier"

export default defineProject({
  slug: "shop",
  base: "main",
  forge: { provider: "github", remote: "origin", ciWorkflow: "ci.yml" },
  checks: [{ name: "types", run: "bun run typecheck" }],
  links: ["api"],
  guidance: { workflow: "default", replace: [] },
  components: [
    component({
      name: "web",
      dir: "web",
      lifecycle: "production",
      userFacing: { run: "the cold-start usability check, at both screen sizes" },
      watch: ["bun.lock"],
      checks: [{ name: "tests", run: "bun test" }],
      review: { guidance: "One person uses it: weigh broken flows over hardening." },
      docs: [design("DESIGN.md"), threatModel("THREAT_MODEL.md")],
    }),
  ],
  workflows: {},
})
```

## Contracts

- **One function gives the project at a commit.** Every reader in the table
  calls it. It returns the validated data, and the functions only to the
  callers that run them (`eval`, the handlers). A command loads once for
  each commit it reads.
- **The commit is chosen before anything runs, by Git alone.** `resolveBase`
  today reads config from the local base, from remote copies and sometimes
  from HEAD to name the base and the forge, and `trusted` compares
  `atelier.trust` with the config's slug. None of that may import a
  candidate, so resolving the base's ref is split from loading the project:
  - The forge remote is `origin`, or the one the clone's local Git setting
    `atelier.forge` names. Its default branch
    (`refs/remotes/<remote>/HEAD`) names the base. A clone with no such
    ref uses its local setting `atelier.base`, which `atelier trust`
    records from the branch it is run on, saying so.
  - `atelier.trust` means "this clone trusts its base's `atelier.ts`" and
    nothing more. It no longer holds the slug, which cannot be known
    before the file runs; any value an older `atelier trust` wrote counts.
  - After the module loads, the base and forge it declares are checked
    against what Git named, and a disagreement is a refusal that names
    both. A module that declares no forge agrees with any remote.
  - Readers that must never run repository code use the first step alone:
    `programs` in `server/src/programs.ts`, `findProject` in
    `core/src/presence.ts`, and `atelier trust --revoke`.
  - `guide` in an untrusted clone prints the bundled guidance and says the
    project's own was not read.
- **Whether a directory is a project is read at the base.** `isRepository`
  in `server/src/config.ts` asks whether `HEAD` holds the config. A
  checkout whose `HEAD` names an older branch would vanish from the server
  at the cutover, so it asks the base.
- **A branch's own policy files run only when they differ from the base's,
  and then with the caller's privileges.** `merge`, `forecast`, `check`
  and `review` need the components a branch, a merged tree or the index
  declares, to see an addition, a move or a rename. Where those files are
  the base's byte for byte, the base's project answers and nothing of the
  branch runs. Where they differ, the branch's `atelier.ts` is evaluated in
  a child process, its data taken and none of its functions called, and no
  policy from it applies to its own merge or review. The child process and
  its time limit are there so a broken file ends as a refusal. They confine
  nothing: a reviewer of this plan showed a child that writes and then
  hangs leaves its write behind. Trusting a clone therefore trusts the
  policy files of its branches, which is wider than today, when only the
  base's code runs.
- **Policy files are code.** `atelier.ts` and whatever it imports are code
  for `isCode`, and a change to any of them runs every check. They sit
  anywhere outside `.atelier/` ("What atelier-uckh built" says why).
- **The base's tip decides.** `merge`, `status`' forecast, the briefs and
  the hooks take checks, standards and policy from the base, as
  `docs/product.md` says today. The component rules for a moved, renamed or
  deleted component keep their meaning, with a component's identity its
  name and directory as declared.
- **A project is valid or does not exist.** A file that throws, hangs,
  imports a package or exports the wrong shape is a refusal naming the file
  and commit. It is never an empty project, and never a pass.
- **An untrusted clone runs nothing.** Every command that needs the project
  refuses in one line that names `atelier trust`.
- **The server never runs repository code in its own process.**
  Assumption: it asks for the project's data from a child process with a
  time limit, and checks trust again before it reuses what it read;
  verified by the first item's server tests.
- **No reader of both forms.**

## What atelier-uckh built

Merged at `f3867e828`. Every command, both hooks, `merge` and the server
take slug, base, prefix, forge and root checks from `atelier.ts` at the
base's tip. Later items build on these, and each is one place:

- **The base's ref:** `resolveBase` in `ts/packages/core/src/base.ts`. It
  reads refs and the clone's local Git config and loads nothing.
- **What may be run:** `mayRun` in `ts/packages/core/src/trust.ts`. Trust is
  the clone's, not a commit's: in a trusted clone it allows the base's tip
  and any revision the caller names with `--at` or `affected <base>`. The
  server names none. atelier-sff0 adds the branch case here and nowhere
  else, so that a different answer from the owner changes this module.
- **The project:** `loadProject` and `projectAtBase` in `core/src/project.ts`.
  `readModules` in `core/src/project-files.ts` reads `atelier.ts` and its
  relative imports from the commit as text; the child process that runs
  them starts through `cli/src/entry.ts` or `server/src/entry.ts`.
- **What is code:** `isCode` in `core/src/records.ts`, "outside `.atelier/`".
  The loader, `branchChanges` and `codeChanged` all ask it.

What it settled that this plan had left open or had wrong:

- **Nothing under `.atelier/` is policy code.** The loader refuses an import
  that resolves there. Round 1 showed the alternative fails: with imports
  allowed there, a backlog branch weakened a root check through
  `.atelier/policy.toml` and merged with no review and no checks, because
  the loader and `isCode` each had their own idea of a module. This narrows
  "wherever they sit" in Contracts to "anywhere outside `.atelier/`".
  atelier-sabl therefore keeps handler files outside `.atelier/`, and a
  repository that has an `.atelier/extension.ts` moves it.
- **The built executables must not read a clone's `.env` or `bunfig.toml`.**
  Built without `--no-compile-autoload-dotenv`, `atelier` and
  `atelier-server` ran the `atelier.ts` of an untrusted clone whose `.env`
  set `ATELIER_TRUST_EXTENSIONS=1`. `ts/scripts/build.ts` passes the flag
  and the rehearsal's step "a clone cannot trust itself" fails without it.
  Run from source, Bun still reads the `.env` where it starts.
- **`atelier trust` writes `true`**, and any value an older one wrote
  counts. The released binary's extension check compares the slug, so a
  clone both binaries use is trusted with the old one. That is this
  repository alone, until the cutover.
- **The remote's default branch wins over `atelier.base`**, and only
  `origin` or the remote `atelier.forge` names is asked. Every tracked
  clone on the first host has an `origin` with a default branch.
- **A project with no forge but an `origin`** has its base read at origin's
  copy when that is ahead, so `merge` refuses until the local base catches
  up, where it used to merge and have the push refused. Most of the tracked
  repositories declare no forge.
- **A process remembers what a file gave**, by content, and a failure for
  five minutes. Trust is asked before the memory on every read. Two tests
  in one process that use the same file text share one result.
- **A file may take 10 seconds to load** (`LOAD_SECONDS`). One that waits
  for what never comes is refused at once under Bun 1.5.0 and at the limit
  under 1.4.5, which CI and the releases use.
- **`eval` and the project share the file.** The policy is the default
  export; `workflows` may be in it or a named export until atelier-sabl.
  `eval` imports the file into its own process, so the time limit does not
  cover it.
- **`components`** is a boolean in `defineProject` until atelier-sff0
  replaces it.

Measured, build against build, ten alternating runs in a clone of this
repository: `atelier status` 1,231 ms before and 1,325 ms after, and
`atelier check --hook pre-commit` 411 ms and 500 ms. Both are under the 150
ms line of the **cost** criterion, so nothing is kept between commands. The
reviewer repeated it and found 94 ms and 82 ms.

### If the cost is too high

It was not. The repair this section held for a result over the line,
keeping the evaluated data in the Git directory keyed by the blobs it was
built from, was not built and is not wanted unless a later item crosses
the same line.

What it left for atelier-mob2:

- Each clone runs `atelier trust` once in the sitting that installs the new
  build, since only the notes vault is trusted today and an untrusted clone
  refuses every command, the session-start `status` included.
- The conversion commits are made while the released binary is still
  installed, as `decisions.md`, 4, orders.
- `docs/design.md` still describes `config.toml` throughout and joins that
  item's documents.
- This host's memory is small and its `/tmp` is in memory. An agent runs one
  test process at a time, leaves the full suites and every `controls.ts` to
  CI, and removes the builds and fixtures it is done with.

## What atelier-sff0 built

Merged at `dc469d7c6`. Components are values in `atelier.ts`, and no source
reads `atelier-component.toml` or a `components` switch.

- **What a change declares:** `declaredIn` in
  `ts/packages/core/src/declared.ts`, for a branch, a merged tree, the index
  or the checkout. Where `atelier.ts` and every file it imports are the
  base's, path and text, the base's answer is returned and nothing runs.
  Otherwise it asks `mayRunChange` in `core/src/trust.ts` and evaluates the
  files in the child process. Those two functions alone know the answer
  comes from running a file. Its one caller is `catalogIn` in
  `ts/packages/delivery/src/components.ts`, which `select`, `checkProject`
  and `reviewStandards` call. atelier-sabl reads what a branch declares
  through `declaredIn` and no other way.
- **If the owner declines running a branch's file** (`decisions.md`, 2): with
  declarations parsed as literals, `declaredIn` and `mayRunChange` change
  and no caller does. If a differing file is not read at all, `select`,
  `reviewStandards` and `checkProject` change too, since they must see an
  added, moved or renamed component. `ts/scripts/rehearse.ts` also loads
  its source checkout's `HEAD` directly; it is a harness, not a command.
- **Which files each command runs**, as two reviewers traced it. Every
  command runs the base's tip. Beyond that, and only where the policy files
  differ from the base's: `status` runs the local branch of each item its
  caller holds (since atelier-ekqo, from its first commit; before, only
  one whose next action was `merge`), never a branch only a remote
  has; `affected`, `check`, `check --staged` and the hook run the one
  checkout, index or merged tree they are asked about; `review` and `brief`
  run the commit under review and, where the branch edits the policy, the
  commit it forked from; `merge` runs the merged tree. `patterns` and
  `atelier-server` run the base's tip alone.
- **Nothing a branch declares judges it.** Root checks and an existing
  component's checks and guidance are the base's; a branch's file is
  validated so a broken one cannot land, and widens a change to every
  check. A moved, renamed or added component is the branch's, as
  `docs/product.md` says.
- **A change whose `atelier.ts` does not load is refused** by the hook and by
  `merge`, and no `ATELIER_SKIP` reason passes it. The hook lets through the
  commit that first adds `atelier.ts`, without running it in an untrusted
  clone, and a commit on a branch that forked before the base had the file,
  which must take the base in before it can merge.
- **`merge` refuses a branch whose `atelier.ts` names another base branch or
  forge remote than Git does**, under the rule `renames base`, which a
  reason passes. The lead ruled it in: two reviewers disagreed, one
  reproduced that such a merge leaves every command in every clone refusing
  with none left to mend it, and the change already refused other things
  that stop every later merge.
- **Tests that write an `atelier.ts`** go through `ownText` in
  `ts/packages/core/test/fixture.ts`, which gives each repository its own
  text. A process remembers what a file gave by its text, and tests sharing
  one failed CI three times before this.

Measured as before: `atelier status` 602 ms on the base's build and 582 ms
on this one, the hook 467 ms and 460 ms. A `status` that forecasts an
approved item takes about 85 ms more when that branch's policy files differ.

What it leaves for atelier-mob2, beyond the list above: every branch in
flight at the cutover forked before its base had `atelier.ts`, so each takes
the base in before `check` passes on it or it can merge. The comparison
test in `cli/test/dogfood.test.ts`, the two descriptor files, and
`**/atelier-component.toml` and `.atelier/config.toml` in this repository's
`watch` go then.

## What atelier-sabl built

Merged at `0d839dc10`. The guidance settings (`guidance: { workflow,
replace }`) and the `review`, `plan` and `validate` handlers are fields of
`atelier.ts`. `.atelier/workflow.toml`, the one-module extension loader and
`@atelier/workflow/api` are gone, and `atelier eval` reads a repository's
record kinds from the same default export. With this, `atelier.ts` holds
all of a repository's policy and no source reads a TOML policy file.

- **Where a handler runs:** `runHandler` in `ts/packages/core/src/project.ts`
  runs one handler in a child process, the evaluator that loads the project.
  `mayRunHandlers` in `core/src/trust.ts` first refuses any commit that is
  not the base's tip. Its two callers are `brief` and `validate` in
  `ts/packages/workflow/src/engine.ts`; `merge` validates with the project
  it read after it fetched, under its lock. `atelier-server` calls no
  handler. `eval` alone imports the base's file into its own process.
- **This corrects Contracts, "One function gives the project at a commit":**
  functions cannot leave the child process, so the loader gives callers data
  and the handlers' names, and the child calls the handler. A task goes in
  as JSON and the answer comes back as JSON.
- **Nothing of a branch's handlers or guidance settings applies to it.**
  `catalogIn` drops them from what `declaredIn` returns, and `guide`,
  `brief`, `review`, `validate` and `merge` ignore `--at`. Two reviewers
  tried each route.
- **An answer counts only from a process that exited cleanly, in the shape
  asked for,** for a project load and for a handler alike. Before the fix a
  validator that returned and then crashed, or was killed after writing its
  answer, passed validation and an item merged; a second reader found it
  after the recorded review had approved. A handler the project declares
  that gives no result is a failure, never "no validator".
- **One wrong shape stops every command.** An unknown workflow name or a
  handler that is not a function makes `atelier.ts` refuse to load, where
  only the guidance commands refused before. The hook and `merge` refuse a
  branch that brings one. A wrong address in `guidance.replace` still stops
  only the guides, so its fix can merge.
- **`merge` past a missing review** is refused only where the base names a
  `validate` handler. Before, any extension refused it.

Measured as before: `atelier status` 1,210 ms on the base's build and 1,215
ms on this one, the hook 466 ms and 469 ms. A brief with a `review` handler
takes about 90 ms more. Against the installed release 0.13.0, the build of
`0d839dc10` adds about 70 ms to `status` and 75 ms to the hook in a clone of
this repository, five alternating runs each.

What it leaves for atelier-mob2: a repository whose `atelier.ts` has only
`export const workflows` changes to `export default defineProject({ slug,
base, workflows })` in its conversion commit, or `eval` refuses it; one
tracked repository has that. The bundled `procedure/implementation` still
names `atelier-component.toml`.

## What atelier-lskr built

Merged at `f56f3521b`. `atelier docs` reports on each document a component
declares, in `docs` or `review.docs`, and nothing calls it but its own
dispatch in `ts/packages/cli/src/main.ts`.

- **How a document is read:** `readDocumentText` in
  `ts/packages/core/src/document.ts` parses it as CommonMark with
  `mdast-util-from-markdown` and gives each code span and each link
  destination with its line and whether it stands under a heading that marks
  history. The parser is imported inside that function, so no other command
  loads it (about 11 ms). atelier-4xxn reads documents through it and writes
  no second reader. `#heading` targets are still judged by the rules of
  `project-links.ts`, which are not the parser's.
- **What is behind:** `docsReport` in `ts/packages/cli/src/docs.ts` walks
  HEAD's first-parent line, so each landed change counts once and names its
  merge. A change counts for a component when it touches its directory;
  one that touches only what it watches is counted apart; an edit to any
  document the component declares counts for neither. The baseline is the
  document's last change, or its `verified_at` where that is later, a plain
  `YYYY-MM-DD` string in its front matter.
- **It reads the checkout,** as `check` does, through `catalogIn`, so a
  branch can look at a declaration before it merges. An `atelier.ts` that is
  not valid, a declared document that is missing included, exits 1; anything
  it merely finds exits 0.
- **Stated limits,** in `docs/product.md`: changes before a component's
  directory moved are not counted; a footnote's indented later paragraphs
  and raw HTML blocks are not read; a link is listed at the line its text
  starts or ends on.

What it leaves open, for the owner's taste and for atelier-21lk: a commit
that stamps `verified_at` edits the document, which already resets the
count, so the stamp does little as designed; and a document nearly every
item edits, such as `ts/README.md`, almost always shows zero.

## What atelier-4xxn built

Merged at `21990e978`. `atelier check`, the pre-commit hook and `merge`
refuse a declared document that is missing, lacks a required heading, or
holds a link that leads nowhere, under one rule that `ATELIER_SKIP` passes
in the hook and `merge`. `docs/product.md`, "Checked documents", is the
contract.

- **Where it is decided:** `documentProblems` in
  `ts/packages/delivery/src/documents.ts`, called by `checkProject` in
  `ts/packages/cli/src/components.ts` (`check`, `--staged`, `--at`, the
  hook) and by `merge`. Nothing else calls it, which is why a broken
  document stops no other command. `REQUIRED_HEADINGS` there holds each
  kind's list, and `design("X.md", { headings: [...] })` gives a
  declaration its own.
- **One reader:** headings, links and front matter all come from
  `readDocumentText` in `ts/packages/core/src/document.ts`. Front matter is
  a leading `---` block that parses as a YAML mapping. `headingsOf` in
  `project-links.ts`, which `atelier open` uses, is not used by the check.
- **The tree being judged** gives the files a link may lead to: the index,
  a revision, the merged tree, or the checkout's tracked files. A link into
  a submodule or past a symbolic link passes, since the tree cannot settle
  it.
- **The hook's scope:** the declared documents a commit changes, or all
  when `atelier.ts` or a file it imports changes. With a reason set it
  reads none.
- **`links`** is a new optional list of names in `defineProject`, the keys
  an `atelier://` link in a declared document may name. The installed
  build must know a field before any repository's `atelier.ts` uses it: a
  build older than this merge refuses `links` ("Expected no excess
  property"), and a refused field stops every command in the clone. The
  lead tried both on the build of `203c079f7`: it loads
  `design("X.md", { headings: [...] })` and ignores the list.
- **Cost:** a repository that declares no document loads no parser. Here,
  `atelier check` takes about 170 ms more (1,667 ms to 1,838 ms from
  source), spent parsing the files that links reach by `#heading`; the
  hook on a commit that touches no declared document takes what it took.
- **Not deleted:** the readiness procedure's `links()` loop stays, since it
  reads `AGENTS.md`, backticked paths and the files those link to, which
  this check does not.

## What atelier-ekqo built

Merged at `9560385db`. A change that touches a `userFacing` component says
so in its holder's `status` and in the review brief, under that component's
standards, with the component's `run` text; and `atelier docs` lists the
merged items that changed such a component and whose Report lacks the word
`usability`. `docs/product.md`, "Components people use", is the contract.
Nothing under `ts/packages/core` or `ts/packages/delivery` changed, so
`gate` and `merge` decide as before.

- **One selection:** `touchedBy` in `ts/packages/cli/src/components.ts`,
  taken out of `reviewStandards`, says which components a change touches
  for the brief and for `status` alike. For a name the base has, the base's
  declaration gives the flag and the text, so a branch cannot silence or
  reword its own line; a component only the branch has is the branch's.
- **`status` runs a held item's branch file from its first commit** where
  its policy files differ from the base's, to see a component the branch
  adds. A file that throws gives a notice, and one that hangs is killed at
  the load limit and costs its holder ten seconds and no other thread
  anything; `status` exits 0 either way.
- **The queue** is `usabilityQueue` in `ts/packages/cli/src/docs.ts`. It
  goes by what the checkout declares today and by the paths of the merge
  that landed an item, so marking a long-lived component lists its whole
  past: 113 items here when `atelier-ts` was marked as a trial. The text
  prints the count and the newest three, and `--json` all of them.
- **Stated limits:** `run` is shown on one line; `status` gives no notice
  for a held branch only the remote has when the base declares no
  `userFacing` component; only the word `usability` is looked for.

## What atelier-21lk built

Merged at `a580ed004`. This repository declares three components and six
documents, and `atelier check` passes on the base with them.

- **`atelier-server` is a component inside `atelier-ts`** (`ts/packages/server`,
  watching `ts/service/**`, `docs/architecture/server.md` and three files of
  the rest its threat model rests on: `trust.ts`, `base.ts` and
  `ts/scripts/build.ts`). A change there is both components', and only it
  names `docs/architecture/server-threat-model.md`, which is new and was
  checked claim by claim against the code by two readers.
- **The brief names every document a component declares,** those in `docs`
  with their kind (`reviewStandards` and `standardLines` in
  `ts/packages/cli/src/components.ts`). Before this it named `review.docs`
  alone, so a declared threat model reached no reviewer. A branch's edit to
  any declared document is now listed as an edit of review policy.
- **Designs:** `docs/design.md` for `atelier-ts`, `docs/architecture/server.md`
  for the server, which gained a `Decisions` section, and the evals' README
  with its own headings, `Arms` and `Grading`.
- **What the installed build does with it:** the build of `203c079f7` loads
  this `atelier.ts`, checks no document and names no kinded document in a
  brief. A build of this merge or later does both.

## Hotspots

- `ts/packages/delivery/src/components.ts` (595 lines): atelier-sff0
  rewrites its discovery and keeps its selection. atelier-lskr,
  atelier-4xxn and atelier-ekqo all read the component type; they are
  ordered after it.
- `ts/packages/core/src/project-files.ts` and `project.ts`: the materializer
  and loader that were `eval`'s, with callers in every item.
- `docs/product.md`, "Configuration" and "Components": three items edit
  them. `atelier patterns` shows it is one of the four most-changed paths.
- `ts/packages/cli/test/dogfood.test.ts`: compares descriptors with
  `scripts/ci-jobs.sh`; atelier-sff0 changes its input.
- Callers outside `ts/packages/` that write or read `.atelier/config.toml`
  and run the built binary in CI, found by a reviewer of this plan:
  `pi-extension/test.mjs`; `ts/scripts/rehearse.ts`, which also writes a
  `workflow.toml`, expects `brief` to work untrusted, and whose history
  step checks `origin/master` with the new build, a base that has no
  `atelier.ts` until atelier-uckh itself merges;
  `ts/scripts/mirror.ts` and `history.ts`; the fixtures of
  `evals/agent-factory/` (`harness/replay.py`, `loaded.py`, `run.py`,
  `scenarios/loop/`, `component-standards/`, `non-atelier-repo/`);
  `ts/packages/server/test/frontend-requests.test.ts`, whose fixture is a
  TOML string with a forge remote that is not `origin`; and
  `scripts/ci-jobs.sh`, which does not run the `ts` job for a root
  `atelier.ts`.

## Rabbit holes

- **Types in an editor.** A repository has no `node_modules` for `atelier`.
  `eval` has the same gap today. A small declaration file the binary can
  print is enough; a published package is not needed for one user.
- **Trust for fresh clones.** Evals and sandboxes make clones constantly and
  already set the environment variable. Do not add a host-wide list of
  trusted owners unless the first item shows a real session blocked by it.
- **Re-deriving the component rulings.** Rulings A to C of 2026-12-08 took
  three review rounds to reach. Port the tests before touching the code.
- **Heading rules for documents.** Keep to what `resolveProjectLink`
  already defines for headings, so `atelier://` fragments and the document
  check agree.
- **The converter.** It runs once per repository. It needs no flags, no
  dry-run mode and no idempotence beyond failing when `atelier.ts` exists.
