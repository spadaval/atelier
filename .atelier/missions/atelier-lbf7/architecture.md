# Replacing Atelier while it tracks the rewrite

## Keep the work legible across both versions

Use Git-backed Markdown so an existing checkout can switch tools without importing a database or losing its history. A started item that reaches the base through its own merge reads as done. The unmerged item branch can supersede an open base copy. An item on another branch can be a proposal, and an inactive mission can prevent an otherwise open item from starting. Test those cases in disposable repositories, including changes in the remote while the local checkout is stale.

One source of facts feeds the CLI, Desk and workflow code. Keep judgment separate from the mechanics that identify the actor, locate the relevant revision, record a verdict and hold a merge. A reviewer can finish while a finding waits on the lead. Conditions and objections must remain visible until resolved.

## Where implementation starts

The first item, atelier-9i5w, delivered the shared reader and a usable status command through a locked Bun build.

The shared model is `ts/packages/core` (`@atelier/core`, entry `src/index.ts`). Clients read `openRepository(dir)`, `new Work(view)` and `work.orient(caller)`, `work.entry(id, caller)` and `work.missionView(id, caller)`, or `atelier-next <command> --json`, which prints the same values. They never interpret records themselves. A live client that needs approval checks reads through `openSession().work`, since a plain `new Work(view)` lacks the branch-head conditions. `Orientation` is versioned (`atelier.orientation`, version 2 since atelier-8ich). Git is read through the `Git` class (asynchronous child processes, commits only). Each `Condition` names who resolves it and whether it is a decision. The CLI is `ts/packages/cli`, and the executable it builds is `ts/dist/atelier-next` until cutover. Run `bun install --frozen-lockfile`, `bun run typecheck`, `bun test` and `bun run build` from `ts/`. CI's `ts` job runs them with the Rust `atelier` built from the same commit as `ATELIER_BASELINE`. Bun 1.4.5, Effect 4.2.1 and TypeScript 7.0.2 are pinned. `ts/README.md` holds the detail.

The reader only reads. It does not yet check that an approved Goal, checklist and Scope still match the branch head, that a conditional fix's commit follows the verdict, or that a review file is valid; atelier-8ich owns those with the write operations. The `ts` CI job shares the Rust job's path trigger and `ts/` has no component descriptor; atelier-2463 or atelier-k2if settles that with the check switch. Coordinate changes to the executable entry point, shared types and CI. The CLI remains usable without Desk. Preserve the routes and response shapes the TypeScript clients actually use or change and verify both ends together.

The existing scenario fixtures, history and disposable Git repositories are sources of evidence. Include known failures as controls. A test of a valid review alone says little about independent review. The delivery test must show a rejected attempt leaves the base unchanged and that a subsequent valid attempt lands the reviewed work.

## Lifecycle operations

`@atelier/core` owns every record write (atelier-8ich). An operation takes a session (repository, view, caller, checkout) and returns a `Done` or fails with `Refused`, whose conditions name who resolves each, or `WriteRefused`. It builds one commit in a private index from the branch tip it read and moves the branch with `git update-ref <new> <old>`, so concurrent writers cannot both win. A checkout with the branch out gets the changed files unless they hold someone's uncommitted edit. Every record is read back by the strict reader before the commit. Operations commit and never push. Delivery (atelier-2463) pushes `Done.written.commit` and merges after `mergeGate`. The CLI and every other client are thin callers.

A plan is authorized when two independent round-1 verdicts exist, each fix-now finding is answered, and the human's go-ahead covers the plan as it stands. The go-ahead is a line under `## Authorization` in `mission.md` naming who gave it, the plan commit, the relaying thread if any, and the time. An edit to Why, Outcome, Success criteria, Scope or Authority after that commit needs a new one. A mission merged before this rule reads as authorized under the earlier rule. `lead` checks only that the mission is agreed. The go-ahead is enforced where a mission becomes agreed: atelier-2463 refuses to merge a mission branch until `authorizePlan` passes.

Three items port the operations atelier-8ich left: atelier-gz5j (`set`, `drop`, `close` of an open item), atelier-xzg8 (plan amendments and deferred findings) and atelier-6tem (the lead's recorded override and the round cap).

## One base

The base is resolved once, in `@atelier/core` (atelier-lg09). Its name and the repository's slug come from the base tip's own configuration, never from the branch being read. Refs are read directly, and the newer of the local and fetched base is used. The remotes that count are named, never discovered from ref names: the remotes `git remote` lists, and the forge remote the local base's configuration names (`origin` by default), whose tracking refs are read even when the remote is not saved. A ref under any other namespace in `refs/remotes/` is not a remote and cannot become the base. A missing ref is distinct from an unreadable one, and an unreadable base tip or configuration is a refusal, never a fallback to the checkout. The session, the workflow package's policy, guidance and validators, and delivery all take the base from this one function. Trusted policy and extension code are read at that tip.

## Choices, not laws

An architectural checkpoint on 2026-12-12 compared the model with a second consumer of the same ideas, where one merge delivered nine tasks whose records never moved and a persistent asset needs fresh evidence long after a merge. These are the assumptions Atelier makes. Later planning may change them, knowingly.

- A started engineering item owns one branch and one reviewed delivery. A branch may carry many other record changes. A started record on the base reads as done only because delivery lets a started item reach the base through its own merge alone; 110 of this repository's done items are stored as `approved` and rely on it. atelier-2463 enforces that for every kind of branch.
- The engineering lifecycle (start, submit, review, verdict, merge) is shared by the bundled workflows. Roles, procedures, guidance and added validators vary. Questions, explicit closes, drops, amendments and follow-ups already have paths outside it. A workflow cannot define another lifecycle.
- A next action is a recommendation to a caller. Its mechanical preconditions, the decisions still owed and the authority it needs are separate facts, and the model supplies all three (atelier-vl73).
- A done item establishes the recorded result of that work. A plan's human authorization, independent verification of an outcome and continuing fitness are separate claims. `done` is not "merged" and not "accepted". Later checks are ordinary follow-up items, and unsettled deferred findings stay visible on done items.
- Historical status, review scope and delivery evidence come from different sources. Where history cannot establish a merge or its changed paths, the model says unknown.

Policy lives in `@atelier/core` and reaches clients as values: plan standing (one typed result from `authorizePlan`, atelier-xzg8), next actions and how work ended (atelier-vl73), the records a branch changes (atelier-2463). Clients keep wording, icons and ordering. The T3 extension imports only types from Desk, so shared decisions travel through the API.

## Cross the build boundary in order

The installed tracker runs the base configuration's merge checks on the merged tree. At mission start these run Cargo formatting and metadata. Removing the workspace in the same merge that changes those checks would break that merge. First land working Bun checks on a tree where the Cargo checks still pass. Have the delivery item own that change or split out a prerequisite. Verify those checks in a clean merged tree without relying on a developer's node_modules. Keep CI testing Rust until its removal. Then switch packaging, tests, documentation and active clients together and retire the old implementation.

The project runs the global Agent Factory skill through a link to this repository. Preserve an entry point for the installed tracker through the transition. Preserve the path to a working rollback with an existing checkout, its hooks and the last compatible installed binary. A release and changing deployed tools are separate operations.

## Guidance that fits the work

A role defines the responsibility an agent carries. A procedure describes how to approach a particular problem. A standard describes what good work looks like. A lead, gardener and product manager can all use the same planning procedure. Reserve global instructions for personal preferences, host and harness constraints. Keep project facts beside the work. Commands that already know a task should supply a useful brief and point to deeper guidance. An agent can explicitly request a role or procedure when there is no record yet.

The human owns product direction and the risks they reserve. A product manager investigates real use and makes an independent case for what the team should do, including retiring features. The gardener investigates the team's ability to do that work. Both can own changes through completion under standing authority. Neither needs a new lifecycle. Deferred checks on real outcomes belong in ordinary follow-up items. An agent at a checkpoint can assess the running system against intent before reading implementation history. The lead acts on the assessment and remains responsible.

A plan should explain intent, the current system, the proposed system as it works in the present tense, then transition costs, execution risks, deliberate omissions and verification. Compare coherent alternatives before combining features. Bring the human the consequential forks early. Agent review checks the framing independently. Agent approval cannot confer human authority and human approval cannot substantiate a technical claim.
