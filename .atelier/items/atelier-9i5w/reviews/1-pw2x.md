---
schema: atelier.review
schema_version: 3
round: 1
commit: 466d3fa4a6c0bd951b0bef746ff1ac272573fa43
reviewers:
- thread:delegated-task:command%3Amcp%3A6a71fae1-0de6-4f60-b332-dd7e23aad242%3Adelegate-task%3A3eea873a-2f32-4ba0-99f7-13a0cb530a65
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T04:17:22.419045178Z
---


## Summary

The build and real-history evidence hold, but the shared reader still gives incorrect review conditions and commands, can lose error isolation, and differs from the Rust reader on valid and invalid records. Request changes for the six findings below.

I reviewed `master...466d3fa4a6c0bd951b0bef746ff1ac272573fa43`, the four Done when lines, the mission's `decisions.md` and `architecture.md`, the TypeScript implementation and tests, and the corresponding Rust readers, cross-branch selection, action conditions and views. The package exports and shared API are documented in `ts/README.md`. The Rust tree and Cargo.lock have no diff between the pinned baseline `1870d1114` and `50689de0d`.

On Bun 1.4.5, I ran the frozen install, type check, all 36 tests with `ATELIER_BASELINE=atelier` (installed 0.10.0), executable build and `atelier-next check --at HEAD`, both here and in a fresh temporary clone. All passed. The baseline fixture tests also passed against the existing local debug 0.11.0 binary. I reran `scripts/compare.ts` against 0.10.0 on all six reported repositories at the reported base revisions: 1,035 items and 14 thread statuses, zero differences. I reran `scripts/history.ts` on all six: 1,070 revisions and 160,862 record reads, zero problems, including the reported 86,187 legacy checklists and 10,744 landed started records in Atelier.

For PR #365 at the reviewed SHA, GitHub reports the `ts`, Rust `test`, and `extension` jobs successful; `evals` was still running at the last read. I did not build Rust locally or run the exact 0.12.0 baseline myself; its fixture comparison is covered by the successful `ts` job. The T3 PR reader could not resolve this scratch project's remote, so I read that state through `gh api`. I did not test writes, merges or deployment, which are outside this item. The documented omissions of checkout requirement validation and conditional-fix ancestry are not findings here.

I also ran additional committed disposable Git fixtures using `packages/core/test/fixture.ts`. Each finding below was reproduced. In those probes, the work model is `new Work(await Effect.runPromise(openRepository(f.dir)))`; the Rust comparison runs `atelier` in the same fixture.

## Finding 1: Keep each reviewer's verdict conditions independent of sibling drafts
Recommendation: fix now

At `ts/packages/core/src/actions.ts:270`, `seen` correctly excludes other reviews of the same round, but `blocksVerdict` at line 144 calls `ItemFacts.isOpen` and `waitsOnLead` with the full item's findings. A sibling review's draft can therefore close an earlier finding for a reviewer who has not carried or judged it. Rust's `verdict` in `crates/atelier-core/src/actions.rs` evaluates openness and response inheritance against `seen` itself.

Reproduction: commit an in-review item with round-1 review `1-aaaa` containing open fix-now finding `1-aaaa.1`; create two round-2 reviews with null verdicts. Let `2-bbbb`, held by `mine`, contain only a Summary. Let sibling `2-cccc` contain `Was: 1-aaaa.1` and `Now: fixed`. `work.entry('t-a', 'mine').next` is `verdict approve` with `unmet: []`. After checking out that branch, Rust `atelier status` as `mine` instead says `No fix-now finding is open; 1-aaaa.1 is: Broken` and requires the reviewer's own judgment.

Use the reviewer's visible finding set throughout the record-level verdict calculation, including carried-response lookup, and add this two-reviewer case. This is a porting error in the conditions, separate from the deferred validation of a verdict's own review file.

## Finding 2: A malformed dropped item must not crash the entire orientation
Recommendation: fix now

At `ts/packages/core/src/orientation.ts:323`, `droppedOnBranch` reconstructs `ItemFacts` outside the constructor's error boundary. The constructor has already caught the same record's parsing error and put it in `problems`, but `orient()` throws it again. Thus one bad dropped item prevents the caller from reading every good item, contrary to the invalid-data guarantee.

Reproduction: put open `t-a` and good `t-good` on the base. On `t-a`'s branch, commit `t-a` as dropped and a review whose body is `## Finding one: Broken` followed by `Recommendation: fix now`. Constructing Work succeeds, includes `t-good`, and reports a Problem for the finding heading. Calling `work.orient('someone')` then throws that RecordProblem instead of returning the good work and the Problem. The CLI's status command uses this path.

Build the dropped-item notices from validated facts or keep their parsing within the same error isolation. Cover both the returned good item and the reported invalid item through `orient()` or `status`.

## Finding 3: The next submit and merge commands must accept the arguments printed
Recommendation: fix now

At `ts/packages/core/src/orientation.ts:202`, every action except a verdict gets the item ID appended. This prints `atelier submit t-a` and `atelier merge t-a`, but both commands operate on the current branch and accept no positional ID. The CLI test at `ts/packages/cli/test/cli.test.ts:25` currently asserts the invalid submit command.

I ran the generated `atelier submit t-a` in a disposable fixture and got exit 2, `unexpected argument 't-a' found`, with usage `atelier submit`. `atelier merge t-a` likewise exits 2 with usage `atelier merge [OPTIONS]`. Agents following the primary orientation output cannot submit or merge their work.

Format arguments according to the actual command contract in the shared model: submit and merge take no ID; start and review do. Update the CLI expectation and cover both affected actions.

## Finding 4: Refuse duplicate YAML fields before decoding the schema
Recommendation: fix now

At `ts/packages/core/src/records.ts:186`, `Bun.YAML.parse` silently keeps the last duplicate field. The Effect excess-property check runs after that information has been lost, so these records are accepted even though Rust refuses them. This contradicts the claimed strict front-matter compatibility and lets invalid data change the work being reported.

Reproduction: `itemText('t-a', { extra: 'status: dropped' })` contains the fixture's original `status: open` and a second status field. TypeScript accepts it as dropped. Rust `atelier list` refuses the committed record with `front matter: duplicate field status`. A duplicate title is also accepted by TypeScript and rejected by Rust with `duplicate field title`.

Detect duplicate keys during YAML parsing rather than after conversion to an object. Add invalid-data coverage showing the record becomes a Problem while other records still read. Apply this consistently to the shared item, mission and review decoder.

## Finding 5: Accept an omitted optional mission field in existing v3 items
Recommendation: fix now

At `ts/packages/core/src/records.ts:48`, `mission: S.NullOr(Id)` requires the key to exist. In the Rust v3 model, `Item.mission` is `Option<String>` and an omitted key means no mission, just as an explicit null does. The new reader currently drops such a valid item as invalid.

Reproduction: remove the `mission: null` line from `itemText('t-a')` and commit it. Rust `atelier list` succeeds and lists `t-a` as open and startable under `In no mission`. TypeScript `parseItem` throws `Missing key at ["mission"]`; the repository reader consequently leaves the item out and reports a Problem.

Accept both the absent key and explicit null, normalize them to the same public `Item.mission: null`, and add a compatibility fixture against the baseline.

## Finding 6: A dropped proposed mission must stop proposing its items
Recommendation: fix now

At `ts/packages/core/src/orientation.ts:315`, every item with `proposed: true` enters the proposal list even when its mission's proposed plan is dropped. `list` in `packages/cli/src/main.ts` also emits it. Rust explicitly filters these items in `crates/atelier-cli/src/views.rs:196`: a plan dropped on its branch proposes nothing, including its items.

Reproduction with the existing Fixture helper: start with an empty base and run `f.onBranch('t-m', x => x.mission('t-m', { status: 'dropped' }).item('t-a', { mission: 't-m' }))`. The new orientation has no proposed mission but still contains `t-a` in `proposed.items`. Running the supplied `parity(f.dir, 'atelier')` reports `t-a: only the TypeScript reader lists it (open, proposed)`. This is a baseline disagreement in the inactive-mission/proposal combination missing from the fixtures.

Represent the stopped plan's items consistently in the shared model and omit them from active proposal/list views. Add this case to the baseline comparison so the stopped plan cannot leave phantom proposals behind.
