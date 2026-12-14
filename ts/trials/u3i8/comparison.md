# Trial `atelier-u3i8`: Fixed Lifecycle vs Programmable Workflow

> **Historical experiment (superseded).** Preserved as evidence for `atelier-75lp` ([decisions.md](../../../.atelier/missions/atelier-ghx8/decisions.md)). For the supported, editable `@atelier/workflows` + `atelier eval` examples, see [`ts/examples/README.md`](../../examples/README.md).

From a clean checkout at the repository root, install the locked TypeScript dependency and run the complete paired trial:

```bash
(cd ts && bun install --frozen-lockfile) && bun ts/trials/u3i8/run.ts
```

Pass `--json` for machine-readable output. Run the full regression suite (including negative external typechecks, refusal failure-mode checks, previewing `atelier.ts` deletion, multi-round `changes_requested` loops, trust revocation, throwing historical modules, unanchored local repos, and the custom-stage boundary test):

```bash
cd ts && bun install --frozen-lockfile && bun test trials/u3i8/u3i8.test.ts
```

## Published Artifacts

- **Shared trial runner contract** (coordinated for `atelier-u3i8`, `atelier-19s9`, and `atelier-ygil`):
  - `ts/trials/runner/contract.ts` — shared `TrialReport`, `VariantOutcome`, `TrialMetrics`, `StepTrace`, `TypecheckOutcome`
  - `ts/trials/runner/git-fixture.ts` — disposable multi-checkout `TrialRepo` (real bare `origin.git`, separate clones, push/fetch, diffs, squash merge)
  - `ts/trials/runner/cli-harness.ts` — `CompiledTrialCli` (`bun build --compile` outside the source tree, zero ambient `node_modules`)
  - `ts/trials/runner/typecheck.ts` — `typecheckExternalFixture` (stages outside the repo with ONLY public SDK path mappings, runs strict `tsc --noEmit`)
- **Public SDK & preset sources** (zero internal runtime, Bun, or Effect imports):
  - `ts/trials/public/workflow.ts` (`@atelier/workflow`) — generic workflow primitives (`workflow`, `project`, `ReviewRule`, `MergeRule`, `RuleAdjustment`, `ActionDefinition`)
  - `ts/trials/public/engineering.ts` (`@atelier/engineering`) — complete programmable engineering preset written strictly on top of `@atelier/workflow`
  - `ts/trials/public/fixed.ts` (`@atelier/fixed`) — fixed-lifecycle configuration factory
- **Engines & standalone CLI**:
  - `ts/trials/engines/programmable.ts` — generic workflow engine (159 lines; zero engineering stages or review logic)
  - `ts/trials/engines/fixed.ts` — fixed-lifecycle engine (411 lines; hardcoded engineering stages and operations)
  - `ts/trials/runtime/{git,records,loader}.ts` — shared Git access, YAML item + sidecar review storage, anchored-base policy loader with local relative import materialization and `Bun.plugin` virtual modules (796 lines total)
  - `ts/trials/cli/main.ts` — standalone CLI (`atelier-trial`, 528 lines)
- **Consuming examples**:
  - `ts/trials/u3i8/examples/rules/review-rules.ts` — shared local helper (`requireCliTranscript`, `soloLocalReview`)
  - `ts/trials/u3i8/examples/{programmable,fixed}-{latest,custom-add,custom-replace}.ts`

## What a Project Author Writes

For ordinary engineering customization (`latest`, adding a local review rule, or replacing review rules), both designs present an identical authoring surface:

```ts
import { engineering } from "@atelier/engineering" // or "@atelier/fixed"
import { requireCliTranscript } from "./rules/review-rules"

export default engineering({
  preset: "latest",
  reviewRules: {
    add: [requireCliTranscript],
  },
})
```

Replacing the preset's review rules explicitly (e.g., for a solo local repository) uses `{ replace: [soloLocalReview] }` instead of `{ add: [...] }`. `RuleAdjustment<R>` forbids mixing `add` and `replace` at compile time.

## Observed Behavior Across Variants (Both Designs)

| Scenario | Programmable (`@atelier/engineering`) | Fixed (`@atelier/fixed`) |
| --- | --- | --- |
| External `tsc --noEmit` (public imports only) | Pass (3/3 fixtures; negative checks fail) | Pass (3/3 fixtures; negative checks fail) |
| `default` (no `atelier.ts`, zero config) | Bundled preset runs; self-review refused; full assessment recorded; independent read succeeds | Built-in fixed engine runs; self-review refused; full assessment recorded; independent read succeeds |
| `latest` (`preset: "latest"`) | Adds design-first guidance and `omissions-required`; missing omissions refused | Adds design-first guidance and `omissions-required`; missing omissions refused |
| `custom-add` (local `./rules/review-rules`) | Keeps `independent-review` AND enforces `require-cli-transcript` on `src/cli/**` | Keeps `independent-review` AND enforces `require-cli-transcript` on `src/cli/**` |
| `custom-replace` (local `./rules/review-rules`) | Intentionally replaces `independent-review` with `solo-local-review`; `commit-match` stays in force | Intentionally replaces `independent-review` with `solo-local-review`; `commit-match` stays in force |
| Proposed branch edits `./rules/review-rules.ts` | Accepted `master` rule judges branch; branch helper never executed during `actions`/`act`; `--preview` shows proposed rule read-only | Identical (shared anchored-base loader) |
| Proposed deletion of `atelier.ts` (`--preview`, `--preview-ref`, `--preview-worktree`) | Each preview mode shows bundled default marked `preview: true, authoritative: false`; ordinary `actions` still enforces accepted `latest` rules as authoritative | Identical (shared loader) |
| Untrusted clone / `--no-code` / throwing historical module | Untrusted and `--no-code` inspection run zero project code (`projectCodeState: "skipped"`); a historical module that runs and throws leaves records readable and reports `projectCodeState: "attempted-failed"` (never `projectCodeExecuted: false`); `actions`/`act` fail closed | Identical (shared loader), though binary still knows fixed stage names offline |
| Extra stage/action (`security_approved` + `signoff`) | Expressed directly in `atelier.ts` via `workflow(...)` with zero runtime changes | **Cannot be expressed**: `act` refuses `unknown action "signoff"; fixed lifecycle actions are claim, submit, review, merge` |

## Comparison of Code Size & Exceptions Needed

### Programmable Workflow (`engines/programmable.ts` + `public/engineering.ts`)

**Code split:**
- Generic runtime (`engines/programmable.ts`): 159 lines, zero knowledge of engineering stages, implementers, verdicts, or reviews.
- Public preset (`public/engineering.ts`): 404 lines, ordinary TypeScript calling `workflow(...)` from `public/workflow.ts` (199 lines) with no private imports.

**Exceptions & special seams required:**
1. **Declarative Git effect boundary (`git: "claim-branch" | "commit-branch" | "merge-branch"`):** Pure TypeScript action patches describe YAML updates and sidecar files, not Git branch creation or merges. The runtime still owns a small vocabulary of Git delivery effects.
2. **Sidecar file writes (`ActionPatch.sidecars`):** Keeping full review assessments beside the item (`.atelier/items/<id>/reviews/<rev>.yaml`) required generalizing `apply()` to emit sidecar YAML files alongside item patches. (This generalizes cleanly to journal decision letters, RFI replies, and film takes in `atelier-ygil`.)
3. **Two-phase guard scoping (`scope: "discover" | "execute"`):** Discovery (`actions`) must distinguish preconditions checkable before input (stage, actor authority, blockers) from input-dependent guards (commit SHA, transcript evidence, rationale) so `actions` advertises `review` as allowed with requirements instead of falsely marking it refused before input is provided.
4. **Stage-consistency validation:** Because `apply()` is user code, the runtime checks that `patch.item.stage` agrees with `action.to` so a buggy `atelier.ts` fails closed rather than writing an inconsistent stage.
5. **Offline stage semantics:** When project code cannot run (untrusted clone or obsolete historical module), the generic runtime cannot even claim whether a custom stage is terminal or what transitions exist; it reports only the raw YAML facts and marks all live judgments unavailable.

### Fixed Lifecycle (`engines/fixed.ts` + `public/fixed.ts`)

**Code split:**
- Fixed runtime (`engines/fixed.ts`): 411 lines containing the hardcoded stage list (`FIXED_STAGES`), hardcoded action switch (`claim`, `submit`, `review`, `merge`), and built-in review/merge rules.
- Public config helper (`public/fixed.ts`): 42 lines returning a plain config object.

**Exceptions & special seams required:**
1. **Explicit `replace` escape hatch inside hardcoded `review`:** Because `independent-review`, `checked-required`, `rationale-required`, and `omissions-required` are owned by the runtime rather than a user-replaceable preset, core had to split its own checks into "replaceable policy rules" vs "structural invariants" (`verdict-valid`, `commit-match`) and wire `RuleAdjustment` directly into the `review` switch arm.
2. **Duplicated stage/action awareness between `discoverOne()` and `execute()`:** Each fixed action (`claim`, `submit`, `review`, `merge`) has parallel switch cases in discovery and execution; adding a new rule phase or input requirement touches both switch arms inside core.
3. **Closed stage & action set:** Any process needing an additional stage or action (demonstrated in `u3i8.test.ts` with `security_approved` / `signoff`, and tested further across five domains in `atelier-ygil`) cannot be expressed in `atelier.ts`; the team must either overload `fields` inside `in_review` (duplicating stage policy in ad-hoc guards) or build and maintain a separate domain tool outside Atelier.
4. **Preset opacity:** A project author inspecting `ts/trials/public/fixed.ts` sees only a 42-line config wrapper; the actual engineering rules live privately in `ts/trials/engines/fixed.ts`, unlike `ts/trials/public/engineering.ts` where the preset itself is readable, editable public code.

### Shared Infrastructure (Identical Cost in Both Designs)

Both designs needed the exact same 796 lines of shared runtime infrastructure (`runtime/git.ts`: 303, `runtime/records.ts`: 182, `runtime/loader.ts`: 311), plus 528 lines in `cli/main.ts` and 55 lines in `engines/types.ts`:
- **Standalone compiled CLI module resolution:** `bun build --compile` does not intercept bare specifiers via `onResolve`, so the CLI registers `@atelier/workflow`, `@atelier/engineering`, and `@atelier/fixed` via `Bun.plugin`'s `build.module(...)`. That runs external `atelier.ts` files outside the source tree with zero `node_modules`.
- **Anchored-base relative import materialization:** Existing `ts/packages/workflow/src/engine.ts` only reads a single file from the base commit and fails on relative imports. `runtime/loader.ts` uses `Bun.Transpiler.scan()` to walk transitive `./` and `../` imports (including extensionless imports and re-exports), extracts every file strictly from the anchored base commit into a private temp directory, and refuses any path escaping the repository root.

## What Is Still Simulated in `atelier-u3i8`

1. **Forge, pull requests, and branch protection:** The trial uses a real local bare Git repository (`origin.git`) with real `git push`/`git fetch`/`git diff` across independent clones, not GitHub pull requests, branch protection rules, or remote CI workflows.
2. **Actor identity:** Actors (`agent:impl`, `agent:rev`, `sec:alice`) are passed explicitly via `--actor` rather than authenticated by a forge token or harness session boundary (identity spoofing limits remain tracked in `atelier-kmb9`).
3. **Delivery & merge checks:** `merge` performs a local Git `--no-ff` merge onto the base branch without GitHub merge API calls, CI wait loops, or merge-check execution (exercised further in `atelier-19s9`).
4. **Clients & external domain tools:** Only the standalone CLI is exercised here; Desk UI projections and live Kiln/ADE integration are deferred to `atelier-ygil` and `atelier-5l1y`.
5. **Production v3 record compatibility:** Trial records live in disposable repositories (`.atelier/trial.yaml` and `.atelier/items/<id>.yaml`); the production CLI (`ts/packages/*`) and this repository's live v3 `.atelier/` records remain untouched.
