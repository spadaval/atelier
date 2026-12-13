// Done-when #3 trial + deferred finding atelier-u3i8/1-goo8.4:
//   3A. Competing claims from disconnected clones (winner + explicit recovery rule + force-push refusal)
//   3B. Refusal after a post-approval edit (stale approval on BOTH engines, addressing 1-goo8.4),
//       re-submit, requested revision (changes_requested), fix, re-review, squash merge, and
//       fresh-clone recovery & content verification of all review rounds without private refs
//   3C. One delivery contributing to multiple items with distinct results (using the fair single-merge
//       batched fallback for fixed) + post-delivery asset fitness (executing & publishing reverification,
//       detecting D3 from another checkout and while an open decision branch holds an older asset copy,
//       and verifying historical --at reads remain pinned).
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { ActionOffer } from "../engines/types.ts"
import type { StepTrace, VariantOutcome } from "../runner/contract.ts"
import type { CompiledTrialCli } from "../runner/cli-harness.ts"
import { TrialRepo } from "../runner/git-fixture.ts"
import type { DesignKind } from "../runtime/loader.ts"
import { itemYamlPath, serializeYaml } from "../runtime/records.ts"
import { verifyReviewedContentAfterSquash } from "./bug-fix.ts"

const EXAMPLES_DIR = join(import.meta.dir, "examples")
const readExample = (rel: string) => readFileSync(join(EXAMPLES_DIR, rel), "utf8")

export interface DeliveryTrialSummary {
  readonly design: DesignKind
  readonly competingClaimWinner: string
  readonly loserPushRefused: boolean
  readonly loserForcePushRefused: boolean
  readonly loserDivergenceRefusedAct: boolean
  readonly loserRecoveredCleanly: boolean
  readonly staleApprovalMergeRefused: boolean
  readonly staleApprovalRefusalReason: string
  readonly rewrittenHistoryMergeRefused: boolean
  readonly requestedRevisionRecorded: boolean
  readonly squashRecoveredRounds: number
  readonly squashReviewedContentVerified: boolean
  readonly groupedDeliverySingleCommit: boolean
  readonly groupedDeliveryD1Merges: number
  readonly groupedDeliveryActionSupported: boolean
  readonly groupedDeliveryManualPreMergeCommit: boolean
  readonly groupedDeliveryMissingActions: readonly string[]
  readonly groupedDeliveryExtraManualSteps: readonly string[]
  readonly assetDriftSurfacedOnDoneItem: boolean
  readonly assetReverifyPublishedAndDetectedD3: boolean
  readonly assetDriftDetectedWithOpenDecisionBranch: boolean
}

export function runDeliveryTrials(
  cli: CompiledTrialCli,
  design: DesignKind,
): { readonly outcomes: readonly VariantOutcome[]; readonly summary: DeliveryTrialSummary } {
  const outcomes: VariantOutcome[] = []

  // =========================================================================
  // 3A. Competing claims from disconnected clones
  // =========================================================================
  let competingClaimWinner = ""
  let loserPushRefused = false
  let loserForcePushRefused = false
  let loserDivergenceRefusedAct = false
  let loserRecoveredCleanly = false

  {
    const ITEM_ID = "deliv-claim"
    const repo = TrialRepo.create(`19s9-claim-${design}`, {
      "atelier.ts": readExample(`${design}-derived.ts`),
      "rules/blockers.ts": readExample("rules/blockers.ts"),
      [itemYamlPath(ITEM_ID)]: serializeYaml({
        id: ITEM_ID,
        kind: "change",
        stage: "open",
        title: "Add connection timeout guard",
        goal: "Guard network calls with an explicit timeout.",
      }),
    })
    repo.enableProtectedBaseHook()
    const steps: StepTrace[] = []
    const refusals: { action: string; actor: string; reasons: readonly string[] }[] = []
    let cliCalls = 0
    let recordWrites = 0

    try {
      const implA = repo.clone("impl-a")
      const implB = repo.clone("impl-b")
      cli.exec(implA.dir, ["trust"], { json: true })
      cli.exec(implB.dir, ["trust"], { json: true })
      cliCalls += 2

      // Both claim offline from the same origin/master.
      const claimA = cli.exec<{ ok?: boolean }>(implA.dir, ["act", ITEM_ID, "claim"], {
        actor: "agent:impl-a",
        engine: design,
        json: true,
      })
      const claimB = cli.exec<{ ok?: boolean }>(implB.dir, ["act", ITEM_ID, "claim"], {
        actor: "agent:impl-b",
        engine: design,
        json: true,
      })
      cliCalls += 2
      if (claimA.code === 0) recordWrites++
      if (claimB.code === 0) recordWrites++

      // implA pushes first -> winner!
      const pushA = implA.push(ITEM_ID)
      // implB pushes second -> rejected specifically as non-fast-forward / fetch first.
      const pushB = implB.push(ITEM_ID)
      loserPushRefused =
        !pushB.ok &&
        (pushB.stderr.includes("fetch first") ||
          pushB.stderr.includes("non-fast-forward") ||
          pushB.stderr.includes("[rejected]"))
      // implB tries force-push -> rejected by simulated protected-branch pre-receive hook!
      const forcePushB = implB.push(ITEM_ID, ["--force"])
      loserForcePushRefused =
        !forcePushB.ok &&
        forcePushB.stderr.includes("protected-branch") &&
        forcePushB.stderr.includes("non-fast-forward")

      steps.push({
        actor: "agent:impl-a",
        checkout: "impl-a",
        command: `act ${ITEM_ID} claim && push ${ITEM_ID}`,
        ok: claimA.code === 0 && pushA.ok,
        summary: "winner: first remote branch ref created on origin",
      })
      steps.push({
        actor: "agent:impl-b",
        checkout: "impl-b",
        command: `push ${ITEM_ID} (and --force)`,
        ok: loserPushRefused && loserForcePushRefused,
        summary: `normal push refused=${loserPushRefused}; force push refused=${loserForcePushRefused}`,
      })

      // implB fetches -> divergence detected explicitly; act refuses with winner & recovery command!
      implB.fetch()
      const showDiv = cli.exec<{
        item: { implementer?: string }
        located: { source: string }
        divergenceWarning?: string
      }>(implB.dir, ["show", ITEM_ID], { engine: design, json: true })
      cliCalls++
      competingClaimWinner = showDiv.json?.item.implementer ?? ""

      const submitDiv = cli.exec<{ refused?: boolean; reasons?: string[] }>(
        implB.dir,
        ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Trying from losing clone" })],
        { actor: "agent:impl-b", engine: design, json: true },
      )
      cliCalls++
      loserDivergenceRefusedAct =
        submitDiv.code === 1 &&
        submitDiv.json?.refused === true &&
        Boolean(
          submitDiv.json?.reasons?.some(
            (r) => r.includes("diverged") && r.includes("agent:impl-a") && r.includes(`git branch -D ${ITEM_ID}`),
          ),
        )
      if (submitDiv.code === 1) {
        refusals.push({ action: "submit", actor: "agent:impl-b", reasons: submitDiv.json?.reasons ?? [] })
      }
      steps.push({
        actor: "agent:impl-b",
        checkout: "impl-b",
        command: `act ${ITEM_ID} submit (while diverged)`,
        ok: loserDivergenceRefusedAct,
        summary: "refused with explicit winner & recovery command",
        reasons: submitDiv.json?.reasons,
      })

      // Recovery rule: loser drops local losing branch and checks out master.
      implB.gitText("checkout", "-q", "master")
      implB.gitText("branch", "-D", ITEM_ID)
      const actionsAfterRecovery = cli.exec<{
        located: { source: string }
        actions: ActionOffer[]
      }>(implB.dir, ["actions", ITEM_ID], { actor: "agent:impl-b", engine: design, json: true })
      cliCalls++
      const claimOffer = actionsAfterRecovery.json?.actions.find((a) => a.action === "claim")
      const submitOffer = actionsAfterRecovery.json?.actions.find((a) => a.action === "submit")
      loserRecoveredCleanly =
        actionsAfterRecovery.code === 0 &&
        actionsAfterRecovery.json?.located.source === "remote-branch" &&
        claimOffer?.allowed === false &&
        Boolean(claimOffer.reasons.some((r) => r.includes("stage is building"))) &&
        submitOffer?.allowed === false &&
        Boolean(submitOffer.reasons.some((r) => r.includes("agent:impl-a")))

      steps.push({
        actor: "agent:impl-b",
        checkout: "impl-b",
        command: `git checkout master && git branch -D ${ITEM_ID} && actions ${ITEM_ID}`,
        ok: loserRecoveredCleanly,
        summary: `cleanly follows winner ${competingClaimWinner}; claim & submit refused for loser`,
      })

      outcomes.push({
        design,
        variant: "delivery/competing-claims",
        passed:
          claimA.code === 0 &&
          claimB.code === 0 &&
          pushA.ok &&
          loserPushRefused &&
          loserForcePushRefused &&
          competingClaimWinner === "agent:impl-a" &&
          showDiv.json?.located.source === "diverged" &&
          loserDivergenceRefusedAct &&
          loserRecoveredCleanly,
        policySource: "accepted base master (atelier.ts)",
        importedFiles: ["atelier.ts", "rules/blockers.ts"],
        steps,
        refusals,
        metrics: {
          recordWrites,
          merges: 0,
          conflicts: 1,
          cliCalls,
          refusals: refusals.length,
          humanInterruptions: 0,
        },
      })
    } finally {
      repo.dispose()
    }
  }

  // =========================================================================
  // 3B. Stale approval refusal after an edit (fixes atelier-u3i8/1-goo8.4!),
  //     requested revision, fix, re-review, squash merge & fresh-clone recovery
  // =========================================================================
  let staleApprovalMergeRefused = false
  let staleApprovalRefusalReason = ""
  let rewrittenHistoryMergeRefused = false
  let requestedRevisionRecorded = false
  let squashRecoveredRounds = 0
  let squashReviewedContentVerified = false

  {
    const ITEM_ID = "deliv-stale"
    const IMPL = "agent:impl"
    const REV = "agent:rev"
    const repo = TrialRepo.create(`19s9-stale-${design}`, {
      "atelier.ts": readExample(`${design}-derived.ts`),
      "rules/blockers.ts": readExample("rules/blockers.ts"),
      "src/cache.ts": "export const TTL_MS = 1000\n",
      [itemYamlPath(ITEM_ID)]: serializeYaml({
        id: ITEM_ID,
        kind: "change",
        stage: "open",
        title: "Bound cache entry TTL",
        goal: "Clamp cache TTL to [100, 60000] ms.",
      }),
    })
    repo.enableProtectedBaseHook()
    const steps: StepTrace[] = []
    const refusals: { action: string; actor: string; reasons: readonly string[] }[] = []
    let cliCalls = 0
    let recordWrites = 0
    let merges = 0

    try {
      const impl = repo.clone("impl")
      const reviewer = repo.clone("reviewer")
      cli.exec(impl.dir, ["trust"], { json: true })
      cli.exec(reviewer.dir, ["trust"], { json: true })
      cliCalls += 2

      // Claim -> commit code -> submit -> push.
      const claimRes = cli.exec(impl.dir, ["act", ITEM_ID, "claim"], { actor: IMPL, engine: design, json: true })
      if (claimRes.code !== 0) throw new Error(`3B claim failed: ${claimRes.stderr || claimRes.stdout}`)
      recordWrites++
      impl.commit(
        { "src/cache.ts": "export const TTL_MS = 5000\nexport const clampTtl = (ms: number) => Math.min(60000, ms)\n" },
        "Add TTL upper clamp",
      )
      const sub1 = cli.exec(
        impl.dir,
        ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Initial TTL clamp." })],
        { actor: IMPL, engine: design, json: true },
      )
      if (sub1.code !== 0) throw new Error(`3B submit1 failed: ${sub1.stderr || sub1.stdout}`)
      recordWrites++
      cliCalls += 2
      if (!impl.push(ITEM_ID).ok) throw new Error("3B push submit1 failed")

      // Round 1: reviewer approves C1.
      reviewer.fetch()
      const a1 = cli.exec<{ change: { headCommit: string } }>(reviewer.dir, ["actions", ITEM_ID], {
        actor: REV,
        engine: design,
        json: true,
      })
      cliCalls++
      const c1 = a1.json!.change.headCommit
      const r1 = cli.exec(
        reviewer.dir,
        [
          "act",
          ITEM_ID,
          "review",
          "--input",
          JSON.stringify({
            commit: c1,
            verdict: "approve",
            checked: ["Read src/cache.ts"],
            rationale: "Upper TTL clamp looks clean.",
            omissions: ["none"],
          }),
        ],
        { actor: REV, engine: design, json: true },
      )
      cliCalls++
      if (r1.code !== 0) throw new Error(`3B review1 failed: ${r1.stderr || r1.stdout}`)
      recordWrites++
      if (!reviewer.push(ITEM_ID).ok) throw new Error("3B push review1 failed")

      // Before any post-approval edit, merge IS allowed (and submit is refused because approval is fresh).
      const freshActions = cli.exec<{ actions: ActionOffer[] }>(reviewer.dir, ["actions", ITEM_ID], {
        actor: IMPL,
        engine: design,
        json: true,
      })
      cliCalls++
      const mergeAllowedFresh = freshActions.json?.actions.find((a) => a.action === "merge")?.allowed === true
      const submitOfferFresh = freshActions.json?.actions.find((a) => a.action === "submit")
      const submitRefusedFresh =
        submitOfferFresh?.allowed === false &&
        Boolean(submitOfferFresh.reasons.some((r) => r.includes("submit-needed")))

      // Post-approval unreviewed edit C2 on src/cache.ts!
      impl.fetch()
      impl.gitText("checkout", "-q", ITEM_ID)
      impl.gitText("merge", "--ff-only", "-q", `origin/${ITEM_ID}`)
      impl.commit(
        { "src/cache.ts": "export const TTL_MS = -5\nexport const clampTtl = (ms: number) => Math.min(60000, ms)\n" },
        "Unreviewed post-approval tweak",
      )
      if (!impl.push(ITEM_ID).ok) throw new Error("3B push unreviewed tweak failed")

      // Verify deferred finding 1-goo8.4 is fixed on BOTH engines:
      // actions & act merge MUST refuse with approved-review-fresh naming src/cache.ts and c1!
      reviewer.fetch()
      const staleActions = cli.exec<{
        change: { codePathsSinceReview?: string[]; reviewedCommitIsAncestor?: boolean }
        actions: ActionOffer[]
      }>(reviewer.dir, ["actions", ITEM_ID], { actor: REV, engine: design, json: true })
      cliCalls++
      const staleMerge = cli.exec<{ refused?: boolean; reasons?: string[] }>(reviewer.dir, ["act", ITEM_ID, "merge"], {
        actor: REV,
        engine: design,
        json: true,
      })
      cliCalls++
      staleApprovalRefusalReason = staleMerge.json?.reasons?.find((r) => r.includes("approved-review-fresh")) ?? ""
      const staleMergeOffer = staleActions.json?.actions.find((a) => a.action === "merge")
      staleApprovalMergeRefused =
        staleMerge.code === 1 &&
        staleMerge.json?.refused === true &&
        staleApprovalRefusalReason.includes("src/cache.ts") &&
        staleApprovalRefusalReason.includes(c1) &&
        staleMergeOffer?.allowed === false &&
        Boolean(staleMergeOffer.reasons.some((r) => r.includes("approved-review-fresh") && r.includes("src/cache.ts"))) &&
        staleActions.json?.change.codePathsSinceReview?.includes("src/cache.ts") === true

      refusals.push({ action: "merge", actor: REV, reasons: staleMerge.json?.reasons ?? [] })
      steps.push({
        actor: REV,
        checkout: "reviewer",
        command: `act ${ITEM_ID} merge (after unreviewed code edit)`,
        ok: staleApprovalMergeRefused,
        summary: `refused stale approval (${staleActions.json?.change.codePathsSinceReview?.join(",")})`,
        reasons: staleMerge.json?.reasons,
      })

      // Also verify rewritten-history check (amended commit so reviewedCommit is NOT an ancestor of headCommit)
      // in a separate scratch repo without touching the main repo!
      const rewriteProbe = repo.clone("rewrite-probe")
      cli.exec(rewriteProbe.dir, ["trust"], { json: true })
      cliCalls++
      rewriteProbe.gitText("checkout", "-q", "-b", ITEM_ID, `origin/${ITEM_ID}`)
      const approvedItemYaml = rewriteProbe.gitText("show", `origin/${ITEM_ID}:${itemYamlPath(ITEM_ID)}`)
      const reviewFiles = rewriteProbe
        .gitText("ls-tree", "-r", "--name-only", `origin/${ITEM_ID}`, "--", `.atelier/items/${ITEM_ID}/reviews/`)
        .split("\n")
        .filter(Boolean)
      const rewrittenFiles: Record<string, string> = {
        [itemYamlPath(ITEM_ID)]: approvedItemYaml,
        "src/cache.ts": "export const TTL_MS = 5000\n",
      }
      for (const rf of reviewFiles) {
        rewrittenFiles[rf] = rewriteProbe.gitText("show", `origin/${ITEM_ID}:${rf}`)
      }
      const localOnly = TrialRepo.create(`19s9-rewritten-${design}`, {
        "atelier.ts": readExample(`${design}-derived.ts`),
        "rules/blockers.ts": readExample("rules/blockers.ts"),
      })
      try {
        const lc = localOnly.clone("lc")
        cli.exec(lc.dir, ["trust"], { json: true })
        cliCalls++
        lc.gitText("checkout", "-q", "-b", ITEM_ID, "origin/master")
        lc.commit(rewrittenFiles, "Rewritten branch without reviewedCommit in ancestry")
        const rwMerge = cli.exec<{ refused?: boolean; reasons?: string[] }>(lc.dir, ["act", ITEM_ID, "merge"], {
          actor: REV,
          engine: design,
          json: true,
        })
        cliCalls++
        rewrittenHistoryMergeRefused =
          rwMerge.code === 1 &&
          rwMerge.json?.refused === true &&
          Boolean(rwMerge.json?.reasons?.some((r) => r.includes("approved-review-fresh") && r.includes("not an ancestor")))
      } finally {
        localOnly.dispose()
      }

      // Now implementer re-submits from stale `approved` -> `in_review`!
      const resubActions = cli.exec<{ actions: ActionOffer[] }>(impl.dir, ["actions", ITEM_ID], {
        actor: IMPL,
        engine: design,
        json: true,
      })
      cliCalls++
      const submitAllowedWhenStale = resubActions.json?.actions.find((a) => a.action === "submit")?.allowed === true
      const resub1 = cli.exec<{ toStage?: string }>(
        impl.dir,
        ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Re-submitting after TTL_MS edit." })],
        { actor: IMPL, engine: design, json: true },
      )
      cliCalls++
      if (resub1.code === 0) recordWrites++
      if (!impl.push(ITEM_ID).ok) throw new Error("3B push resub1 failed")

      // Round 2: reviewer requests revision (`verdict: "changes"`) because TTL_MS is negative!
      reviewer.fetch()
      const a2 = cli.exec<{ change: { headCommit: string } }>(reviewer.dir, ["actions", ITEM_ID], {
        actor: REV,
        engine: design,
        json: true,
      })
      cliCalls++
      const c2 = a2.json!.change.headCommit
      const r2 = cli.exec<{ toStage?: string }>(
        reviewer.dir,
        [
          "act",
          ITEM_ID,
          "review",
          "--input",
          JSON.stringify({
            commit: c2,
            verdict: "changes",
            checked: ["Read post-approval diff on src/cache.ts"],
            rationale: "Post-approval edit set TTL_MS to -5 and clampTtl lacks a lower bound of 100ms.",
            omissions: ["none"],
          }),
        ],
        { actor: REV, engine: design, json: true },
      )
      cliCalls++
      if (r2.code === 0) recordWrites++
      requestedRevisionRecorded = r2.code === 0 && r2.json?.toStage === "changes_requested"
      if (!reviewer.push(ITEM_ID).ok) throw new Error("3B push review2 failed")

      steps.push({
        actor: REV,
        checkout: "reviewer",
        command: `act ${ITEM_ID} review (changes)`,
        ok: requestedRevisionRecorded,
        summary: `requested revision at ${c2.slice(0, 12)} -> ${r2.json?.toStage}`,
      })

      // Implementer fixes lower bound, re-submits, pushes.
      impl.fetch()
      impl.gitText("checkout", "-q", ITEM_ID)
      impl.gitText("merge", "--ff-only", "-q", `origin/${ITEM_ID}`)
      impl.commit(
        { "src/cache.ts": "export const TTL_MS = 5000\nexport const clampTtl = (ms: number) => Math.max(100, Math.min(60000, ms))\n" },
        "Add 100ms lower bound and restore TTL_MS=5000",
      )
      const resub2 = cli.exec<{ toStage?: string }>(
        impl.dir,
        ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Clamped TTL to [100, 60000] ms." })],
        { actor: IMPL, engine: design, json: true },
      )
      cliCalls++
      if (resub2.code === 0) recordWrites++
      if (!impl.push(ITEM_ID).ok) throw new Error("3B push resub2 failed")

      // Round 3: reviewer approves C3, squash-merges onto master, deletes remote branch.
      reviewer.fetch()
      const a3 = cli.exec<{ change: { headCommit: string } }>(reviewer.dir, ["actions", ITEM_ID], {
        actor: REV,
        engine: design,
        json: true,
      })
      cliCalls++
      const c3 = a3.json!.change.headCommit
      const r3 = cli.exec<{ toStage?: string }>(
        reviewer.dir,
        [
          "act",
          ITEM_ID,
          "review",
          "--input",
          JSON.stringify({
            commit: c3,
            verdict: "approve",
            checked: ["Verified Math.max(100, Math.min(60000, ms)) bounds", "Checked TTL_MS = 5000"],
            rationale: "Both lower and upper bounds are enforced cleanly; ready to land.",
            omissions: ["none"],
          }),
        ],
        { actor: REV, engine: design, json: true },
      )
      cliCalls++
      if (r3.code === 0) recordWrites++
      if (!reviewer.push(ITEM_ID).ok) throw new Error("3B push review3 failed")

      const finalMerge = cli.exec<{ ok?: boolean; commit?: string }>(reviewer.dir, ["act", ITEM_ID, "merge", "--squash"], {
        actor: REV,
        engine: design,
        json: true,
      })
      cliCalls++
      if (finalMerge.code === 0) {
        recordWrites++
        merges++
      }
      const squashCommit = finalMerge.json?.commit ?? ""
      const pushMaster = reviewer.push("master")
      const delBranch = reviewer.deleteRemoteBranch(ITEM_ID)

      // Fresh clone recovery after squash (zero private refs, zero surviving feature branches).
      const fresh = repo.clone("fresh", { noLocal: true })
      const showFresh = cli.exec<{
        item: { stage: string; reviewedCommit?: string }
        reviews: Array<{ round: number; commit: string; patchFile?: string; verdict: string; rationale: string }>
        policy: { projectCodeExecuted: boolean; status: string; unavailableJudgments?: string[] }
      }>(fresh.dir, ["show", ITEM_ID, "--no-code"], { engine: design, json: true })
      cliCalls++
      squashRecoveredRounds = showFresh.json?.reviews.length ?? 0

      // Verify actual reviewed content of round 3 against the squashed tree AND verify round 2's
      // rejected patch (`TTL_MS = -5`) is also inspectable from ordinary Git history after squash!
      const verification = verifyReviewedContentAfterSquash(fresh, ITEM_ID, squashCommit)
      const round2PatchPath = showFresh.json?.reviews[1]?.patchFile ?? ""
      const round2Patch = round2PatchPath ? fresh.git("show", `${squashCommit}:${round2PatchPath}`) : { ok: false, stdout: "" }
      const round2PatchPreservesRejectedEdit = round2Patch.ok && round2Patch.stdout.includes("TTL_MS = -5")
      squashReviewedContentVerified = verification.ok && round2PatchPreservesRejectedEdit

      const passed =
        mergeAllowedFresh &&
        submitRefusedFresh &&
        staleApprovalMergeRefused &&
        rewrittenHistoryMergeRefused &&
        submitAllowedWhenStale &&
        resub1.code === 0 &&
        requestedRevisionRecorded &&
        resub2.code === 0 &&
        r3.code === 0 &&
        finalMerge.code === 0 &&
        pushMaster.ok &&
        delBranch.ok &&
        squashRecoveredRounds === 3 &&
        squashReviewedContentVerified &&
        showFresh.json?.item.stage === "done" &&
        showFresh.json?.item.reviewedCommit === c3 &&
        showFresh.json?.reviews[1]?.verdict === "changes" &&
        showFresh.json?.reviews[2]?.verdict === "approve" &&
        showFresh.json?.policy.projectCodeExecuted === false

      steps.push({
        actor: "git",
        checkout: "fresh",
        command: `show ${ITEM_ID} --no-code + verify reviewed content (after squash + branch deletion)`,
        ok: passed,
        summary: `recovered all ${squashRecoveredRounds} rounds; final reviewed content verified=${verification.ok}; round-2 rejected patch inspectable=${round2PatchPreservesRejectedEdit}`,
        ...(verification.errors.length ? { reasons: verification.errors } : {}),
      })

      outcomes.push({
        design,
        variant: "delivery/stale-approval-and-revision",
        passed,
        policySource: "accepted base master (atelier.ts)",
        importedFiles: ["atelier.ts", "rules/blockers.ts"],
        steps,
        independentRead: {
          checkout: "fresh",
          stage: showFresh.json?.item.stage ?? "",
          reviewedCommit: showFresh.json?.item.reviewedCommit,
          reviewer: showFresh.json?.reviews[2]?.verdict ? REV : undefined,
          verdict: showFresh.json?.reviews[2]?.verdict,
          rationale: showFresh.json?.reviews[2]?.rationale,
          policyStatus: showFresh.json?.policy.status ?? "",
          projectCodeExecuted: showFresh.json?.policy.projectCodeExecuted ?? true,
          unavailableJudgments: showFresh.json?.policy.unavailableJudgments,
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
      })
    } finally {
      repo.dispose()
    }
  }

  // =========================================================================
  // 3C. One delivery contributing to multiple items with distinct results +
  //     asset's later fitness after subsequent edits D2 and D3 (programmable vs fixed!)
  // =========================================================================
  let groupedDeliverySingleCommit = false
  let groupedDeliveryD1Merges = 0
  let groupedDeliveryActionSupported = false
  let groupedDeliveryManualPreMergeCommit = false
  const groupedDeliveryMissingActions: string[] = []
  const groupedDeliveryExtraManualSteps: string[] = []
  let assetDriftSurfacedOnDoneItem = false
  let assetReverifyPublishedAndDetectedD3 = false
  let assetDriftDetectedWithOpenDecisionBranch = false

  {
    const COMPILER_ID = "item-compiler"
    const RUNTIME_ID = "item-runtime"
    const IMPL = "agent:impl"
    const REV = "agent:rev"
    const ASSET_PATH = "assets/hull.spec.json"

    const repo = TrialRepo.create(`19s9-grouped-${design}`, {
      "atelier.ts":
        design === "programmable"
          ? readExample("programmable-grouped-delivery.ts")
          : readExample("fixed-derived.ts"),
      "rules/blockers.ts": readExample("rules/blockers.ts"),
      "src/compiler/emit.ts": "export const FORMAT = 'v1'\n",
      [ASSET_PATH]: JSON.stringify({ ship: "lance", coolingMw: 42, meshFormat: "v1" }, null, 2) + "\n",
      [itemYamlPath(COMPILER_ID)]: serializeYaml({
        id: COMPILER_ID,
        kind: "change",
        stage: "open",
        title: "Emit mesh v2 from compiler",
        goal: "Compiler emits mesh v2 and verifies hull.spec.json compatibility.",
      }),
      [itemYamlPath(RUNTIME_ID)]: serializeYaml({
        id: RUNTIME_ID,
        kind: "change",
        stage: "open",
        title: "Consume mesh v2 in game runtime",
        goal: "Game runtime loads and renders mesh v2 output.",
      }),
    })
    repo.enableProtectedBaseHook()
    const steps: StepTrace[] = []
    const refusals: { action: string; actor: string; reasons: readonly string[] }[] = []
    let cliCalls = 0
    let recordWrites = 0
    let merges = 0

    try {
      const impl = repo.clone("impl")
      const reviewer = repo.clone("reviewer")
      const observer = repo.clone("observer")
      cli.exec(impl.dir, ["trust"], { json: true })
      cli.exec(reviewer.dir, ["trust"], { json: true })
      cli.exec(observer.dir, ["trust"], { json: true })
      cliCalls += 3

      const initialMaster = impl.gitText("rev-parse", "origin/master")

      // Claim primary delivery branch, update compiler + hull spec v2, submit, review, approve.
      const claimRes = cli.exec(impl.dir, ["act", COMPILER_ID, "claim"], { actor: IMPL, engine: design, json: true })
      if (claimRes.code !== 0) throw new Error(`3C claim failed: ${claimRes.stderr || claimRes.stdout}`)
      recordWrites++
      impl.commit(
        {
          "src/compiler/emit.ts": "export const FORMAT = 'v2'\nexport function emitMesh() { return { format: 'v2' } }\n",
          [ASSET_PATH]: JSON.stringify({ ship: "lance", coolingMw: 42, meshFormat: "v2" }, null, 2) + "\n",
        },
        "Emit mesh v2 and update hull spec for compiler + runtime schema",
      )
      const subRes = cli.exec(
        impl.dir,
        ["act", COMPILER_ID, "submit", "--input", JSON.stringify({ summary: "Compiler emits v2; runtime still needs consumer wiring." })],
        { actor: IMPL, engine: design, json: true },
      )
      if (subRes.code !== 0) throw new Error(`3C submit failed: ${subRes.stderr || subRes.stdout}`)
      recordWrites++
      cliCalls += 2
      if (!impl.push(COMPILER_ID).ok) throw new Error("3C push submit failed")

      reviewer.fetch()
      const a1 = cli.exec<{ change: { headCommit: string } }>(reviewer.dir, ["actions", COMPILER_ID], {
        actor: REV,
        engine: design,
        json: true,
      })
      cliCalls++
      const c1 = a1.json!.change.headCommit
      const revRes = cli.exec(
        reviewer.dir,
        [
          "act",
          COMPILER_ID,
          "review",
          "--input",
          JSON.stringify({
            commit: c1,
            verdict: "approve",
            checked: ["Compiler emits v2 cleanly", "hull.spec.json validates against v2 schema"],
            rationale: "Compiler work is complete; runtime still ignores v2 output so runtime remains open.",
            omissions: ["Game runtime integration left to item-runtime"],
          }),
        ],
        { actor: REV, engine: design, json: true },
      )
      if (revRes.code !== 0) throw new Error(`3C review failed: ${revRes.stderr || revRes.stdout}`)
      recordWrites++
      cliCalls++
      if (!reviewer.push(COMPILER_ID).ok) throw new Error("3C push review failed")

      // Attempt grouped delivery (`deliver` action) on BOTH engines!
      const deliverInput = {
        deliveryId: "deliv-mesh-1",
        assetPath: ASSET_PATH,
        contributions: [
          { id: COMPILER_ID, outcome: "done", note: "Compiler emits mesh v2 and passes suite." },
          { id: RUNTIME_ID, outcome: "partial", note: "Schema landed; game runtime still ignores mesh v2 output." },
        ],
      }
      const deliverCall = cli.exec<{ ok?: boolean; refused?: boolean; commit?: string; reasons?: string[] }>(
        reviewer.dir,
        ["act", COMPILER_ID, "deliver", "--squash", "--input", JSON.stringify(deliverInput)],
        { actor: REV, engine: design, json: true },
      )
      cliCalls++

      let deliveryCommit = ""
      if (design === "programmable") {
        groupedDeliveryActionSupported = deliverCall.code === 0
        if (deliverCall.code === 0) {
          recordWrites += 2
          merges += 1
          groupedDeliveryD1Merges = 1
          deliveryCommit = deliverCall.json?.commit ?? ""
        }
        const pushM = reviewer.push("master")
        const delB = reviewer.deleteRemoteBranch(COMPILER_ID)
        reviewer.git("branch", "-D", COMPILER_ID)
        if (!pushM.ok || !delB.ok) throw new Error("3C programmable D1 push/delete failed")
        steps.push({
          actor: REV,
          checkout: "reviewer",
          command: `act ${COMPILER_ID} deliver --squash`,
          ok: deliverCall.code === 0 && pushM.ok && delB.ok,
          summary: `1 commit (${deliveryCommit.slice(0, 12)}) set compiler=done, runtime=building(partial), asset=fit`,
        })
      } else {
        // Fixed lifecycle refuses `deliver` with explicit unknown-action reason.
        const fixedRefusedDeliver =
          deliverCall.code === 1 &&
          deliverCall.json?.refused === true &&
          Boolean(deliverCall.json?.reasons?.some((r) => r.includes('unknown action "deliver"')))
        if (fixedRefusedDeliver) {
          groupedDeliveryMissingActions.push("deliver")
          refusals.push({ action: "deliver", actor: REV, reasons: deliverCall.json?.reasons ?? [] })
        }
        steps.push({
          actor: REV,
          checkout: "reviewer",
          command: `act ${COMPILER_ID} deliver --squash`,
          ok: fixedRefusedDeliver,
          summary: "refused by fixed engine (unknown action 'deliver'); using fair batched pre-merge record fallback",
          reasons: deliverCall.json?.reasons,
        })

        // Fair fixed fallback (Finding 1-3wr3.2): author item-runtime's partial contribution and the
        // delivery sidecar on branch `item-compiler` BEFORE running `act item-compiler merge --squash`.
        // The `.atelier/` exception in `approved-review-fresh` permits this record-only commit, so
        // the fixed design lands both item results + code + review in ONE single squash commit!
        groupedDeliveryManualPreMergeCommit = true
        groupedDeliveryExtraManualSteps.push(
          "Manual pre-merge commit authoring .atelier/items/item-runtime.yaml (partial contribution) and .atelier/deliveries/deliv-mesh-1.yaml before `act item-compiler merge --squash` (no project-defined `deliver` action or input validation)",
        )
        reviewer.gitText("checkout", "-q", COMPILER_ID)
        const curRuntime = Bun.YAML.parse(
          reviewer.gitText("show", `HEAD:${itemYamlPath(RUNTIME_ID)}`),
        ) as Record<string, unknown>
        reviewer.commit(
          {
            [itemYamlPath(RUNTIME_ID)]: serializeYaml({
              ...curRuntime,
              stage: "building",
              fields: {
                deliveries: [
                  {
                    deliveryId: "deliv-mesh-1",
                    outcome: "partial",
                    note: "Schema landed; game runtime still ignores mesh v2 output.",
                    reviewedCommit: c1,
                  },
                ],
              },
            }),
            ".atelier/deliveries/deliv-mesh-1.yaml": serializeYaml({
              id: "deliv-mesh-1",
              primaryItem: COMPILER_ID,
              branch: COMPILER_ID,
              reviewedCommit: c1,
              contributions: deliverInput.contributions,
              recordedBy: REV,
            }),
          },
          "Batch partial item-runtime result and delivery sidecar before fixed squash merge",
        )
        recordWrites++

        const fixedMerge = cli.exec<{ ok?: boolean; commit?: string }>(
          reviewer.dir,
          ["act", COMPILER_ID, "merge", "--squash"],
          { actor: REV, engine: design, json: true },
        )
        cliCalls++
        if (fixedMerge.code === 0) {
          recordWrites++
          merges++
          groupedDeliveryD1Merges = 1
          deliveryCommit = fixedMerge.json?.commit ?? ""
        }
        const pushM = reviewer.push("master")
        const delB = reviewer.deleteRemoteBranch(COMPILER_ID)
        reviewer.git("branch", "-D", COMPILER_ID)
        if (!pushM.ok || !delB.ok) throw new Error("3C fixed D1 batched fallback push/delete failed")
        steps.push({
          actor: REV,
          checkout: "reviewer",
          command: `manual .atelier/ record commit + act ${COMPILER_ID} merge --squash`,
          ok: fixedMerge.code === 0 && pushM.ok && delB.ok,
          summary: `1 squash commit (${deliveryCommit.slice(0, 12)}) via batched fallback (1 manual record commit, 0 extra merges)`,
        })
      }

      // Verify D1 from a fresh `--no-local` clone on BOTH designs: 1 squash commit, distinct item results!
      const freshD1 = repo.clone("fresh-d1", { noLocal: true })
      const commitsAfterD1 = Number(freshD1.gitText("rev-list", "--count", `${initialMaster}..origin/master`))
      const d1Files = freshD1
        .gitText("diff-tree", "--no-commit-id", "--name-only", "-r", deliveryCommit)
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
      const freshCompilerD1 = cli.exec<{ item: { stage: string; fields?: Record<string, unknown> } }>(
        freshD1.dir,
        ["show", COMPILER_ID, "--no-code"],
        { engine: design, json: true },
      )
      const freshRuntimeD1 = cli.exec<{ item: { stage: string; fields?: { deliveries?: Array<{ outcome?: string }> } } }>(
        freshD1.dir,
        ["show", RUNTIME_ID, "--no-code"],
        { engine: design, json: true },
      )
      cliCalls += 2
      groupedDeliverySingleCommit =
        commitsAfterD1 === 1 &&
        d1Files.includes("src/compiler/emit.ts") &&
        d1Files.includes(ASSET_PATH) &&
        d1Files.includes(itemYamlPath(COMPILER_ID)) &&
        d1Files.includes(itemYamlPath(RUNTIME_ID)) &&
        d1Files.includes(".atelier/deliveries/deliv-mesh-1.yaml") &&
        freshCompilerD1.json?.item.stage === "done" &&
        freshRuntimeD1.json?.item.stage === "building" &&
        freshRuntimeD1.json?.item.fields?.deliveries?.[0]?.outcome === "partial"

      // Pre-D2 check: on programmable, reverify is refused in both `actions` and `act` (`asset-stale`).
      reviewer.fetch()
      const d1Blob = reviewer.gitText("rev-parse", `origin/master:${ASSET_PATH}`)
      const preDriftActions = cli.exec<{ actions: ActionOffer[] }>(reviewer.dir, ["actions", COMPILER_ID], {
        actor: REV,
        engine: design,
        json: true,
      })
      cliCalls++
      let preDriftReverifyRefused = true
      if (design === "programmable") {
        const preOffer = preDriftActions.json?.actions.find((a) => a.action === "reverify")
        const preAct = cli.exec<{ refused?: boolean; reasons?: string[] }>(
          reviewer.dir,
          ["act", COMPILER_ID, "reverify", "--input", JSON.stringify({ verdict: "fit", rationale: "Should refuse before drift" })],
          { actor: REV, engine: design, json: true },
        )
        cliCalls++
        preDriftReverifyRefused =
          preOffer?.allowed === false &&
          Boolean(preOffer.reasons.some((r) => r.includes("asset-stale") && r.includes("still fit"))) &&
          preAct.code === 1 &&
          preAct.json?.refused === true &&
          Boolean(preAct.json?.reasons?.some((r) => r.includes("asset-stale") && r.includes("still fit")))
        if (preAct.code === 1) {
          refusals.push({ action: "reverify", actor: REV, reasons: preAct.json?.reasons ?? [] })
        }
      }

      // Now land a LATER commit D2 modifying `assets/hull.spec.json` (cooling changed 42 -> 60 MW)!
      const assetClone = repo.clone("asset-edit")
      assetClone.gitText("checkout", "-q", "-b", "asset-tune-d2", "origin/master")
      assetClone.commit(
        {
          [ASSET_PATH]: JSON.stringify({ ship: "lance", coolingMw: 60, meshFormat: "v2" }, null, 2) + "\n",
        },
        "Increase Lance cooling capacity to 60 MW",
      )
      assetClone.gitText("checkout", "-q", "master")
      assetClone.gitText("merge", "--no-ff", "-q", "-m", "Merge asset-tune-d2: update hull.spec.json", "asset-tune-d2")
      if (!assetClone.push("master").ok) throw new Error("3C D2 push failed")
      merges++

      // Inspect item-compiler AFTER D2!
      reviewer.fetch()
      const d2Blob = reviewer.gitText("rev-parse", `origin/master:${ASSET_PATH}`)
      const postDriftShow = cli.exec<{ item: { stage: string } }>(reviewer.dir, ["show", COMPILER_ID], {
        engine: design,
        json: true,
      })
      const postDriftActions = cli.exec<{
        change: { acceptedBaseRef?: string; acceptedBaseCommit?: string }
        actions: ActionOffer[]
      }>(reviewer.dir, ["actions", COMPILER_ID], {
        actor: REV,
        engine: design,
        json: true,
      })
      cliCalls += 2

      if (design === "programmable") {
        const reverifyOffer = postDriftActions.json?.actions.find((a) => a.action === "reverify")
        assetDriftSurfacedOnDoneItem =
          postDriftShow.json?.item.stage === "done" &&
          reverifyOffer?.allowed === true &&
          Boolean(
            reverifyOffer.guidance.some(
              (g) =>
                g.includes("drifted") &&
                g.includes("remains done") &&
                g.includes("refs/remotes/origin/master") &&
                g.includes(d1Blob.slice(0, 12)) &&
                g.includes(d2Blob.slice(0, 12)),
            ),
          )
        steps.push({
          actor: REV,
          checkout: "reviewer",
          command: `actions ${COMPILER_ID} (after D2 asset edit)`,
          ok: assetDriftSurfacedOnDoneItem,
          summary: `delivery stays done; reverify offered ALLOWED with accepted-base blob drift (${d1Blob.slice(0, 8)} -> ${d2Blob.slice(0, 8)})`,
        })

        // Actually EXECUTE and PUBLISH D2 reverification via `act item-compiler reverify` + `push master`!
        const reverifyD2 = cli.exec<{ ok?: boolean; commit?: string; toStage?: string }>(
          reviewer.dir,
          [
            "act",
            COMPILER_ID,
            "reverify",
            "--input",
            JSON.stringify({ verdict: "fit", rationale: "Verified the updated 60 MW cooling asset." }),
          ],
          { actor: REV, engine: design, json: true },
        )
        cliCalls++
        const d2ReverifyCommit = reverifyD2.json?.commit ?? ""
        const pushD2Reverify = reverifyD2.code === 0 ? reviewer.push("master") : { ok: false, stderr: "" }
        if (reverifyD2.code === 0 && pushD2Reverify.ok) {
          recordWrites++
          merges++
        }
        steps.push({
          actor: REV,
          checkout: "reviewer",
          command: `act ${COMPILER_ID} reverify (D2 fit) && push master`,
          ok: reverifyD2.code === 0 && pushD2Reverify.ok,
          summary: `published D2 reverification at ${d2ReverifyCommit.slice(0, 12)} -> stage=${reverifyD2.json?.toStage}`,
        })

        // Verify from a SECOND checkout (`observer`) that D2 reverification is visible and re-running reverify refuses!
        observer.fetch()
        const obsAfterD2Show = cli.exec<{
          item: { stage: string; fields?: { assetFitness?: string; verifiedAssetBlob?: string; reverifyCount?: number } }
        }>(observer.dir, ["show", COMPILER_ID], { engine: design, json: true })
        const obsAfterD2Actions = cli.exec<{ actions: ActionOffer[] }>(observer.dir, ["actions", COMPILER_ID], {
          actor: REV,
          engine: design,
          json: true,
        })
        const obsAfterD2Act = cli.exec<{ refused?: boolean; reasons?: string[] }>(
          observer.dir,
          ["act", COMPILER_ID, "reverify", "--input", JSON.stringify({ verdict: "fit", rationale: "Duplicate D2 reverify" })],
          { actor: REV, engine: design, json: true },
        )
        cliCalls += 3
        const d2PublishedToObserver =
          obsAfterD2Show.code === 0 &&
          obsAfterD2Show.json?.item.stage === "done" &&
          obsAfterD2Show.json?.item.fields?.assetFitness === "fit" &&
          obsAfterD2Show.json?.item.fields?.verifiedAssetBlob === d2Blob &&
          obsAfterD2Show.json?.item.fields?.reverifyCount === 1 &&
          obsAfterD2Actions.json?.actions.find((a) => a.action === "reverify")?.allowed === false &&
          obsAfterD2Act.code === 1 &&
          obsAfterD2Act.json?.refused === true &&
          Boolean(obsAfterD2Act.json?.reasons?.some((r) => r.includes("asset-stale") && r.includes(d2Blob.slice(0, 12))))

        // Keep an OPEN decision branch `item-compiler` on `reviewer` still holding D2's older asset copy
        // (simulating an open decision branch when D3 advances the accepted asset in another checkout!).
        reviewer.fetch()
        reviewer.gitText("checkout", "-q", "-B", COMPILER_ID, "origin/master")
        reviewer.commit(
          { [`.atelier/items/${COMPILER_ID}/decision-note.yaml`]: "note: open decision branch created at D2\n" },
          "Keep open decision branch at D2 asset snapshot",
        )

        // Land D3 on `origin/master` from `assetClone` (cooling changed again 60 -> 80 MW)!
        assetClone.fetch()
        assetClone.gitText("checkout", "-q", "-B", "master", "origin/master")
        assetClone.gitText("checkout", "-q", "-b", "asset-tune-d3", "master")
        assetClone.commit(
          {
            [ASSET_PATH]: JSON.stringify({ ship: "lance", coolingMw: 80, meshFormat: "v2" }, null, 2) + "\n",
          },
          "Increase Lance cooling capacity to 80 MW",
        )
        assetClone.gitText("checkout", "-q", "master")
        assetClone.gitText("merge", "--no-ff", "-q", "-m", "Merge asset-tune-d3: update hull.spec.json", "asset-tune-d3")
        if (!assetClone.push("master").ok) throw new Error("3C D3 push failed")
        merges++

        // 1. Observer (second checkout, no item branch) fetches and detects D3 drift!
        observer.fetch()
        const d3Blob = observer.gitText("rev-parse", `origin/master:${ASSET_PATH}`)
        const obsD3Actions = cli.exec<{ actions: ActionOffer[] }>(observer.dir, ["actions", COMPILER_ID], {
          actor: REV,
          engine: design,
          json: true,
        })
        cliCalls++
        const obsD3Reverify = obsD3Actions.json?.actions.find((a) => a.action === "reverify")
        const observerDetectedD3 =
          obsD3Reverify?.allowed === true &&
          Boolean(
            obsD3Reverify.guidance.some(
              (g) => g.includes(d2Blob.slice(0, 12)) && g.includes(d3Blob.slice(0, 12)),
            ),
          )

        // 2. Reviewer (with OPEN decision branch holding D2's older asset copy!) fetches and STILL detects D3
        //    via `acceptedBaseBlobHash`, executes & publishes D3 reverification, and makes it visible to observer!
        reviewer.fetch()
        const revBranchD2Blob = reviewer.gitText("rev-parse", `${COMPILER_ID}:${ASSET_PATH}`)
        const revOpenBranchActions = cli.exec<{
          located: { source: string; branch: string }
          actions: ActionOffer[]
        }>(reviewer.dir, ["actions", COMPILER_ID], { actor: REV, engine: design, json: true })
        cliCalls++
        const revOpenOffer = revOpenBranchActions.json?.actions.find((a) => a.action === "reverify")
        const openBranchDetectedD3 =
          revBranchD2Blob === d2Blob &&
          d3Blob !== d2Blob &&
          revOpenBranchActions.json?.located.source === "local-branch" &&
          revOpenOffer?.allowed === true &&
          Boolean(
            revOpenOffer.guidance.some(
              (g) =>
                g.includes(`Decision read from ${COMPILER_ID}`) &&
                g.includes("refs/remotes/origin/master") &&
                g.includes(d2Blob.slice(0, 12)) &&
                g.includes(d3Blob.slice(0, 12)),
            ),
          )

        const reverifyD3 = cli.exec<{ ok?: boolean; commit?: string }>(
          reviewer.dir,
          [
            "act",
            COMPILER_ID,
            "reverify",
            "--input",
            JSON.stringify({ verdict: "fit", rationale: "Verified the updated 80 MW cooling asset." }),
          ],
          { actor: REV, engine: design, json: true },
        )
        cliCalls++
        const pushD3Reverify = reverifyD3.code === 0 ? reviewer.push("master") : { ok: false, stderr: "" }
        if (reverifyD3.code === 0 && pushD3Reverify.ok) {
          recordWrites++
          merges++
        }

        observer.fetch()
        const obsAfterD3Show = cli.exec<{
          item: { stage: string; fields?: { verifiedAssetBlob?: string; reverifyCount?: number } }
        }>(observer.dir, ["show", COMPILER_ID], { engine: design, json: true })
        const obsAfterD3Actions = cli.exec<{ actions: ActionOffer[] }>(observer.dir, ["actions", COMPILER_ID], {
          actor: REV,
          engine: design,
          json: true,
        })
        // Historical `--at d2ReverifyCommit` stays pinned to D2's snapshot (fit at d2Blob, not D3!).
        const histAtD2 = cli.exec<{ actions: ActionOffer[] }>(
          observer.dir,
          ["actions", COMPILER_ID, "--at", d2ReverifyCommit],
          { actor: REV, engine: design, json: true },
        )
        cliCalls += 3
        const histReverifyAtD2 = histAtD2.json?.actions.find((a) => a.action === "reverify")
        const historicalPinnedOk =
          histAtD2.code === 0 &&
          histReverifyAtD2?.allowed === false &&
          Boolean(histReverifyAtD2.reasons.some((r) => r.includes("still fit") && r.includes(d2Blob.slice(0, 12))))

        const d3PublishedToObserver =
          reverifyD3.code === 0 &&
          pushD3Reverify.ok &&
          obsAfterD3Show.json?.item.fields?.verifiedAssetBlob === d3Blob &&
          obsAfterD3Show.json?.item.fields?.reverifyCount === 2 &&
          observer.gitText("rev-parse", `origin/master:${ASSET_PATH}`) === d3Blob &&
          obsAfterD3Actions.json?.actions.find((a) => a.action === "reverify")?.allowed === false

        assetReverifyPublishedAndDetectedD3 = d2PublishedToObserver && observerDetectedD3 && d3PublishedToObserver && historicalPinnedOk
        assetDriftDetectedWithOpenDecisionBranch = openBranchDetectedD3 && d3PublishedToObserver

        steps.push({
          actor: REV,
          checkout: "reviewer+observer",
          command: `D3 edit (60->80 MW) while branch open -> actions/act ${COMPILER_ID} reverify -> push master`,
          ok: assetReverifyPublishedAndDetectedD3 && assetDriftDetectedWithOpenDecisionBranch,
          summary: `observerDetectedD3=${observerDetectedD3}, openBranchDetectedD3=${openBranchDetectedD3}, d3Published=${d3PublishedToObserver}, histAtD2Pinned=${historicalPinnedOk}`,
        })
      } else {
        const reverifyCall = cli.exec<{ refused?: boolean; reasons?: string[] }>(
          reviewer.dir,
          [
            "act",
            COMPILER_ID,
            "reverify",
            "--input",
            JSON.stringify({ verdict: "unfit", rationale: "Cooling changed to 60 MW." }),
          ],
          { actor: REV, engine: design, json: true },
        )
        cliCalls++
        const fixedRefusedReverify =
          reverifyCall.code === 1 &&
          reverifyCall.json?.refused === true &&
          Boolean(reverifyCall.json?.reasons?.some((r) => r.includes('unknown action "reverify"')))
        if (fixedRefusedReverify) {
          groupedDeliveryMissingActions.push("reverify")
          groupedDeliveryExtraManualSteps.push(
            "External domain tool or duplicate ticket required to detect and verify post-delivery asset staleness on a done item",
          )
          refusals.push({ action: "reverify", actor: REV, reasons: reverifyCall.json?.reasons ?? [] })
        }
        const allFixedRefusedAtDone =
          (postDriftActions.json?.actions.length ?? 0) === 4 &&
          (postDriftActions.json?.actions ?? []).every(
            (a) => !a.allowed && a.reasons.some((r) => r.includes("stage is done")),
          )
        assetDriftSurfacedOnDoneItem = false
        assetReverifyPublishedAndDetectedD3 = false
        assetDriftDetectedWithOpenDecisionBranch = false
        steps.push({
          actor: REV,
          checkout: "reviewer",
          command: `act ${COMPILER_ID} reverify (after D2 asset edit)`,
          ok: fixedRefusedReverify && allFixedRefusedAtDone,
          summary: "refused by fixed engine (unknown action 'reverify'; all 4 fixed actions closed at stage=done)",
          reasons: reverifyCall.json?.reasons,
        })
      }

      const distinctResultsOk =
        groupedDeliverySingleCommit &&
        groupedDeliveryD1Merges === 1 &&
        postDriftShow.json?.item.stage === "done"

      const passed =
        design === "programmable"
          ? distinctResultsOk &&
            groupedDeliveryActionSupported &&
            !groupedDeliveryManualPreMergeCommit &&
            preDriftReverifyRefused &&
            assetDriftSurfacedOnDoneItem &&
            assetReverifyPublishedAndDetectedD3 &&
            assetDriftDetectedWithOpenDecisionBranch
          : distinctResultsOk &&
            !groupedDeliveryActionSupported &&
            groupedDeliveryManualPreMergeCommit &&
            groupedDeliveryMissingActions.includes("deliver") &&
            groupedDeliveryMissingActions.includes("reverify") &&
            !assetDriftSurfacedOnDoneItem

      outcomes.push({
        design,
        variant: "delivery/grouped-delivery-and-asset-fitness",
        passed,
        policySource: "accepted base master (atelier.ts)",
        importedFiles: ["atelier.ts", "rules/blockers.ts"],
        steps,
        refusals,
        metrics: {
          recordWrites,
          merges,
          conflicts: 0,
          cliCalls,
          refusals: refusals.length,
          humanInterruptions: design === "fixed" ? 2 : 0,
        },
      })
    } finally {
      repo.dispose()
    }
  }

  return {
    outcomes,
    summary: {
      design,
      competingClaimWinner,
      loserPushRefused,
      loserForcePushRefused,
      loserDivergenceRefusedAct,
      loserRecoveredCleanly,
      staleApprovalMergeRefused,
      staleApprovalRefusalReason,
      rewrittenHistoryMergeRefused,
      requestedRevisionRecorded,
      squashRecoveredRounds,
      squashReviewedContentVerified,
      groupedDeliverySingleCommit,
      groupedDeliveryD1Merges,
      groupedDeliveryActionSupported,
      groupedDeliveryManualPreMergeCommit,
      groupedDeliveryMissingActions,
      groupedDeliveryExtraManualSteps,
      assetDriftSurfacedOnDoneItem,
      assetReverifyPublishedAndDetectedD3,
      assetDriftDetectedWithOpenDecisionBranch,
    },
  }
}
