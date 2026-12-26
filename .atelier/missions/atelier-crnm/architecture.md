# Where guidance reaches an agent

Verified against `23dbd37a9`. These are the integration points for the
plan. The CLI in use is the Bun build. Its [command compatibility
table](../../../ts/README.md) explains why some commands in the installed
skill now refuse.

## Portable read

`ts/packages/cli/src/main.ts` opens a session before dispatching the
guidance commands. `ts/packages/core/src/repository.ts` resolves a base
and reads its configuration. `ts/packages/cli/src/workflow.ts` prints
the guide, including its origin. Give the guide read a way to recognize
a genuinely absent project. Limit that behavior to reading guidance.

- A working directory outside Git and a plain Git repository with no
  project configuration get the bundle. Cover an unborn branch as well
  as a committed checkout. Honor an explicit repository path and a
  supported workflow selection. Identify the absence of a project base
  in JSON. Preserve existing project results.
- A clone naming an Atelier base, evidence of a project policy without
  valid configuration, or an error inspecting the repository must not
  disappear behind a catch-all fallback. Check the existing base
  resolution before trusting a working-tree absence. Exercise a branch
  deletion, invalid config, unreadable base and invalid policy separately.
  Preserve existing behavior where only the checkout names the base.

## Documents and policy

In `ts/packages/workflow/src/`, `bundled.ts` embeds the default skill
sources and overlays latest documents. `policy.ts` reads base Markdown
and strictly parses `.atelier/workflow.toml`. `guide.ts` composes parts
and filters a fixed table of role pointers. The catalog, single read and
pointers must agree. A guide read never imports a project extension.

Keep `role/<name>` for the perspective in every setting. The following
addresses are targets for both catalogs.

- In atelier-cdgo, give `role/implementer` one portable text per workflow.
  Serve the current tracked instructions at `procedure/implementation`
  by importing the current role sources there. Change implementer
  pointers in `SEATS` at the same time. Test both old and updated
  checklist wording while the bridge work proceeds independently.
- In atelier-9lf6, expose `standard/engineering` on demand and add
  `role/gardener` to default. Give tracked leads `procedure/lead` and
  reviewers `procedure/review`. Add `procedure/planning` to default.
  Wire the procedures to the corresponding seats and command output.
  Keep `procedure/checkpoint` and `procedure/garden`. Point maintenance
  requests to gardener and garden without inventing a tracker seat.
- Preserve latest's product manager, design-first review, writing and
  plan standards, and its distinct garden and planning procedures.
  Keep old project additions reachable. Show how to move procedural
  additions out of a role and check for name collisions with existing
  standalone documents.

For explicit replacement, test a project file with and without the
declaration, under both workflow selections. Reject duplicate, unknown
or dangling replacement targets and missing or empty replacement text.
Validate against the configured workflow. If a `--workflow` selection
lacks a valid target, skip that replacement and its text for this read.
With a valid but unanchored policy, keep `guide` and `status` readable
(exit 0), retain bundled text and ordinary additions and ignore replacement
declarations and their bodies. In both cases identify what was ignored and
why in text and JSON. Preserve validation failures for malformed policies.
Report the source of the effective document. Undo replacement by
removing the declaration and, when appropriate, the project text too.
No configuration change is required for current projects.

## Evidence and migration

- `ts/packages/workflow/test/{moments,workflow}.test.ts` currently
  assert file origins and role pointers. Exercise a compiled executable
  away from the source tree. Cover text and structured consumers, session
  hooks and Pi's status integration. Test the current and latest review
  disclosure order, including content held until details are requested.
- The [eval harness](../../../evals/agent-factory/README.md) stages
  skill files from a revision. Use different pinned binaries via
  `EVAL_ATELIER` to compare embedded texts. Changing the staged skill
  alone cannot change those texts. Keep the starting instructions fixed
  when isolating prose. Distinguish a run where the agent never found
  the guide. A prompt naming the skill cannot demonstrate discovery.
- Start from `non-atelier-repo` for accidental tracker actions,
  `touched-claims` for missed defects and `costly-hardening` for
  proportion. The first case already passed in both arms. Add a
  pressure case where a broken shared fixture threatens the assignment
  and a short role comparison without an urgent outage. Preserve
  historical results and report uncertainty. The discovery and gardener
  fixtures belong to atelier-0tvd. Work on the split can use handoff
  traces before these fixtures exist.
- In atelier-9lf6 move imports, point `SESSION_MESSAGE` in
  `ts/packages/server/src/config.ts` at the planner guide and cover
  the new paths in `ts/atelier-component.toml` and CI. Keep the old
  skill available for current readers until the new release is proven.
- In atelier-z3ka install and verify the release containing atelier-9lf6
  first. After live discovery and rollback checks, delete
  `skills/agent-factory/` from the repository. Update
  `evals/agent-factory/{atelier-component.toml,harness/test_run.py}`,
  `ts/packages/delivery/test/repository-checks.test.ts`,
  `scripts/ci-jobs.sh`, `scripts/ci-jobs.test.sh`, workflow jobs and
  `ts/packages/cli/test/dogfood.test.ts` together. Keep historical
  readers and the cutover kit usable with pinned revisions.
- Compare tracked handoffs on the combined and split documents with
  `loop-changes`, `three-findings` and `lead-stalled-item`. Look for
  lost instructions about another round, escalation or rebuttal. A
  deterministic trace shows what a reader can find. Only a live trial
  shows what the reader does.

## Installation order

On the Linux home host the Claude and Codex links share a link to
`skills/agent-factory` in the primary checkout. A checkout update changes
both readers immediately. Before even the terminology edit, atelier-zmho
pins the shared target outside the checkout and saves the corresponding
binary. The bridge is a second fixed snapshot. Neither
snapshot is a maintained source. Keep both independent of the source
move in atelier-9lf6. Verify restoration as a pair before retirement.

Start the reader inventory with this repository, the server prompt,
five sibling project instructions that name the installed skill and
one separate vendored copy. Recheck global instructions, hooks, install
sources and versions on each in-scope host. A vendored copy has its own
owner and lifecycle. Record private locations locally. Report the
separate Windows installation as untested unless exercised there.

The [Codex handoff failure](../../items/atelier-5zmb/item.md) requires
an explicit instruction in the applicable `AGENTS.md`, for example
“Start a fresh agent for each handoff Atelier assigns to another thread.”
A command's output alone did not suffice. Test with that instruction and
no skill in an isolated session before removing the live link. Repeat
scratch and tracked reads after switching. Use the ordinary release
path and record only redacted outcomes here.

No dependency on the separate programmable workflow experiment or its
adoption decision in atelier-n248. If it lands first, recheck the
integration points against that base before changing them.
