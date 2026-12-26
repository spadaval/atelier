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

Keep `role/<name>` for the perspective. Use the existing procedure and
standard addresses for the rest. Keep project additions reachable even
where an older role document mixed the two. Provide a migration example
for moving procedural additions out of a role. The portable slice can
ship before switching configured role reads to the split.

For explicit replacement, test a project file with and without the
declaration, under both workflow selections. Reject duplicate, unknown
or dangling replacement targets and missing or empty replacement text.
For an unanchored base retain warnings and refuse to suppress bundled
text. Report the source of the effective document. Undo replacement by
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
  historical results and report uncertainty. The harness may need a
  separate prompt fixture for gardening.
- Check `ts/atelier-component.toml`, `scripts/ci-jobs.sh`, workflow
  jobs, `ts/packages/cli/test/dogfood.test.ts` and eval staging when
  the source paths move. Check the default planning prompt in
  `ts/packages/server/src/config.ts` if it still exists after the
  server work. Keep the cutover kit and pinned historical readers
  usable. Distinguish historical references from active dependencies.
- Before unlinking anything, inventory active global and project
  instructions, install sources, hooks, links and supported versions.
  Save the prior pairing locally. Prove new discovery in a clean
  session before retiring the links. Verify the prior pairing can be
  restored as a unit and repeat a scratch and a tracked read after
  switching. Use the project's ordinary release path. Keep private
  changes in their own homes and record only redacted outcomes here.

No dependency on the separate programmable workflow experiment or its
adoption decision in atelier-n248. If it lands first, recheck the
integration points against that base before changing them.
