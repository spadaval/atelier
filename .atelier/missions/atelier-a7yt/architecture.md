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
  for `isCode`, wherever they sit, and a change to any of them runs every
  check.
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

## Item 1 is the walking skeleton

atelier-uckh carries the whole of `config.toml` through the loader for
every caller, in this repository, and measures it. It changes no behaviour
anyone sees except in an untrusted clone.

### If the cost is too high

The mission's **cost** criterion draws the line at 150 ms added to the
median of `status` and of the hook. Over it, the lead stops before
atelier-sff0 and rules between two repairs, in this order: keep the
evaluated data in the Git directory keyed by the blobs it was built from,
so only a changed `atelier.ts` is run; or, if a cold run alone is still too
slow for the hook, bring the question back to the planner, since the
alternative is a data file for what guards read, which is the split the
owner asked to end.

## Hotspots

- `ts/packages/delivery/src/components.ts` (595 lines): atelier-sff0
  rewrites its discovery and keeps its selection. atelier-lskr,
  atelier-4xxn and atelier-ekqo all read the component type; they are
  ordered after it.
- `ts/packages/cli/src/eval-loader.ts` (595 lines): the materializer moves
  out from under `eval` in atelier-uckh and gains callers in every item.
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
