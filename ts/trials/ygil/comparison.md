# Trial `atelier-ygil`: Six Professions, Drydock Variants & Attention Inbox

Run the complete trial (all 20 external `tsc --noEmit` checks against public imports only, all six projects in both programmable and fixed designs, Drydock linked-asset vs project-defined ship, grouped delivery, routing vs capability, and the unified Attention inbox trial) with one command from the repository root:

```bash
bun ts/trials/ygil/run.ts
```

Pass `--json` for full machine-readable output. Run the automated test suite (including negative external typechecks, ADE URL round-trips, and full scenario assertions):

```bash
cd ts && bun test trials/ygil/ygil.test.ts
```

## Published Artifacts

- **Public SDK additions (domain-agnostic, zero industry-specific features in core)**:
  - `ts/trials/public/workflow.ts` (`@atelier/workflow`) — added optional `ChangeContext.readFile`, `WorkflowDefinition.kinds`, and generic `decision(...)` builder on top of `workflow(...)` (revision-bound decisions, `fresh` | `stale` | `unknown` freshness, optional app link, durable decision sidecars)
  - `ts/trials/public/github.ts` (`@atelier/github`) — generic `requireCheck(name, { paths })` merge rule
  - `ts/trials/public/engineering.ts` — optional `kind` / `kinds` on `EngineeringOptions`
  - `ts/trials/engines/programmable.ts` & `ts/trials/cli/main.ts` — strict multi-workflow routing (`WorkflowRoutingError`) distinguishing `routing-error` from `missing-capability`
- **Consuming examples (20 external fixtures, pure ESNext TS + `@atelier/*` imports only)**:
  - `ts/trials/ygil/examples/atelier-self/{helpers,atelier,atelier-fixed,atelier-replace,atelier-all-siblings}.ts`
  - `ts/trials/ygil/examples/drydock/{drydock,atelier-linked,atelier-ship-stages,atelier-ship-strict,atelier-fixed}.ts`
  - `ts/trials/ygil/examples/journal/{journal,atelier,atelier-strict,atelier-fixed}.ts`
  - `ts/trials/ygil/examples/construction/{site,atelier,atelier-strict,atelier-fixed}.ts`
  - `ts/trials/ygil/examples/localization/{catalog,atelier,atelier-strict,atelier-fixed}.ts`
  - `ts/trials/ygil/examples/film/{screening,atelier,atelier-strict,atelier-fixed}.ts`
- **Disposable Kiln/ADE integration & Unified Trial Inbox**:
  - `ts/trials/ygil/kiln-ade.ts` — pure-TS ADE URL codec mirroring Kiln's `packages/ade/src/ade-url.ts`, disposable `sim-checker` digest builder reproducing Kiln's TSK-79 maker-kit gap, and out-of-Git `DisposableAdeStore` (`ade-store.json`)
  - `ts/trials/ygil/inbox.ts` — local HTTP Trial Inbox combining real Atelier `Desk` (`ts/packages/desk/src/server.ts`) on a disposable v3 copy, real compiled `atelier-trial` CLI on a disposable Drydock copy, disposable Kiln ADE store, and a fresh-clone Git-only agent recovery check
- **Single-command runner & test suite**:
  - `ts/trials/ygil/run.ts`
  - `ts/trials/ygil/ygil.test.ts`

---

## Side-by-Side Comparison Across All Six Projects (Real Outputs)

External strict `tsc --noEmit` outside the source tree against public imports only: **20/20 PASS** (plus 3/3 negative typechecks failing as expected).

| Project | Inputs & Helpers | Programmable (`@atelier/workflow`) | Changed Rule Observed | Refused / Stale Actions Observed | Fixed (`@atelier/fixed`) & Duplicate Policy |
| --- | --- | --- | --- | --- | --- |
| **1. Atelier itself** | `atelier-k2if` (`cutover`), `atelier-6tem` (`requiredFor: atelier-k2if`), `atelier-follow` (unrelated sibling); `helpers.ts`, `@atelier/github` | `atelier-6tem` blocks `k2if` while `k2if.yaml` stays untouched (`1` commit); `atelier-follow` does **not** block `k2if`; `ts` CI check enforced on `ts/**`. | 1) `atelier-all-siblings.ts`: `atelier-follow` now blocks `k2if`. 2) `atelier-replace.ts`: solo local repo replaces `independent-review` + GitHub CI with `localSoloReview` + `localSmoke`. | `k2if claim` refused while `6tem` open; `6tem merge` refused when `checks.ts` missing; `follow merge` refused when `localSmoke` missing. | **No duplicate policy needed.** Identical blockers, CI check, and `replace` escape hatch work in `@atelier/fixed`. |
| **2. Kiln, Drydock** | `lance-cooling` (`design-question`), `lance-ship` (`ship`), `tsk-70/71/72/77/79` + `drydock-ships-pipeline` (`code`); `drydock.ts` | Linked asset (`decision`) + `engineering({ kind: "code" })` OR project-defined `ship` stages (`concept -> systems -> lighting -> certified`). Grouped delivery lands via reviewed `merge` with `suitePassed`. | `atelier-ship-strict.ts` (`strictFreshness: true`): refuses `certify` when maker-kit edit leaves freshness `unknown` (TSK-79 gap). | Non-owner `decide` refused; blueprint edit -> `verify` refused (`stale` by `kiln:asset-digest`); maker-kit edit -> `verify` refused (`unknown` by `atelier:untracked-dependency-check`); `sim-checker` tool edit -> `verify-systems` refused (`stale` by `kiln:sim-checker`); strict `certify` refused on `unknown`. | **Duplicate policy required.** `code` tasks work, but `decide` and `verify-systems` fail with `missing-capability`. Ship stages and design-question freshness must live in a separate Kiln workflow engine outside Atelier (duplicating status/gate evaluation and inbox routing). |
| **3. Journal publishing** | `ms-101` (`manuscript`) across `r1` and `r2`; `journal.ts` | `draft -> review -> revision -> editor -> (review \| accepted)`. Both paths run from the **exact same `r2` commit**: Path A (`editor -> accepted`, 2 decision-letter sidecars) and Path B (`editor -> consult -> review -> report -> accepted`, 3 sidecars). | `atelier-strict.ts` (`minReports: 2`): editor `revise` refused at 1 report, succeeds after referee #2 files. | Favorable referee trying `accept` refused (editor authority); `revise` refused under `minReports: 2` with 1 report. | **Duplicate policy required.** Custom `ReviewRule` can block referees, but `consult` and `report` fail with `missing-capability`; distinguishing `editor` desk from external `review` forces duplicating an editorial state machine inside `fields`. |
| **4. Construction coordination** | `rfi-042` (`rfi`) across drawings `rev-A` and `rev-B`; `site.ts` | Two specialist replies (`specialist:mep`, `specialist:structural`) keep stage at `open`; manager designates `reply-2`, closes `rev-A`, reopens for `rev-B` while preserving `rev-A` official answer as historical (`priorOfficialAnswers: 2`). | `atelier-strict.ts` (`requiredDiscipline: "structural"`): designating MEP-only `reply-3` on `rev-B` refused until structural `reply-4` arrives. | `close` before `designate` refused; specialist `designate` refused; `close` immediately after `reopen` refused (`rev-A` designation stale on `rev-B`); `designate` without structural reply refused. | **Duplicate policy required.** `reply` and `reopen` fail with `missing-capability`. Fixed treats `done` as terminal and has no same-stage multi-actor append, forcing duplicate tickets or shadow status fields. |
| **5. Localization** | `tr-checkout-fr` (`fr-FR`) & `tr-checkout-ja` (`ja-JP`) sharing `locales/source.json`; `catalog.ts` | `decision(...)` keyed by `fingerprint(source, text)` with `localeReviewer(locale)`. Editing `fr-FR.json` stales `fr-FR` while `ja-JP` stays **fresh**. Editing shared `source.json` stales **both** while preserving `2` prior French judgments. | `atelier-strict.ts` (`placeholderParityRule`): approving `fr-FR` after dropping `{count}` refused until `{count}` restored. | Wrong-locale reviewer (`reviewer:fr-FR` on `ja-JP`) refused; `verify` refused on stale `fr-FR` after `fr-FR` edit; `verify` refused on both locales after shared source edit; missing `{count}` refused. | **Duplicate policy required.** `decide` fails with `missing-capability`. Fixed couples freshness to branch tip `reviewedCommit`, not `fingerprint(source, text)`, forcing external per-locale invalidation logic. |
| **6. Film production** | `shot-042` (`shot`) with 4 artist takes (`studio://` URIs only); `screening.ts` | Artist submits takes 1–4 (zero media binaries in Git); supervisor selects **earlier take 3 while take 4 exists** (`review -> selected`); independent checkout recovers exact choice (`take-003`, `studio://sq03/sh042/take-003.exr`, rationale). | `atelier-strict.ts` (`requireQcPass: true`): selecting take 3 (`qcStatus: pending`) refused. | Artist `select` refused; nonexistent take 99 refused (`has-take`); take 3 refused under `requireQcPass: true`. | **Duplicate policy required.** `select` fails with `missing-capability`. Fixed enforces `commit === change.headCommit` (tip-only approval), contradicting selection of an earlier take and forcing untyped `fields` smuggling. |

---

## Drydock Deep Dive: Linked Asset vs Project-Defined Ship, Freshness Ownership & Grouped Delivery

### 1. Linked Asset (`atelier-linked.ts`) vs Project-Defined Ship (`atelier-ship-stages.ts`)

| Dimension | Linked Asset (`decision` pointing to Kiln asset) | Project-Defined Ship (`shipStagesWorkflow` in `atelier.ts`) |
| --- | --- | --- |
| **Where ship stages live** | Kiln (`experiences/drydock/src/workflows.ts`) owns `concept -> systems -> lighting -> certified`; Atelier tracks only the code tasks and the linked `design-question` (`lance-cooling`). | `atelier.ts` owns `concept -> systems -> lighting -> certified` directly (`lance-ship`), keeping code, questions, and ship certification in one engine. |
| **Duplicated policy** | **Duplicate workflow runtime across two tools** (Kiln evaluates asset moves; Atelier evaluates code + questions), though Kiln avoids exporting CAD/asset internals into Atelier. | **Zero duplicate workflow engine** inside Atelier, but `drydock.ts` must mirror Kiln's digest contract (blueprint + `sim-checker` result) in TypeScript. |
| **Freshness determination on blueprint/tool edit** | `kiln:asset-digest` / `kiln:sim-checker` detects staleness immediately (`ship-16ee553c9ffd10de` -> `ship-8c4e9b9d74f66023`). | Same: `kiln:sim-checker` refuses `verify-systems` when `tools/sim-checker/check.ts` bytes change without rerunning. |
| **Freshness on maker-kit edit (Kiln TSK-79 gap)** | Kiln's baseline `sim-checker` digest does **not** change when `src/ships/maker-kit/ironvane.ts` changes. Atelier's transitive audit reports `freshness: "unknown"` (`determinedBy: atelier:untracked-dependency-check`), refusing `verify`. | Under non-strict `atelier-ship-stages.ts`, `actions lance-ship` still offers `certify` as allowed (reproducing Kiln's TSK-79 blind spot). Under `atelier-ship-strict.ts` (`strictFreshness: true`), `certify` is **refused** until the maker-kit input is audited and re-checked (`lighting -> certified`). |

**Recommendation for `atelier-75lp`:** Start with the **linked asset** (`decision` + `openInAde`) when Kiln owns 3D/CAD builds and live asset state, so Atelier does not import asset-build internals; keep `workflow(...)` programmable in core so projects can graduate assets into `atelier.ts` (or express non-engineering workflows like Journal, RFI, Localization, and Film) without core changes or duplicate policy.

### 2. Grouped Delivery Without Closing Unrelated Tasks

Real trace from `bun ts/trials/ygil/run.ts`:

```text
[ok] (dev as agent:shipwright) act drydock-ships-pipeline claim -> claimed grouped delivery drydock-ships-pipeline
[ok] (dev as agent:shipwright) act drydock-ships-pipeline submit -> submitted grouped delivery drydock-ships-pipeline
[ok] (reviewer as agent:reviewer) act drydock-ships-pipeline review -> approved grouped delivery drydock-ships-pipeline
[ok] (dev as agent:shipwright) act drydock-ships-pipeline merge -> merged grouped delivery (suitePassed verified)
[ok] (dev as agent:lead) grouped-delivery ships-pipeline -> stages after reviewed merge: tsk-70=done, tsk-71=done, tsk-72=open, tsk-77=open, tsk-79=open (tsk-77/79 untouched=true)
```

- `tsk-70` (compiler) and `tsk-71` (budgets) closed to `done`.
- `tsk-72` (network sim core) recorded `toolDelivered: true, gameIntegrated: false` and stayed `open` (the compiler works while the game still ignores its output).
- `tsk-77` (generated hull) and `tsk-79` (ship workflow freshness) had **zero diff lines** (`unrelatedTasksUntouched: true`) and stayed `open`.

### 3. Routing Error vs Missing Capability

Both are now cleanly distinguished in `engines/programmable.ts` and `cli/main.ts` (`errorKind`):

- **Routing error (`errorKind: "routing-error"`)** — the engine *supports* custom multi-kind projects, and the item/action was misrouted:
  - `actions lance-ship` against `atelier-linked.ts` (which registers only `code, design-question`):
    `routing error: project defines no workflow for item kind "ship" (registered kinds: code, design-question).`
  - `act lance-cooling merge` against `atelier-linked.ts` (`merge` exists on `code`, not `design-question`):
    `routing error: action "merge" belongs to workflow kind code, not "design-question"; workflow decision:design-question defines decide, verify.`
- **Missing capability (`errorKind: "missing-capability"`)** — the engine *cannot represent* the domain lifecycle at all:
  - `act lance-cooling decide` or `act lance-ship verify-systems` against `atelier-fixed.ts`:
    `unknown action "decide"; fixed lifecycle actions are claim, submit, review, merge.`

---

## Attention Trial: Unified Inbox, Live Races & Agent Recovery Without ADE

Real output excerpt from `bun ts/trials/ygil/run.ts`:

```text
--- Attention Trial (Unified Inbox: Real Atelier Desk + Compiled CLI + Disposable Kiln ADE) ---
  Inbox [atelier-desk] t-p9 (proposed): act=human | rev=bcbac609d9fb9c6b (fresh by atelier-desk:git-head)
    writeTarget: atelier-desk (POST /api/action -> origin/t-p9:.atelier/missions/t-p9/mission.md)
  Inbox [drydock-trial] lance-cooling (open): act=design-owner | rev=ship-16ee553c9ff (stale by atelier:decision)
    writeTarget: atelier-trial CLI (branch lance-cooling:.atelier/items/lance-cooling.yaml + decisions sidecar) & disposable ADE store
    adeLink: http://127.0.0.1:4173/drydock/stage?target=lance&mode=review&part=cooling-loop&flag=FLG-lance-cooling&proposal=ship-16ee553c9ffd10de
  ADE opened: target=lance part=cooling-loop flag=FLG-lance-cooling
  Moved draft pin (uncommitted): pin-lance-radiator -> [14.2, 2.4, -3.1]
  Lance stale race: status=409 conflict=true draftPreserved=true pinsPreserved=true
  Plan stale race (real Desk): status=409 conflict=true draftPreserved=true
  Lance direct decision: ok=true channel=direct
  Lance relayed follow-up: ok=true channel=relayed relayedBy=agent:lead attributedTo=human:sumeet
  Plan authorization (real Desk): ok=true commit=62c85c384840
  Local identity limit (atelier-kmb9): deskLoopbackAccepted=true, cliActorAccepted=true
  Interruptions: bundled=2 (initial=1 + raceRetry=1) vs unbundledSeparateTools=4
  Git-only agent recovery (no ADE): lance=approve-split-loop-with-cv204 @ ship-8c4e9b9d74f66023 (history=2); plan=0dfbb2c21457
  Invisible without ADE: 3 items (draft pin, 3D viewport, unsaved drafts)
```

### Real Clients vs Fixture-Only Interactions

- **Real clients on disposable copies**:
  1. **Real Atelier `Desk`** (`ts/packages/desk/src/server.ts`) serving a disposable v3 Git copy and handling `GET /api/repos/.../missions/t-p9` and `POST /api/action` (`authorize`, stale-commit refusal, and loopback `X-Atelier-Desk: 1` probe).
  2. **Real standalone compiled `atelier-trial` CLI** built outside the source tree and executed against disposable multi-checkout Drydock repositories (both stale-digest refusal and live decision commits).
  3. **Real local HTTP Trial Inbox** (`Bun.serve` on `127.0.0.1:0`) unifying both sources, rechecking live revisions at each write target, and returning `409 Conflict` on races while preserving unsaved drafts and moved pins.
- **Fixture-only / simulated interactions**:
  1. **Kiln ADE 3D browser viewport & WebGL canvas** are not launched; `DisposableAdeStore` (`ade-store.json` outside Git) and `GET /ade/open` stand in for ADE's local store and deep-link router using Kiln's real `ade-url.ts` URL schema.
  2. **`FakeGitHub` + local bare remotes** stand in for GitHub PR API, branch protection, and remote CI checks.
  3. **Sanitized Lance blueprint, maker-kit, and `sim-checker` fixtures** stand in for private Drydock experience assets.
  4. **Film media (`studio://sq03/sh042/take-00N.exr`)** remains external URI+digest metadata; no media binaries enter Git.
  5. **Actor identity (`--actor`, `X-Atelier-Desk: 1`)** is unauthenticated against local same-host processes (explicitly demonstrated below as the `atelier-kmb9` limit).

### What an Agent Recovers Without ADE vs What Remains Uncertain

Tested on fresh Git clones with **zero access to `ade-store.json`** and `--no-code`:

1. **Recovered cleanly from Git alone**:
   - Lance decision (`approve-split-loop-with-cv204`), exact ship digest (`ship-8c4e9b9d74f66023`), ADE deep link (`target=lance&mode=review&part=cooling-loop&flag=FLG-lance-cooling`), full rationale sidecar, and both decision rounds distinguishing `channelsRecorded: ["direct", "relayed"]` (`relayedBy: agent:lead`, `attributedTo: human:sumeet`).
   - Plan `t-p9` authorized commit and recorded direction line in `.atelier/missions/t-p9/mission.md`.
2. **Authority uncertainty (`atelier-kmb9`)**:
   - On a single-user loopback host, both real Desk (`X-Atelier-Desk: 1` accepted with HTTP `200`, refused only on commit mismatch — NOT `403`) and the CLI (`--actor design-owner:sumeet`) accept local agent invocations without out-of-band human confirmation. Thus `channel: "direct"` is a **provenance convention, not cryptographic proof of human presence** until `atelier-kmb9` adds an out-of-band confirmation or agent-unreadable secret.
   - Relayed answers (`channel: "relayed"`) explicitly signal that trust rests on the relaying agent.
3. **Evidence uncertainty**:
   - Git preserves text rationale, digest, and ADE link, but **not** the rendered 3D viewport or camera framing the human saw in ADE.
   - Under Kiln's TSK-79 gap, when an untracked upstream dependency (maker kit / compiler) changes, a Git-only reader cannot establish freshness from Kiln's blueprint+tool digest alone (`freshness: "unknown"`).
4. **Update-conflict uncertainty**:
   - Uncommitted ADE draft pins (`pin-lance-radiator` moved to `[14.2, 2.4, -3.1]`) and unsaved browser drafts live outside Git; an editing agent cannot see them until the human submits and the write target rejects the stale revision (`409 Conflict`, preserving unsaved work).
   - Git records and ADE local state have no cross-store transaction, so resolving an ADE flag vs committing a Git decision can drift if one write fails.
