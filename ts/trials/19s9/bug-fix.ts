// Done-when #1 trial: land a bug record with its fix in the same squashed
// changeset, showing a real failing regression test before the fix, the same
// test passing afterward, and Git-only recovery & content verification of the
// reviewed revision from a fresh clone after squash and remote branch deletion.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { StepTrace, VariantOutcome } from "../runner/contract.ts"
import type { CompiledTrialCli } from "../runner/cli-harness.ts"
import { type TrialCheckout, TrialRepo } from "../runner/git-fixture.ts"
import type { DesignKind } from "../runtime/loader.ts"
import { itemYamlPath, serializeYaml } from "../runtime/records.ts"

const EXAMPLES_DIR = join(import.meta.dir, "examples")
const readExample = (rel: string) => readFileSync(join(EXAMPLES_DIR, rel), "utf8")

const BUGGY_WINDOW_TS = `export interface Window {
  readonly start: number
  readonly end: number
}

// Bug: uses strict \`<\` instead of \`<=\`, failing to merge adjacent touching
// windows such as [1, 3] and [3, 5].
export function mergeWindows(windows: readonly Window[]): Window[] {
  if (windows.length === 0) return []
  const sorted = [...windows].sort((a, b) => a.start - b.start || a.end - b.end)
  const merged: Window[] = [{ ...sorted[0]! }]
  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i]!
    const prev = merged[merged.length - 1]!
    if (next.start < prev.end) {
      merged[merged.length - 1] = { start: prev.start, end: Math.max(prev.end, next.end) }
    } else {
      merged.push({ ...next })
    }
  }
  return merged
}
`

const FIXED_WINDOW_TS = `export interface Window {
  readonly start: number
  readonly end: number
}

export function mergeWindows(windows: readonly Window[]): Window[] {
  if (windows.length === 0) return []
  const sorted = [...windows].sort((a, b) => a.start - b.start || a.end - b.end)
  const merged: Window[] = [{ ...sorted[0]! }]
  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i]!
    const prev = merged[merged.length - 1]!
    if (next.start <= prev.end) {
      merged[merged.length - 1] = { start: prev.start, end: Math.max(prev.end, next.end) }
    } else {
      merged.push({ ...next })
    }
  }
  return merged
}
`

const REGRESSION_TEST_TS = `import { expect, test } from "bun:test"
import { mergeWindows } from "../src/window.ts"

test("mergeWindows coalesces adjacent touching windows without leaving a seam", () => {
  expect(
    mergeWindows([
      { start: 1, end: 3 },
      { start: 3, end: 5 },
      { start: 6, end: 8 },
    ]),
  ).toEqual([
    { start: 1, end: 5 },
    { start: 6, end: 8 },
  ])
})
`

function runBunTest(cwd: string, testPath: string): { readonly ok: boolean; readonly code: number; readonly output: string } {
  const proc = Bun.spawnSync([process.execPath, "test", testPath], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  })
  const output = [proc.stdout.toString().trim(), proc.stderr.toString().trim()].filter(Boolean).join("\n")
  return { ok: proc.exitCode === 0, code: proc.exitCode ?? 1, output }
}

export interface ReviewedContentVerification {
  readonly ok: boolean
  readonly errors: readonly string[]
  readonly baseCommit: string
  readonly baseCommitReachable: boolean
  readonly patchFile: string
  readonly persistedPatch: string
  readonly reviewedCodePaths: readonly string[]
  readonly patchMatchesSquashDiff: boolean
  readonly blobsMatched: boolean
  readonly reconstructedBlobsMatched: boolean
}

/**
 * Verifies from ordinary Git history alone (in a fresh clone after squash and
 * remote branch deletion) that the landed squash commit matches the exact code
 * content inspected by the approving reviewer:
 *   1. The recorded `baseCommit` is reachable in the fresh clone.
 *   2. The persisted review `.patch` file exists in the squash commit and
 *      matches `git diff --full-index --binary <baseCommit>..<squashCommit> -- <codePaths>`
 *      byte-for-byte.
 *   3. Every changed non-`.atelier/` path in the squash commit matches the exact
 *      reviewed `codeBlobs` OID map recorded in the approving review YAML.
 *   4. Applying the persisted `.patch` onto `baseCommit` in a clean worktree
 *      reconstructs the exact reviewed blob OIDs.
 */
export function verifyReviewedContentAfterSquash(
  checkout: TrialCheckout,
  itemId: string,
  squashCommit: string,
): ReviewedContentVerification {
  const errors: string[] = []
  const rawItemRes = checkout.git("show", `${squashCommit}:${itemYamlPath(itemId)}`)
  if (!rawItemRes.ok) {
    return {
      ok: false,
      errors: [`Item YAML ${itemYamlPath(itemId)} missing at ${squashCommit}.`],
      baseCommit: "",
      baseCommitReachable: false,
      patchFile: "",
      persistedPatch: "",
      reviewedCodePaths: [],
      patchMatchesSquashDiff: false,
      blobsMatched: false,
      reconstructedBlobsMatched: false,
    }
  }
  const parsedItem = Bun.YAML.parse(rawItemRes.stdout) as {
    reviewedCommit?: string
    reviews?: Array<{ file?: string; verdict?: string }>
  }
  const approvingPointers = (parsedItem.reviews ?? []).filter((r) => r.verdict === "approve")
  const reviewFile = approvingPointers.at(-1)?.file ?? parsedItem.reviews?.at(-1)?.file ?? ""
  if (!reviewFile) {
    return {
      ok: false,
      errors: [`Item ${itemId} has no recorded review sidecar file at ${squashCommit}.`],
      baseCommit: "",
      baseCommitReachable: false,
      patchFile: "",
      persistedPatch: "",
      reviewedCodePaths: [],
      patchMatchesSquashDiff: false,
      blobsMatched: false,
      reconstructedBlobsMatched: false,
    }
  }

  const rawReviewRes = checkout.git("show", `${squashCommit}:${reviewFile}`)
  if (!rawReviewRes.ok) {
    return {
      ok: false,
      errors: [`Review sidecar ${reviewFile} missing at ${squashCommit}.`],
      baseCommit: "",
      baseCommitReachable: false,
      patchFile: "",
      persistedPatch: "",
      reviewedCodePaths: [],
      patchMatchesSquashDiff: false,
      blobsMatched: false,
      reconstructedBlobsMatched: false,
    }
  }
  const parsedReview = Bun.YAML.parse(rawReviewRes.stdout) as {
    baseCommit?: string
    codeBlobs?: Record<string, string | null>
    patchFile?: string
  }

  const baseCommit = typeof parsedReview.baseCommit === "string" ? parsedReview.baseCommit : ""
  const patchFile = typeof parsedReview.patchFile === "string" ? parsedReview.patchFile : ""
  const codeBlobs =
    parsedReview.codeBlobs && typeof parsedReview.codeBlobs === "object" && !Array.isArray(parsedReview.codeBlobs)
      ? parsedReview.codeBlobs
      : undefined

  const baseCommitReachable = Boolean(baseCommit) && checkout.git("cat-file", "-e", `${baseCommit}^{commit}`).ok
  if (!baseCommitReachable) {
    errors.push(`Recorded baseCommit ${baseCommit || "(missing)"} is not reachable in fresh clone.`)
  }

  let persistedPatch = ""
  if (!patchFile) {
    errors.push(`Review sidecar ${reviewFile} is missing patchFile.`)
  } else {
    const patchRes = checkout.git("show", `${squashCommit}:${patchFile}`)
    if (!patchRes.ok || patchRes.stdout.length === 0) {
      errors.push(`Persisted reviewed patch ${patchFile} is missing or empty at ${squashCommit}.`)
    } else {
      persistedPatch = patchRes.stdout
    }
  }

  const actualChangedCodePaths = checkout
    .gitText("diff-tree", "--no-commit-id", "--name-only", "-r", squashCommit)
    .split("\n")
    .map((s) => s.trim())
    .filter((p) => p.length > 0 && !p.startsWith(".atelier/"))
    .sort()

  const reviewedCodePaths = codeBlobs ? Object.keys(codeBlobs).sort() : []
  let blobsMatched = false
  if (!codeBlobs || reviewedCodePaths.length === 0) {
    errors.push(`Review sidecar ${reviewFile} is missing codeBlobs.`)
  } else {
    const pathSetMatches =
      actualChangedCodePaths.length === reviewedCodePaths.length &&
      actualChangedCodePaths.every((p, idx) => p === reviewedCodePaths[idx])
    if (!pathSetMatches) {
      errors.push(
        `Changed code paths in squash commit [${actualChangedCodePaths.join(", ")}] do not match reviewed codeBlobs [${reviewedCodePaths.join(", ")}].`,
      )
    }
    let allBlobsMatch = pathSetMatches
    for (const relPath of reviewedCodePaths) {
      const expected = codeBlobs[relPath]
      const actualRes = checkout.git("rev-parse", "--verify", "--quiet", `${squashCommit}:${relPath}`)
      const actual = actualRes.ok ? actualRes.stdout.trim() : null
      if (actual !== expected) {
        allBlobsMatch = false
        errors.push(`Blob mismatch for ${relPath}: reviewed=${expected}, squashed=${actual}.`)
      }
    }
    blobsMatched = allBlobsMatch
  }

  let patchMatchesSquashDiff = false
  if (baseCommitReachable && persistedPatch && reviewedCodePaths.length > 0) {
    const diffRes = checkout.git(
      "diff",
      "--full-index",
      "--binary",
      `${baseCommit}..${squashCommit}`,
      "--",
      ...reviewedCodePaths,
    )
    if (!diffRes.ok) {
      errors.push(`git diff ${baseCommit}..${squashCommit} failed: ${diffRes.stderr.trim()}`)
    } else if (diffRes.stdout !== persistedPatch) {
      errors.push(`Persisted patch ${patchFile} does not match git diff ${baseCommit}..${squashCommit}.`)
    } else {
      patchMatchesSquashDiff = true
    }
  }

  let reconstructedBlobsMatched = false
  if (baseCommitReachable && persistedPatch && codeBlobs && reviewedCodePaths.length > 0) {
    const worktreeDir = mkdtempSync(join(tmpdir(), "atelier-19s9-verify-"))
    const patchTmpPath = join(worktreeDir, ".review.patch")
    const wtCheckout = join(worktreeDir, "tree")
    try {
      const addWt = checkout.git("worktree", "add", "--detach", "-q", wtCheckout, baseCommit)
      if (!addWt.ok) {
        errors.push(`Failed to detach baseCommit ${baseCommit}: ${addWt.stderr.trim()}`)
      } else {
        writeFileSync(patchTmpPath, persistedPatch, "utf8")
        const applyRes = Bun.spawnSync(["git", "apply", "--index", patchTmpPath], {
          cwd: wtCheckout,
          stdout: "pipe",
          stderr: "pipe",
        })
        if (applyRes.exitCode !== 0) {
          errors.push(`git apply of ${patchFile} onto ${baseCommit} failed: ${applyRes.stderr.toString().trim()}`)
        } else {
          let allRecMatch = true
          for (const relPath of reviewedCodePaths) {
            const expected = codeBlobs[relPath]
            const stagedRes = Bun.spawnSync(["git", "rev-parse", "--verify", "--quiet", `:${relPath}`], {
              cwd: wtCheckout,
              stdout: "pipe",
              stderr: "pipe",
            })
            const actual = stagedRes.exitCode === 0 ? stagedRes.stdout.toString().trim() : null
            if (actual !== expected) {
              allRecMatch = false
              errors.push(`Reconstructed blob mismatch for ${relPath}: reviewed=${expected}, reconstructed=${actual}.`)
            }
          }
          reconstructedBlobsMatched = allRecMatch
        }
      }
    } finally {
      checkout.git("worktree", "remove", "--force", wtCheckout)
      rmSync(worktreeDir, { recursive: true, force: true })
    }
  }

  return {
    ok:
      errors.length === 0 &&
      baseCommitReachable &&
      patchMatchesSquashDiff &&
      blobsMatched &&
      reconstructedBlobsMatched,
    errors,
    baseCommit,
    baseCommitReachable,
    patchFile,
    persistedPatch,
    reviewedCodePaths,
    patchMatchesSquashDiff,
    blobsMatched,
    reconstructedBlobsMatched,
  }
}

export interface BugFixRecoveryDetails {
  readonly design: DesignKind
  readonly itemId: string
  readonly reproCommand: string
  readonly beforeFixExitCode: number
  readonly beforeFixOutput: string
  readonly afterFixExitCode: number
  readonly afterFixOutput: string
  readonly reviewedCommit: string
  readonly squashCommit: string
  readonly remoteBranchDeleted: boolean
  readonly gitOnlyRecovered: {
    readonly squashCommitFromLog: string
    readonly filesInSameChangeset: readonly string[]
    readonly bugSymptom: string
    readonly reviewedCommit: string
    readonly reviewedBaseCommit: string
    readonly reviewPatchFile: string
    readonly reviewer: string
    readonly acceptanceRationale: string
    readonly fixDiffIncludesLeq: boolean
    readonly reviewedContentVerifiedFromGit: boolean
    readonly patchMatchesSquashDiff: boolean
    readonly blobsMatched: boolean
    readonly reconstructedBlobsMatched: boolean
    readonly unSquashedCommitObjectReachableAfterSquash: boolean
  }
}

export function runBugFixTrial(
  cli: CompiledTrialCli,
  design: DesignKind,
): { readonly outcome: VariantOutcome; readonly details: BugFixRecoveryDetails } {
  const ITEM_ID = "bug-01"
  const IMPL = "agent:impl"
  const REV = "agent:rev"
  const REPRO_CMD = "bun test test/window.test.ts"

  const repo = TrialRepo.create(`19s9-bug-${design}`, {
    "atelier.ts": readExample(`${design}-derived.ts`),
    "rules/blockers.ts": readExample("rules/blockers.ts"),
    "src/window.ts": BUGGY_WINDOW_TS,
  })
  repo.enableProtectedBaseHook()

  const steps: StepTrace[] = []
  const refusals: { action: string; actor: string; reasons: readonly string[] }[] = []
  let cliCalls = 0
  let recordWrites = 0
  let merges = 0
  let policySource = ""
  let importedFiles: readonly string[] = []

  try {
    const impl = repo.clone("impl")
    const reviewer = repo.clone("reviewer")
    cli.exec(impl.dir, ["trust"], { json: true })
    cli.exec(reviewer.dir, ["trust"], { json: true })
    cliCalls += 2

    // 1. Start bug branch with the bug record + failing regression test BEFORE applying the fix.
    impl.gitText("checkout", "-q", "-b", ITEM_ID, "origin/master")
    impl.commit(
      {
        [itemYamlPath(ITEM_ID)]: serializeYaml({
          id: ITEM_ID,
          kind: "bug",
          stage: "building",
          title: "Coalesce adjacent touching windows in mergeWindows",
          goal: "Merge adjacent windows where next.start === prev.end and prevent regression.",
          implementer: IMPL,
          implementers: [IMPL],
          fields: {
            symptom: "mergeWindows([{1,3}, {3,5}]) returned two separate windows instead of [{1,5}].",
            reproCommand: REPRO_CMD,
          },
        }),
        "test/window.test.ts": REGRESSION_TEST_TS,
      },
      "Record bug-01 and add failing regression test",
    )
    recordWrites++

    const beforeFix = runBunTest(impl.dir, "test/window.test.ts")
    const beforeFixFailedOnRegression =
      !beforeFix.ok && beforeFix.output.includes("mergeWindows coalesces adjacent touching windows")
    steps.push({
      actor: IMPL,
      checkout: "impl",
      command: `${REPRO_CMD} (before fix)`,
      ok: beforeFixFailedOnRegression,
      summary: `reproduced boundary test failure as expected (exit=${beforeFix.code})`,
    })

    // 2. Apply the fix and re-run the exact same regression test.
    impl.commit({ "src/window.ts": FIXED_WINDOW_TS }, "Fix off-by-one boundary check in mergeWindows")
    const afterFix = runBunTest(impl.dir, "test/window.test.ts")
    const afterFixPassedOnRegression =
      afterFix.ok && afterFix.output.includes("mergeWindows coalesces adjacent touching windows")
    steps.push({
      actor: IMPL,
      checkout: "impl",
      command: `${REPRO_CMD} (after fix)`,
      ok: afterFixPassedOnRegression,
      summary: `regression test passed (exit=${afterFix.code})`,
    })

    // 3. Submit and push.
    const submit = cli.exec<{ ok?: boolean; toStage?: string }>(
      impl.dir,
      [
        "act",
        ITEM_ID,
        "submit",
        "--input",
        JSON.stringify({
          summary: "Fixed next.start <= prev.end boundary check in src/window.ts; regression test failed before fix and passes after.",
        }),
      ],
      { actor: IMPL, engine: design, json: true },
    )
    cliCalls++
    if (submit.code === 0) recordWrites++
    const pushImpl = impl.push(ITEM_ID)
    steps.push({
      actor: IMPL,
      checkout: "impl",
      command: `act ${ITEM_ID} submit && push ${ITEM_ID}`,
      ok: submit.code === 0 && pushImpl.ok,
      summary: `stage -> ${submit.json?.toStage}`,
    })

    // 4. Independent reviewer fetches in a second checkout, runs regression test, approves exact commit.
    reviewer.fetch()
    const actions = cli.exec<{
      change: { headCommit: string }
      policy: { source: string; importedFiles: string[] }
      actions: Array<{ action: string; allowed: boolean }>
    }>(reviewer.dir, ["actions", ITEM_ID], { actor: REV, engine: design, json: true })
    cliCalls++
    policySource = actions.json?.policy.source ?? ""
    importedFiles = actions.json?.policy.importedFiles ?? []
    const reviewedCommit = actions.json?.change.headCommit ?? ""

    reviewer.gitText("checkout", "-q", "-b", ITEM_ID, `origin/${ITEM_ID}`)
    const revTest = runBunTest(reviewer.dir, "test/window.test.ts")
    const rationale =
      "Reproduced boundary condition and confirmed test/window.test.ts passes on the submitted commit; change is minimal and scoped to next.start <= prev.end."
    const review = cli.exec<{ ok?: boolean; commit?: string; toStage?: string }>(
      reviewer.dir,
      [
        "act",
        ITEM_ID,
        "review",
        "--input",
        JSON.stringify({
          commit: reviewedCommit,
          verdict: "approve",
          checked: [
            `Ran \`${REPRO_CMD}\` -> exit ${revTest.code}`,
            "Inspected diff on src/window.ts and test/window.test.ts",
          ],
          rationale,
          omissions: ["none"],
        }),
      ],
      { actor: REV, engine: design, json: true },
    )
    cliCalls++
    if (review.code === 0) recordWrites++
    const pushRev = reviewer.push(ITEM_ID)
    steps.push({
      actor: REV,
      checkout: "reviewer",
      command: `act ${ITEM_ID} review (approve) && push ${ITEM_ID}`,
      ok: review.code === 0 && pushRev.ok,
      summary: `approved ${reviewedCommit.slice(0, 12)} -> ${review.json?.toStage}`,
    })

    // 5. Squash-merge onto master (landing bug record, review sidecar + patch, regression test,
    //    and fix together), push master under simulated protected-base hook, and delete origin/bug-01.
    const merge = cli.exec<{ ok?: boolean; commit?: string; toStage?: string }>(
      reviewer.dir,
      ["act", ITEM_ID, "merge", "--squash"],
      { actor: REV, engine: design, json: true },
    )
    cliCalls++
    if (merge.code === 0) {
      recordWrites++
      merges++
    }
    const squashCommit = merge.json?.commit ?? ""
    const pushMaster = reviewer.push("master")
    const delBranch = reviewer.deleteRemoteBranch(ITEM_ID)
    steps.push({
      actor: REV,
      checkout: "reviewer",
      command: `act ${ITEM_ID} merge --squash && push master && delete origin/${ITEM_ID}`,
      ok: merge.code === 0 && pushMaster.ok && delBranch.ok,
      summary: `squash=${squashCommit.slice(0, 12)}, remoteBranchDeleted=${delBranch.ok}`,
    })

    // 6. Fresh clone with ZERO feature branches and ZERO private refs (`--no-local` prevents
    //    local object-store hardlinking so only reachable remote objects are transferred).
    const fresh = repo.clone("fresh", { noLocal: true })
    const remoteBranches = fresh.gitText("branch", "-r")
    const remoteBranchDeleted = !remoteBranches.includes(`origin/${ITEM_ID}`)

    const logCommit = fresh.gitText("log", "-n", "1", "--format=%H", "--", itemYamlPath(ITEM_ID))
    const filesInSameChangeset = fresh
      .gitText("diff-tree", "--no-commit-id", "--name-only", "-r", logCommit)
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
      .sort()
    const rawItemYaml = fresh.gitText("show", `${logCommit}:${itemYamlPath(ITEM_ID)}`)
    const parsedItem = Bun.YAML.parse(rawItemYaml) as {
      stage?: string
      reviewedCommit?: string
      fields?: { symptom?: string }
      reviews?: Array<{ file?: string; reviewer?: string }>
    }
    const reviewFile = parsedItem.reviews?.[0]?.file ?? ""
    const rawReviewYaml = reviewFile ? fresh.gitText("show", `${logCommit}:${reviewFile}`) : ""
    const parsedReview = (rawReviewYaml ? Bun.YAML.parse(rawReviewYaml) : {}) as {
      commit?: string
      reviewer?: string
      rationale?: string
    }

    // Verify the actual reviewed code content (baseCommit + persisted patch + exact blob OIDs +
    // patch reconstruction onto baseCommit) from ordinary Git history alone!
    const verification = verifyReviewedContentAfterSquash(fresh, ITEM_ID, logCommit)
    const fixDiffIncludesLeq =
      verification.persistedPatch.includes("-    if (next.start < prev.end) {") &&
      verification.persistedPatch.includes("+    if (next.start <= prev.end) {") &&
      verification.persistedPatch.includes("test/window.test.ts")
    const unSquashedCommitObjectReachableAfterSquash = fresh.git("cat-file", "-e", `${reviewedCommit}^{commit}`).ok

    // Also verify no-code CLI read on the fresh untrusted clone.
    const showNoCode = cli.exec<{
      item: { stage: string; reviewedCommit?: string }
      reviews: Array<{
        commit: string
        baseCommit?: string
        patchFile?: string
        codeBlobs?: Record<string, string | null>
        reviewer: string
        verdict: string
        rationale: string
      }>
      policy: { status: string; projectCodeExecuted: boolean; unavailableJudgments?: string[] }
    }>(fresh.dir, ["show", ITEM_ID, "--no-code"], { engine: design, json: true })
    cliCalls++

    const passed =
      beforeFixFailedOnRegression &&
      afterFixPassedOnRegression &&
      revTest.ok &&
      submit.code === 0 &&
      pushImpl.ok &&
      review.code === 0 &&
      pushRev.ok &&
      merge.code === 0 &&
      pushMaster.ok &&
      delBranch.ok &&
      remoteBranchDeleted &&
      logCommit === squashCommit &&
      filesInSameChangeset.includes(itemYamlPath(ITEM_ID)) &&
      filesInSameChangeset.includes("src/window.ts") &&
      filesInSameChangeset.includes("test/window.test.ts") &&
      filesInSameChangeset.includes(reviewFile) &&
      filesInSameChangeset.includes(verification.patchFile) &&
      parsedItem.stage === "done" &&
      parsedItem.reviewedCommit === reviewedCommit &&
      parsedReview.commit === reviewedCommit &&
      parsedReview.reviewer === REV &&
      parsedReview.rationale === rationale &&
      fixDiffIncludesLeq &&
      verification.ok &&
      showNoCode.code === 0 &&
      showNoCode.json?.policy.projectCodeExecuted === false &&
      showNoCode.json?.reviews[0]?.patchFile === verification.patchFile

    steps.push({
      actor: "git",
      checkout: "fresh",
      command: `git log/show/diff/apply ${logCommit.slice(0, 12)} (Git-only after squash)`,
      ok: passed,
      summary: `verified reviewed content from Git alone (patchMatchesSquash=${verification.patchMatchesSquashDiff}, blobsMatched=${verification.blobsMatched}, reconstructed=${verification.reconstructedBlobsMatched})`,
      ...(verification.errors.length ? { reasons: verification.errors } : {}),
    })

    return {
      outcome: {
        design,
        variant: "bug-fix-squash-recovery",
        passed,
        policySource,
        importedFiles,
        steps,
        independentRead: {
          checkout: "fresh",
          stage: showNoCode.json?.item.stage ?? "",
          reviewedCommit: showNoCode.json?.item.reviewedCommit,
          reviewer: showNoCode.json?.reviews[0]?.reviewer,
          verdict: showNoCode.json?.reviews[0]?.verdict,
          rationale: showNoCode.json?.reviews[0]?.rationale,
          policyStatus: showNoCode.json?.policy.status ?? "",
          projectCodeExecuted: showNoCode.json?.policy.projectCodeExecuted ?? true,
          unavailableJudgments: showNoCode.json?.policy.unavailableJudgments,
        },
        refusals,
        metrics: {
          recordWrites,
          merges,
          conflicts: 0,
          cliCalls,
          refusals: refusals.length,
          humanInterruptions: 0,
        },
      },
      details: {
        design,
        itemId: ITEM_ID,
        reproCommand: REPRO_CMD,
        beforeFixExitCode: beforeFix.code,
        beforeFixOutput: beforeFix.output,
        afterFixExitCode: afterFix.code,
        afterFixOutput: afterFix.output,
        reviewedCommit,
        squashCommit,
        remoteBranchDeleted,
        gitOnlyRecovered: {
          squashCommitFromLog: logCommit,
          filesInSameChangeset,
          bugSymptom: parsedItem.fields?.symptom ?? "",
          reviewedCommit: parsedReview.commit ?? "",
          reviewedBaseCommit: verification.baseCommit,
          reviewPatchFile: verification.patchFile,
          reviewer: parsedReview.reviewer ?? "",
          acceptanceRationale: parsedReview.rationale ?? "",
          fixDiffIncludesLeq,
          reviewedContentVerifiedFromGit: verification.ok,
          patchMatchesSquashDiff: verification.patchMatchesSquashDiff,
          blobsMatched: verification.blobsMatched,
          reconstructedBlobsMatched: verification.reconstructedBlobsMatched,
          unSquashedCommitObjectReachableAfterSquash,
        },
      },
    }
  } finally {
    repo.dispose()
  }
}
