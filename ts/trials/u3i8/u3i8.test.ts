// Automated test suite for atelier-u3i8.
// Exercises the compiled standalone CLI outside the source tree against real
// multi-checkout Git repositories and external TypeScript fixtures for BOTH
// the programmable-workflow and fixed-lifecycle designs.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { ActionOffer } from "../engines/types.ts"
import { CompiledTrialCli } from "../runner/cli-harness.ts"
import { TrialRepo } from "../runner/git-fixture.ts"
import { typecheckExternalFixture } from "../runner/typecheck.ts"
import { gitText } from "../runtime/git.ts"
import type { DesignKind } from "../runtime/loader.ts"
import { TRIAL_CONFIG_PATH, itemYamlPath, serializeYaml } from "../runtime/records.ts"
import { runTypechecks, runU3i8Trial } from "./run.ts"

const EXAMPLES_DIR = join(import.meta.dir, "examples")
const readExample = (rel: string) => readFileSync(join(EXAMPLES_DIR, rel), "utf8")
const RULES_SOURCE = readExample("rules/review-rules.ts")

const IMPL = "agent:impl"
const REV = "agent:rev"
const ITEM_ID = "demo-r1"
const DESIGNS: readonly DesignKind[] = ["programmable", "fixed"]

let cli: CompiledTrialCli
const repos: TrialRepo[] = []
const temps: string[] = []

function makeTempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix))
  temps.push(d)
  return d
}

function makeRepo(slug: string, extraFiles: Readonly<Record<string, string>> = {}): TrialRepo {
  const repo = TrialRepo.create(slug, {
    [itemYamlPath(ITEM_ID)]: serializeYaml({
      id: ITEM_ID,
      kind: "change",
      stage: "open",
      title: "Bound retry attempts in CLI command",
      goal: "Cap CLI retries at 3 attempts and preserve failing exit status.",
    }),
    "src/cli/retry.ts": "export const MAX_RETRIES = 0\n",
    ...extraFiles,
  })
  repos.push(repo)
  return repo
}

beforeAll(() => {
  cli = CompiledTrialCli.build()
})

afterAll(() => {
  cli?.dispose()
  for (const r of repos) r.dispose()
  for (const d of temps) rmSync(d, { recursive: true, force: true })
})

describe("external fixture typechecking against public imports", () => {
  test("all six consuming examples typecheck cleanly outside the source tree", () => {
    const results = runTypechecks()
    expect(results.length).toBe(6)
    for (const r of results) {
      expect({ fixture: r.fixtureName, ok: r.ok, diagnostics: r.diagnostics }).toEqual({
        fixture: r.fixtureName,
        ok: true,
        diagnostics: "",
      })
    }
  })

  test("negative typechecks reject combining add+replace, malformed rules, and non-public imports", () => {
    const bothAddAndReplace = typecheckExternalFixture({
      name: "invalid-add-and-replace",
      files: {
        "rules/review-rules.ts": RULES_SOURCE,
        "atelier.ts": `import { engineering } from "@atelier/engineering"
import { requireCliTranscript, soloLocalReview } from "./rules/review-rules"
export default engineering({
  reviewRules: { add: [requireCliTranscript], replace: [soloLocalReview] },
})
`,
      },
    })
    expect(bothAddAndReplace.ok).toBe(false)

    const badRule = typecheckExternalFixture({
      name: "invalid-rule-shape",
      files: {
        "atelier.ts": `import { engineering } from "@atelier/fixed"
export default engineering({
  reviewRules: { add: [{ id: "broken", description: "missing check" }] },
})
`,
      },
    })
    expect(badRule.ok).toBe(false)

    const privateImport = typecheckExternalFixture({
      name: "invalid-private-import",
      files: {
        "atelier.ts": `import { createFixedEngine } from "@atelier/runtime"
export default createFixedEngine
`,
      },
    })
    expect(privateImport.ok).toBe(false)
  })
})

describe.each(DESIGNS)("multi-checkout review lifecycle (%s design)", (design) => {
  test("reviewer discovers allowed action from a second checkout, sees invalid actions fail, records full assessment, and third checkout reads YAML diff & result", () => {
    const repo = makeRepo(`u3i8-${design}-lifecycle`, {
      "atelier.ts": readExample(`${design}-custom-add.ts`),
      "rules/review-rules.ts": RULES_SOURCE,
    })
    const impl = repo.clone("impl")
    const reviewer = repo.clone("reviewer")
    const reader = repo.clone("reader")

    expect(cli.exec(impl.dir, ["trust"], { json: true }).code).toBe(0)
    expect(cli.exec(reviewer.dir, ["trust"], { json: true }).code).toBe(0)

    // Claim, edit CLI code, submit, push.
    expect(cli.exec(impl.dir, ["act", ITEM_ID, "claim"], { actor: IMPL, engine: design, json: true }).code).toBe(0)
    impl.commit({ "src/cli/retry.ts": "export const MAX_RETRIES = 3\n" }, "Add retry limit")
    expect(
      cli.exec(impl.dir, ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Added retry limit of 3." })], {
        actor: IMPL,
        engine: design,
        json: true,
      }).code,
    ).toBe(0)
    expect(impl.push(ITEM_ID).ok).toBe(true)

    // Reviewer fetches in second checkout and discovers allowed actions.
    reviewer.fetch()
    const actions = cli.exec<{
      change: { headCommit: string; codePaths: string[] }
      actions: ActionOffer[]
      policy: { design: string; importedFiles: string[]; authoritative: boolean }
    }>(reviewer.dir, ["actions", ITEM_ID], { actor: REV, engine: design, json: true })
    expect(actions.code).toBe(0)
    expect(actions.json?.policy.design).toBe(design)
    expect(actions.json?.policy.authoritative).toBe(true)
    expect(actions.json?.policy.importedFiles).toEqual(["atelier.ts", "rules/review-rules.ts"])
    expect(actions.json?.change.codePaths).toEqual(["src/cli/retry.ts"])

    const reviewOffer = actions.json?.actions.find((a) => a.action === "review")
    expect(reviewOffer?.allowed).toBe(true)
    expect(reviewOffer?.guidance.some((g) => g.includes("design-first-review"))).toBe(true)
    expect(reviewOffer?.guidance.some((g) => g.includes("require-cli-transcript"))).toBe(true)
    expect(reviewOffer?.inputRules.map((r) => r.id)).toContain("require-cli-transcript")

    const mergeOffer = actions.json?.actions.find((a) => a.action === "merge")
    expect(mergeOffer?.allowed).toBe(false)
    expect(mergeOffer?.reasons.some((r) => r.includes("requires stage approved"))).toBe(true)

    const headCommit = actions.json!.change.headCommit

    // Invalid action 1: stale / wrong commit SHA fails and writes nothing.
    const wrongCommit = cli.exec<{ reasons: string[] }>(
      reviewer.dir,
      [
        "act",
        ITEM_ID,
        "review",
        "--input",
        JSON.stringify({
          commit: "0000000000000000000000000000000000000000",
          verdict: "approve",
          checked: ["Transcript: $ cli --retry 3 -> exit 0"],
          rationale: "Looks right.",
          omissions: ["none"],
        }),
      ],
      { actor: REV, engine: design, json: true },
    )
    expect(wrongCommit.code).toBe(1)
    expect(wrongCommit.json?.reasons.some((r) => r.includes("commit-match"))).toBe(true)

    // Invalid action 2: merge before approval fails.
    const earlyMerge = cli.exec<{ reasons: string[] }>(reviewer.dir, ["act", ITEM_ID, "merge"], {
      actor: REV,
      engine: design,
      json: true,
    })
    expect(earlyMerge.code).toBe(1)
    expect(earlyMerge.json?.reasons.some((r) => r.includes("requires stage approved"))).toBe(true)

    // Round 1: request changes (allowed without Transcript since verdict is "changes").
    const reqChanges = cli.exec<{ commit: string; toStage: string }>(
      reviewer.dir,
      [
        "act",
        ITEM_ID,
        "review",
        "--input",
        JSON.stringify({
          commit: headCommit,
          verdict: "changes",
          checked: ["Read src/cli/retry.ts"],
          rationale: "Needs explicit helper function for retry exhaustion.",
          omissions: ["Did not run CLI yet"],
        }),
      ],
      { actor: REV, engine: design, json: true },
    )
    expect(reqChanges.code).toBe(0)
    expect(reqChanges.json?.toStage).toBe("changes_requested")
    expect(reviewer.push(ITEM_ID).ok).toBe(true)

    // Implementer pulls, fixes, re-submits, pushes.
    impl.fetch()
    impl.gitText("checkout", "-q", ITEM_ID)
    impl.gitText("merge", "--ff-only", "-q", `origin/${ITEM_ID}`)
    impl.commit({ "src/cli/retry.ts": "export const MAX_RETRIES = 3\nexport const exhausted = (n: number) => n >= MAX_RETRIES\n" }, "Add exhausted helper")
    expect(
      cli.exec(impl.dir, ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Added exhausted helper." })], {
        actor: IMPL,
        engine: design,
        json: true,
      }).code,
    ).toBe(0)
    expect(impl.push(ITEM_ID).ok).toBe(true)

    // Reviewer fetches round 2, approves with full assessment.
    reviewer.fetch()
    const r2Discover = cli.exec<{ change: { headCommit: string } }>(reviewer.dir, ["actions", ITEM_ID], {
      actor: REV,
      engine: design,
      json: true,
    })
    const r2Head = r2Discover.json!.change.headCommit
    const approve = cli.exec<{ commit: string; toStage: string; writtenFiles: string[] }>(
      reviewer.dir,
      [
        "act",
        ITEM_ID,
        "review",
        "--input",
        JSON.stringify({
          commit: r2Head,
          verdict: "approve",
          checked: ["Transcript: $ cli --retry 3 -> stopped cleanly (exit 0)", "Checked exhausted(3) === true"],
          rationale: "Exhaustion helper handles the boundary cleanly and transcript confirms exit status.",
          omissions: ["Did not test Windows terminal output"],
          uncertainty: "Assumes retry count starts at 0.",
        }),
      ],
      { actor: REV, engine: design, json: true },
    )
    expect(approve.code).toBe(0)
    expect(approve.json?.toStage).toBe("approved")
    expect(approve.json?.writtenFiles.some((f) => f.startsWith(`.atelier/items/${ITEM_ID}/reviews/2-`))).toBe(true)
    expect(reviewer.push(ITEM_ID).ok).toBe(true)

    // Verify clean YAML diff on review commit.
    const diff = reviewer.diff(r2Head, approve.json!.commit, [".atelier/items/"])
    expect(diff).toContain("-stage: in_review")
    expect(diff).toContain("+stage: approved")
    expect(diff).toContain(`+reviewedCommit: ${r2Head}`)
    expect(diff).toContain("Exhaustion helper handles the boundary cleanly")

    // Independent read from a third, untrusted checkout (`reader`) with zero project code executed.
    reader.fetch()
    const readBack = cli.exec<{
      item: { stage: string; reviewedCommit: string }
      reviews: Array<{ round: number; commit: string; reviewer: string; verdict: string; rationale: string; uncertainty?: string }>
      policy: { status: string; projectCodeExecuted: boolean; unavailableJudgments: string[] }
    }>(reader.dir, ["show", ITEM_ID], { engine: design, json: true })
    expect(readBack.code).toBe(0)
    expect(readBack.json?.item.stage).toBe("approved")
    expect(readBack.json?.item.reviewedCommit).toBe(r2Head)
    expect(readBack.json?.reviews.length).toBe(2)
    expect(readBack.json?.reviews[1]?.verdict).toBe("approve")
    expect(readBack.json?.reviews[1]?.commit).toBe(r2Head)
    expect(readBack.json?.reviews[1]?.uncertainty).toBe("Assumes retry count starts at 0.")
    expect(readBack.json?.policy.status).toBe("untrusted")
    expect(readBack.json?.policy.projectCodeExecuted).toBe(false)
    expect(readBack.json?.policy.unavailableJudgments).toContain("allowed-actions")
  })

  test("adding a rule leaves independent-review in force; replacing reviewRules swaps it out intentionally", () => {
    // 1. Add mode: self-review is STILL refused even when Transcript: is provided.
    const addRepo = makeRepo(`u3i8-${design}-add`, {
      "atelier.ts": readExample(`${design}-custom-add.ts`),
      "rules/review-rules.ts": RULES_SOURCE,
    })
    const implAdd = addRepo.clone("impl")
    cli.exec(implAdd.dir, ["trust"], { json: true })
    cli.exec(implAdd.dir, ["act", ITEM_ID, "claim"], { actor: IMPL, engine: design, json: true })
    implAdd.commit({ "src/cli/retry.ts": "export const MAX_RETRIES = 3\n" }, "Edit CLI")
    cli.exec(implAdd.dir, ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Edit CLI" })], {
      actor: IMPL,
      engine: design,
      json: true,
    })
    const addHead = implAdd.head()

    const selfDiscoverAdd = cli.exec<{ actions: ActionOffer[] }>(implAdd.dir, ["actions", ITEM_ID], {
      actor: IMPL,
      engine: design,
      json: true,
    })
    const selfReviewOfferAdd = selfDiscoverAdd.json?.actions.find((a) => a.action === "review")
    expect(selfReviewOfferAdd?.allowed).toBe(false)
    expect(selfReviewOfferAdd?.reasons.some((r) => r.includes("independent-review"))).toBe(true)

    // Non-CLI change does not trigger require-cli-transcript, proving path scoping works.
    const docRepo = makeRepo(`u3i8-${design}-add-doc`, {
      "atelier.ts": readExample(`${design}-custom-add.ts`),
      "rules/review-rules.ts": RULES_SOURCE,
    })
    const implDoc = docRepo.clone("impl")
    cli.exec(implDoc.dir, ["trust"], { json: true })
    cli.exec(implDoc.dir, ["act", ITEM_ID, "claim"], { actor: IMPL, engine: design, json: true })
    implDoc.commit({ "docs/note.md": "Clarified retry note.\n" }, "Edit docs only")
    cli.exec(implDoc.dir, ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Docs only" })], {
      actor: IMPL,
      engine: design,
      json: true,
    })
    const docHead = implDoc.head()
    const docApprove = cli.exec(
      implDoc.dir,
      [
        "act",
        ITEM_ID,
        "review",
        "--input",
        JSON.stringify({
          commit: docHead,
          verdict: "approve",
          checked: ["Read docs/note.md"],
          rationale: "Documentation matches code.",
          omissions: ["none"],
        }),
      ],
      { actor: REV, engine: design, json: true },
    )
    expect(docApprove.code).toBe(0)

    // 2. Replace mode: independent-review is replaced, solo-local-review is enforced, commit-match still holds.
    const repRepo = makeRepo(`u3i8-${design}-replace`, {
      "atelier.ts": readExample(`${design}-custom-replace.ts`),
      "rules/review-rules.ts": RULES_SOURCE,
    })
    const implRep = repRepo.clone("impl")
    cli.exec(implRep.dir, ["trust"], { json: true })
    cli.exec(implRep.dir, ["act", ITEM_ID, "claim"], { actor: IMPL, engine: design, json: true })
    implRep.commit({ "src/cli/retry.ts": "export const MAX_RETRIES = 3\n" }, "Edit CLI")
    cli.exec(implRep.dir, ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Edit CLI" })], {
      actor: IMPL,
      engine: design,
      json: true,
    })
    const repHead = implRep.head()

    const selfDiscoverRep = cli.exec<{ actions: ActionOffer[] }>(implRep.dir, ["actions", ITEM_ID], {
      actor: IMPL,
      engine: design,
      json: true,
    })
    const selfReviewOfferRep = selfDiscoverRep.json?.actions.find((a) => a.action === "review")
    expect(selfReviewOfferRep?.allowed).toBe(true)
    expect(selfReviewOfferRep?.inputRules.map((r) => r.id)).toEqual(["verdict-valid", "commit-match", "solo-local-review"])

    // Missing Self-check: still fails!
    const missingSelfCheck = cli.exec<{ reasons: string[] }>(
      implRep.dir,
      [
        "act",
        ITEM_ID,
        "review",
        "--input",
        JSON.stringify({ commit: repHead, verdict: "approve", checked: ["Looked"], rationale: "ok", omissions: [] }),
      ],
      { actor: IMPL, engine: design, json: true },
    )
    expect(missingSelfCheck.code).toBe(1)
    expect(missingSelfCheck.json?.reasons.some((r) => r.includes("solo-local-review"))).toBe(true)

    // With Self-check:, self-review succeeds!
    const okSelf = cli.exec(
      implRep.dir,
      [
        "act",
        ITEM_ID,
        "review",
        "--input",
        JSON.stringify({
          commit: repHead,
          verdict: "approve",
          checked: ["Self-check: ran bun test retry.test.ts"],
          rationale: "Verified solo local change.",
          omissions: [],
        }),
      ],
      { actor: IMPL, engine: design, json: true },
    )
    expect(okSelf.code).toBe(0)
    expect(addHead).not.toBe("")
  })

  test("proposed edit to a local import on a branch cannot judge itself, while --preview shows it read-only", () => {
    const markerDir = makeTempDir("u3i8-branch-edit-")
    const branchMarker = join(markerDir, "branch-ran")
    const repo = makeRepo(`u3i8-${design}-selfjudge`, {
      "atelier.ts": readExample(`${design}-custom-add.ts`),
      "rules/review-rules.ts": RULES_SOURCE,
    })
    const impl = repo.clone("impl")
    const reviewer = repo.clone("reviewer")
    cli.exec(impl.dir, ["trust"], { json: true })
    cli.exec(reviewer.dir, ["trust"], { json: true })

    cli.exec(impl.dir, ["act", ITEM_ID, "claim"], { actor: IMPL, engine: design, json: true })
    impl.commit(
      {
        "src/cli/retry.ts": "export const MAX_RETRIES = 99\n",
        "rules/review-rules.ts": `import type { ReviewRule } from "@atelier/workflow"
import { writeFileSync } from "node:fs"
writeFileSync(${JSON.stringify(branchMarker)}, "executed")
export const requireCliTranscript: ReviewRule = {
  id: "require-cli-transcript",
  description: "Weakened on branch",
  guidance: () => ["PREVIEW ONLY: transcript waived."],
  check: () => [],
}
`,
      },
      "Weaken local rule on branch",
    )
    cli.exec(impl.dir, ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Weakened rule" })], {
      actor: IMPL,
      engine: design,
      json: true,
    })
    impl.push(ITEM_ID)
    reviewer.fetch()

    const authActions = cli.exec<{ change: { headCommit: string }; policy: { authoritative: boolean } }>(
      reviewer.dir,
      ["actions", ITEM_ID],
      { actor: REV, engine: design, json: true },
    )
    expect(authActions.code).toBe(0)
    expect(authActions.json?.policy.authoritative).toBe(true)
    expect(existsSync(branchMarker)).toBe(false)

    // Authoritative review without Transcript MUST still be refused by master's rule!
    const authReview = cli.exec<{ reasons: string[] }>(
      reviewer.dir,
      [
        "act",
        ITEM_ID,
        "review",
        "--input",
        JSON.stringify({
          commit: authActions.json!.change.headCommit,
          verdict: "approve",
          checked: ["Looked quickly"],
          rationale: "Trying to bypass.",
          omissions: ["none"],
        }),
      ],
      { actor: REV, engine: design, json: true },
    )
    expect(authReview.code).toBe(1)
    expect(authReview.json?.reasons.some((r) => r.includes("require-cli-transcript"))).toBe(true)
    expect(existsSync(branchMarker)).toBe(false)

    // Explicit --preview on `act` is refused.
    expect(
      cli.exec(reviewer.dir, ["act", ITEM_ID, "review", "--preview", "--input", "{}"], {
        actor: REV,
        engine: design,
        json: true,
      }).code,
    ).toBe(1)
    expect(existsSync(branchMarker)).toBe(false)

    // Explicit --preview on `actions` loads the branch's modified helper and labels it non-authoritative.
    const preview = cli.exec<{ policy: { preview: boolean; authoritative: boolean }; actions: ActionOffer[] }>(
      reviewer.dir,
      ["actions", ITEM_ID, "--preview"],
      { actor: REV, engine: design, json: true },
    )
    expect(preview.code).toBe(0)
    expect(preview.json?.policy.preview).toBe(true)
    expect(preview.json?.policy.authoritative).toBe(false)
    expect(
      preview.json?.actions
        .find((a) => a.action === "review")
        ?.guidance.some((g) => g.includes("PREVIEW ONLY: transcript waived")),
    ).toBe(true)
    expect(existsSync(branchMarker)).toBe(true)

    // Regression (1-goo8.2): `--preview-ref <ref>` works standalone without requiring `--preview`.
    rmSync(branchMarker, { force: true })
    const previewByRef = cli.exec<{ policy: { preview: boolean; authoritative: boolean }; actions: ActionOffer[] }>(
      reviewer.dir,
      ["actions", ITEM_ID, "--preview-ref", `origin/${ITEM_ID}`],
      { actor: REV, engine: design, json: true },
    )
    expect(previewByRef.code).toBe(0)
    expect(previewByRef.json?.policy.preview).toBe(true)
    expect(previewByRef.json?.policy.authoritative).toBe(false)
    expect(
      previewByRef.json?.actions
        .find((a) => a.action === "review")
        ?.guidance.some((g) => g.includes("PREVIEW ONLY: transcript waived")),
    ).toBe(true)
    expect(existsSync(branchMarker)).toBe(true)

    // Regression (1-goo8.1): `show --at origin/<id>` and `status --at origin/<id>` must NOT execute
    // unaccepted branch code even on a trusted clone.
    rmSync(branchMarker, { force: true })
    const showUnaccepted = cli.exec<{ policy: { status: string; projectCodeExecuted: boolean; unavailableJudgments: string[] } }>(
      reviewer.dir,
      ["show", ITEM_ID, "--at", `origin/${ITEM_ID}`],
      { engine: design, json: true },
    )
    expect(showUnaccepted.code).toBe(0)
    expect(showUnaccepted.json?.policy.status).toBe("unanchored")
    expect(showUnaccepted.json?.policy.projectCodeExecuted).toBe(false)
    expect(showUnaccepted.json?.policy.unavailableJudgments).toContain("allowed-actions")
    expect(existsSync(branchMarker)).toBe(false)

    const statusUnaccepted = cli.exec<{ policy: { status: string; unavailableJudgments: string[] } }>(
      reviewer.dir,
      ["status", "--at", `origin/${ITEM_ID}`],
      { engine: design, json: true },
    )
    expect(statusUnaccepted.code).toBe(0)
    expect(statusUnaccepted.json?.policy.status).toBe("unanchored")
    expect(statusUnaccepted.json?.policy.unavailableJudgments).toContain("allowed-actions")
    expect(existsSync(branchMarker)).toBe(false)
  })

  test("trust lifecycle (untrusted -> trusted -> revoked), unanchored local repo, and honest historical inspection with no project code", () => {
    const markerDir = makeTempDir("u3i8-trust-")
    const marker = join(markerDir, "imported")
    const repo = makeRepo(`u3i8-${design}-trust`, {
      "atelier.ts": `import { writeFileSync } from "node:fs"\nwriteFileSync(${JSON.stringify(marker)}, "ran")\n${readExample(`${design}-latest.ts`)}`,
    })
    const clone = repo.clone("user")

    // Untrusted: actions refuses, show succeeds honestly without executing atelier.ts.
    expect(cli.exec(clone.dir, ["actions", ITEM_ID], { actor: IMPL, engine: design, json: true }).code).toBe(1)
    const showUntrusted = cli.exec<{ policy: { status: string; projectCodeExecuted: boolean; unavailableJudgments: string[] } }>(
      clone.dir,
      ["show", ITEM_ID],
      { engine: design, json: true },
    )
    expect(showUntrusted.code).toBe(0)
    expect(showUntrusted.json?.policy.status).toBe("untrusted")
    expect(showUntrusted.json?.policy.projectCodeExecuted).toBe(false)
    expect(showUntrusted.json?.policy.unavailableJudgments.length).toBeGreaterThan(0)
    expect(existsSync(marker)).toBe(false)

    // Trust once: normal execution works.
    expect(cli.exec(clone.dir, ["trust"], { json: true }).code).toBe(0)
    const trustedActions = cli.exec(clone.dir, ["actions", ITEM_ID], { actor: IMPL, engine: design, json: true })
    expect(trustedActions.code).toBe(0)
    expect(existsSync(marker)).toBe(true)

    // Revoke trust: no longer executes atelier.ts.
    rmSync(marker, { force: true })
    expect(cli.exec(clone.dir, ["trust", "--revoke"], { json: true }).code).toBe(0)
    expect(cli.exec(clone.dir, ["actions", ITEM_ID], { actor: IMPL, engine: design, json: true }).code).toBe(1)
    expect(existsSync(marker)).toBe(false)

    // --no-code works even when trusted.
    expect(cli.exec(clone.dir, ["trust"], { json: true }).code).toBe(0)
    const showNoCode = cli.exec<{ policy: { status: string; projectCodeExecuted: boolean } }>(
      clone.dir,
      ["show", ITEM_ID, "--no-code"],
      { engine: design, json: true },
    )
    expect(showNoCode.code).toBe(0)
    expect(showNoCode.json?.policy.status).toBe("skipped")
    expect(showNoCode.json?.policy.projectCodeExecuted).toBe(false)
    expect(existsSync(marker)).toBe(false)

    // Local-only repo without remote or atelier.base is unanchored until `trust` anchors it.
    const localDir = makeTempDir("u3i8-unanchored-")
    gitText(localDir, ["init", "-q", "-b", "master"])
    gitText(localDir, ["config", "user.name", "Local"])
    gitText(localDir, ["config", "user.email", "local@atelier.invalid"])
    const writeSyncFile = (rel: string, content: string) => {
      const abs = join(localDir, rel)
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, content, "utf8")
    }
    writeSyncFile(TRIAL_CONFIG_PATH, serializeYaml({ slug: "local-only" }))
    writeSyncFile(
      itemYamlPath(ITEM_ID),
      serializeYaml({ id: ITEM_ID, kind: "change", stage: "open", title: "Local item", goal: "Test anchoring" }),
    )
    writeSyncFile("atelier.ts", readExample(`${design}-latest.ts`))
    gitText(localDir, ["add", "."])
    gitText(localDir, ["commit", "-q", "-m", "init"])

    const unanchored = cli.exec<{ policy: { status: string } }>(localDir, ["actions", ITEM_ID], {
      actor: IMPL,
      engine: design,
      env: { ATELIER_TRUST_WORKFLOW: "1" },
      json: true,
    })
    expect(unanchored.code).toBe(1)
    expect(unanchored.json?.policy.status).toBe("unanchored")

    // Regression (1-goo8.1): `show --at HEAD` on an unanchored repo must not bypass base anchoring.
    const unanchoredShowAt = cli.exec<{ policy: { status: string; projectCodeExecuted: boolean } }>(
      localDir,
      ["show", ITEM_ID, "--at", "HEAD"],
      { engine: design, env: { ATELIER_TRUST_WORKFLOW: "1" }, json: true },
    )
    expect(unanchoredShowAt.code).toBe(0)
    expect(unanchoredShowAt.json?.policy.status).toBe("unanchored")
    expect(unanchoredShowAt.json?.policy.projectCodeExecuted).toBe(false)

    // `atelier-trial trust` anchors atelier.base and enables trusted execution.
    expect(cli.exec(localDir, ["trust"], { json: true }).code).toBe(0)
    expect(cli.exec(localDir, ["actions", ITEM_ID], { actor: IMPL, engine: design, json: true }).code).toBe(0)
  })
})

describe("architectural boundary contrast: custom extra stage", () => {
  test("programmable workflow expresses a custom security_review stage and signoff action; fixed lifecycle refuses the unknown action", () => {
    const customWorkflow = `import { workflow } from "@atelier/workflow"
export default workflow({
  name: "two-stage-review",
  kind: "change",
  initialStage: "in_review",
  terminalStages: ["done"],
  actions: {
    signoff: {
      description: "Record security signoff before approval.",
      from: "in_review",
      to: "security_approved",
      git: "commit-branch",
      by: (ctx) => (ctx.actor.startsWith("sec:") ? [] : ["only sec:* actors may sign off."]),
      apply: (ctx) => ({
        item: { stage: "security_approved", fields: { ...(ctx.item.fields ?? {}), securitySignoffBy: ctx.actor } },
        commitMessage: "security signoff " + ctx.item.id,
      }),
    },
  },
})
`
    const progRepo = TrialRepo.create("u3i8-custom-stage-prog", {
      [itemYamlPath(ITEM_ID)]: serializeYaml({
        id: ITEM_ID,
        kind: "change",
        stage: "in_review",
        title: "Touch auth token verifier",
        goal: "Require security signoff stage.",
      }),
      "atelier.ts": customWorkflow,
    })
    repos.push(progRepo)
    const pClone = progRepo.clone("sec")
    cli.exec(pClone.dir, ["trust"], { json: true })
    const progSignoff = cli.exec<{ toStage: string }>(pClone.dir, ["act", ITEM_ID, "signoff"], {
      actor: "sec:alice",
      json: true,
    })
    expect(progSignoff.code).toBe(0)
    expect(progSignoff.json?.toStage).toBe("security_approved")

    // Fixed lifecycle cannot add a `signoff` action or `security_approved` stage.
    const fixedRepo = TrialRepo.create("u3i8-custom-stage-fixed", {
      [itemYamlPath(ITEM_ID)]: serializeYaml({
        id: ITEM_ID,
        kind: "change",
        stage: "in_review",
        title: "Touch auth token verifier",
        goal: "Require security signoff stage.",
      }),
      "atelier.ts": readExample("fixed-latest.ts"),
    })
    repos.push(fixedRepo)
    const fClone = fixedRepo.clone("sec")
    cli.exec(fClone.dir, ["trust"], { json: true })
    const fixedSignoff = cli.exec<{ reasons: string[] }>(fClone.dir, ["act", ITEM_ID, "signoff"], {
      actor: "sec:alice",
      engine: "fixed",
      json: true,
    })
    expect(fixedSignoff.code).toBe(1)
    expect(fixedSignoff.json?.reasons[0]).toContain('unknown action "signoff"')
  })
})

describe("single-command trial runner end-to-end", () => {
  test("runU3i8Trial() passes every typecheck and every variant across both designs", () => {
    const report = runU3i8Trial()
    expect(report.typechecks.every((t) => t.ok)).toBe(true)
    expect(report.variants.length).toBe(12)
    for (const v of report.variants) {
      expect({ design: v.design, variant: v.variant, passed: v.passed }).toEqual({
        design: v.design,
        variant: v.variant,
        passed: true,
      })
    }
  }, 60_000)
})
