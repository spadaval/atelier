// Done-when #3 trial + deferred finding atelier-u3i8/1-goo8.4:
//   3A. Competing claims from disconnected clones (winner + explicit recovery rule + force-push refusal)
//   3B. Refusal after a post-approval edit (stale approval on BOTH engines, addressing 1-goo8.4),
//       re-submit, requested revision (changes_requested), fix, re-review, squash merge, and
//       fresh-clone recovery of all review rounds without private refs
//   3C. One delivery contributing to multiple items with distinct results + an asset's later fitness
//       after a subsequent edit, honestly contrasting programmable vs fixed!
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { ActionOffer } from "../engines/types.ts"
import type { StepTrace, VariantOutcome } from "../runner/contract.ts"
import type { CompiledTrialCli } from "../runner/cli-harness.ts"
import { TrialRepo } from "../runner/git-fixture.ts"
import type { DesignKind } from "../runtime/loader.ts"
import { itemYamlPath, serializeYaml } from "../runtime/records.ts"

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
  readonly groupedDeliverySingleCommit: boolean
  readonly groupedDeliveryMissingActions: readonly string[]
  readonly groupedDeliveryExtraManualSteps: readonly string[]
  readonly assetDriftSurfacedOnDoneItem: boolean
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
      // implB pushes second -> rejected (non-fast-forward / fetch first).
      const pushB = implB.push(ITEM_ID)
      loserPushRefused = !pushB.ok
      // implB tries force-push -> rejected by simulated protected-branch pre-receive hook!
      const forcePushB = implB.push(ITEM_ID, ["--force"])
      loserForcePushRefused = !forcePushB.ok && forcePushB.stderr.includes("protected-branch")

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

      // implB fetches -> divergence detected explicitly; act refuses with recovery command!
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
        Boolean(submitDiv.json?.reasons?.some((r) => r.includes("diverged") && r.includes(`git branch -D ${ITEM_ID}`)))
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
        submitOffer?.allowed === false &&
        Boolean(submitOffer?.reasons.some((r) => r.includes("agent:impl-a")))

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
      cli.exec(impl.dir, ["act", ITEM_ID, "claim"], { actor: IMPL, engine: design, json: true })
      recordWrites++
      impl.commit({ "src/cache.ts": "export const TTL_MS = 5000\nexport const clampTtl = (ms: number) => Math.min(60000, ms)\n" }, "Add TTL upper clamp")
      cli.exec(impl.dir, ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Initial TTL clamp." })], {
        actor: IMPL,
        engine: design,
        json: true,
      })
      recordWrites++
      cliCalls += 2
      impl.push(ITEM_ID)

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
      if (r1.code === 0) recordWrites++
      reviewer.push(ITEM_ID)

      // Before any post-approval edit, merge IS allowed (and submit is refused because approval is fresh).
      const freshActions = cli.exec<{ actions: ActionOffer[] }>(reviewer.dir, ["actions", ITEM_ID], {
        actor: IMPL,
        engine: design,
        json: true,
      })
      cliCalls++
      const mergeAllowedFresh = freshActions.json?.actions.find((a) => a.action === "merge")?.allowed === true
      const submitRefusedFresh = freshActions.json?.actions.find((a) => a.action === "submit")?.allowed === false

      // Post-approval unreviewed edit C2 on src/cache.ts!
      impl.fetch()
      impl.gitText("checkout", "-q", ITEM_ID)
      impl.gitText("merge", "--ff-only", "-q", `origin/${ITEM_ID}`)
      impl.commit({ "src/cache.ts": "export const TTL_MS = -5\nexport const clampTtl = (ms: number) => Math.min(60000, ms)\n" }, "Unreviewed post-approval tweak")
      impl.push(ITEM_ID)

      // Verify deferred finding 1-goo8.4 is fixed on BOTH engines:
      // actions & act merge MUST refuse with approved-review-fresh naming src/cache.ts!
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
      staleApprovalMergeRefused =
        staleMerge.code === 1 &&
        staleApprovalRefusalReason.includes("src/cache.ts") &&
        staleApprovalRefusalReason.includes(c1) &&
        staleActions.json?.actions.find((a) => a.action === "merge")?.allowed === false &&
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
      // in a separate scratch clone without pushing!
      const rewriteProbe = repo.clone("rewrite-probe")
      cli.exec(rewriteProbe.dir, ["trust"], { json: true })
      cliCalls++
      rewriteProbe.gitText("checkout", "-q", "-b", ITEM_ID, `origin/${ITEM_ID}`)
      // Reset back to master and create an unrelated commit with the approved YAML (rewritten history).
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
      // Make a detached/local branch (not matching origin) where reviewedCommit is NOT an ancestor.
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
        const rwMerge = cli.exec<{ reasons?: string[] }>(lc.dir, ["act", ITEM_ID, "merge"], {
          actor: REV,
          engine: design,
          json: true,
        })
        cliCalls++
        rewrittenHistoryMergeRefused =
          rwMerge.code === 1 &&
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
      impl.push(ITEM_ID)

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
      reviewer.push(ITEM_ID)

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
      impl.push(ITEM_ID)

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
      reviewer.push(ITEM_ID)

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
      const pushMaster = reviewer.push("master")
      const delBranch = reviewer.deleteRemoteBranch(ITEM_ID)

      // Fresh clone recovery after squash (zero private refs, zero surviving feature branches).
      const fresh = repo.clone("fresh", { noLocal: true })
      const showFresh = cli.exec<{
        item: { stage: string; reviewedCommit?: string }
        reviews: Array<{ round: number; commit: string; verdict: string; rationale: string }>
        policy: { projectCodeExecuted: boolean; status: string; unavailableJudgments?: string[] }
      }>(fresh.dir, ["show", ITEM_ID, "--no-code"], { engine: design, json: true })
      cliCalls++
      squashRecoveredRounds = showFresh.json?.reviews.length ?? 0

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
        showFresh.json?.item.stage === "done" &&
        showFresh.json?.item.reviewedCommit === c3 &&
        showFresh.json?.reviews[1]?.verdict === "changes" &&
        showFresh.json?.reviews[2]?.verdict === "approve" &&
        showFresh.json?.policy.projectCodeExecuted === false

      steps.push({
        actor: "git",
        checkout: "fresh",
        command: `show ${ITEM_ID} --no-code (after squash + branch deletion)`,
        ok: passed,
        summary: `recovered all ${squashRecoveredRounds} review rounds (approve -> stale refused -> changes -> approve)`,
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
  //     asset's later fitness after a subsequent edit (programmable vs fixed!)
  // =========================================================================
  let groupedDeliverySingleCommit = false
  const groupedDeliveryMissingActions: string[] = []
  const groupedDeliveryExtraManualSteps: string[] = []
  let assetDriftSurfacedOnDoneItem = false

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
      cli.exec(impl.dir, ["trust"], { json: true })
      cli.exec(reviewer.dir, ["trust"], { json: true })
      cliCalls += 2

      // Claim primary delivery branch, update compiler + hull spec v2, submit, review, approve.
      cli.exec(impl.dir, ["act", COMPILER_ID, "claim"], { actor: IMPL, engine: design, json: true })
      recordWrites++
      impl.commit(
        {
          "src/compiler/emit.ts": "export const FORMAT = 'v2'\nexport function emitMesh() { return { format: 'v2' } }\n",
          [ASSET_PATH]: JSON.stringify({ ship: "lance", coolingMw: 42, meshFormat: "v2" }, null, 2) + "\n",
        },
        "Emit mesh v2 and update hull spec for compiler + runtime schema",
      )
      cli.exec(
        impl.dir,
        ["act", COMPILER_ID, "submit", "--input", JSON.stringify({ summary: "Compiler emits v2; runtime still needs consumer wiring." })],
        { actor: IMPL, engine: design, json: true },
      )
      recordWrites++
      cliCalls += 2
      impl.push(COMPILER_ID)

      reviewer.fetch()
      const a1 = cli.exec<{ change: { headCommit: string } }>(reviewer.dir, ["actions", COMPILER_ID], {
        actor: REV,
        engine: design,
        json: true,
      })
      cliCalls++
      const c1 = a1.json!.change.headCommit
      cli.exec(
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
      recordWrites++
      cliCalls++
      reviewer.push(COMPILER_ID)

      // Attempt grouped delivery (`deliver` action) on BOTH engines!
      const deliverInput = {
        deliveryId: "deliv-mesh-1",
        assetPath: ASSET_PATH,
        contributions: [
          { id: COMPILER_ID, outcome: "done", note: "Compiler emits mesh v2 and passes suite." },
          { id: RUNTIME_ID, outcome: "partial", note: "Schema landed; game runtime still ignores mesh v2 output." },
        ],
      }
      const deliverCall = cli.exec<{ ok?: boolean; commit?: string; reasons?: string[] }>(
        reviewer.dir,
        ["act", COMPILER_ID, "deliver", "--squash", "--input", JSON.stringify(deliverInput)],
        { actor: REV, engine: design, json: true },
      )
      cliCalls++

      let deliveryCommit = ""
      if (design === "programmable") {
        groupedDeliverySingleCommit = deliverCall.code === 0
        if (deliverCall.code === 0) {
          recordWrites += 2
          merges += 1
          deliveryCommit = deliverCall.json?.commit ?? ""
        }
        reviewer.push("master")
        reviewer.deleteRemoteBranch(COMPILER_ID)
        reviewer.git("branch", "-D", COMPILER_ID)
        steps.push({
          actor: REV,
          checkout: "reviewer",
          command: `act ${COMPILER_ID} deliver --squash`,
          ok: deliverCall.code === 0,
          summary: `1 commit (${deliveryCommit.slice(0, 12)}) set compiler=done, runtime=building(partial), asset=fit`,
        })
      } else {
        // Fixed lifecycle refuses `deliver` — exhibit the exact missing action and manual fallback!
        if (deliverCall.code === 1) {
          groupedDeliveryMissingActions.push("deliver")
          refusals.push({ action: "deliver", actor: REV, reasons: deliverCall.json?.reasons ?? [] })
        }
        steps.push({
          actor: REV,
          checkout: "reviewer",
          command: `act ${COMPILER_ID} deliver --squash`,
          ok: deliverCall.code === 1,
          summary: "refused by fixed engine (unknown action 'deliver'); falling back to 1-item merge + manual backlog commit",
          reasons: deliverCall.json?.reasons,
        })
        // Fallback 1: fixed merges ONLY item-compiler.
        const fixedMerge = cli.exec<{ ok?: boolean; commit?: string }>(
          reviewer.dir,
          ["act", COMPILER_ID, "merge", "--squash"],
          { actor: REV, engine: design, json: true },
        )
        cliCalls++
        if (fixedMerge.code === 0) {
          recordWrites++
          merges++
          deliveryCommit = fixedMerge.json?.commit ?? ""
        }
        reviewer.push("master")
        reviewer.deleteRemoteBranch(COMPILER_ID)
        reviewer.git("branch", "-D", COMPILER_ID)

        // Fallback 2: manual out-of-band backlog branch to record partial contribution on item-runtime!
        groupedDeliveryExtraManualSteps.push(
          "Manual backlog branch + merge required to record partial delivery contribution on item-runtime",
        )
        reviewer.fetch()
        reviewer.gitText("checkout", "-q", "-B", "master", "origin/master")
        reviewer.gitText("checkout", "-q", "-b", "backlog/record-partial-runtime", "master")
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
          },
          "Manually record partial delivery link on item-runtime",
        )
        reviewer.gitText("checkout", "-q", "master")
        reviewer.gitText("merge", "--no-ff", "-q", "-m", "Merge backlog/record-partial-runtime", "backlog/record-partial-runtime")
        reviewer.push("master")
        recordWrites++
        merges++
      }

      // Check distinct results immediately after delivery D1!
      reviewer.fetch()
      const showCompilerAfterD1 = cli.exec<{ item: { stage: string; fields?: Record<string, unknown> } }>(
        reviewer.dir,
        ["show", COMPILER_ID],
        { engine: design, json: true },
      )
      const showRuntimeAfterD1 = cli.exec<{ item: { stage: string; fields?: Record<string, unknown> } }>(
        reviewer.dir,
        ["show", RUNTIME_ID],
        { engine: design, json: true },
      )
      cliCalls += 2
      const preDriftActions = cli.exec<{ actions: ActionOffer[] }>(reviewer.dir, ["actions", COMPILER_ID], {
        actor: REV,
        engine: design,
        json: true,
      })
      cliCalls++
      const preDriftReverifyRefused =
        design === "programmable"
          ? preDriftActions.json?.actions.find((a) => a.action === "reverify")?.allowed === false
          : true

      // Now land a LATER commit D2 modifying `assets/hull.spec.json` (cooling changed 42 -> 60 MW)!
      const assetClone = repo.clone("asset-edit")
      assetClone.gitText("checkout", "-q", "-b", "asset-tune", "origin/master")
      assetClone.commit(
        {
          [ASSET_PATH]: JSON.stringify({ ship: "lance", coolingMw: 60, meshFormat: "v2" }, null, 2) + "\n",
        },
        "Increase Lance cooling capacity to 60 MW",
      )
      assetClone.gitText("checkout", "-q", "master")
      assetClone.gitText("merge", "--no-ff", "-q", "-m", "Merge asset-tune: update hull.spec.json", "asset-tune")
      assetClone.push("master")

      // Inspect item-compiler AFTER D2!
      // Delivery D1 is still done; item-runtime is still building; asset fitness has drifted!
      reviewer.fetch()
      const postDriftShow = cli.exec<{ item: { stage: string } }>(reviewer.dir, ["show", COMPILER_ID], {
        engine: design,
        json: true,
      })
      const postDriftActions = cli.exec<{ actions: ActionOffer[] }>(reviewer.dir, ["actions", COMPILER_ID], {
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
          Boolean(reverifyOffer?.guidance.some((g) => g.includes("drifted") && g.includes("remains done")))
        steps.push({
          actor: REV,
          checkout: "reviewer",
          command: `actions ${COMPILER_ID} (after D2 asset edit)`,
          ok: assetDriftSurfacedOnDoneItem,
          summary: `delivery stays done; reverify offered ALLOWED with blob drift guidance`,
        })
      } else {
        const reverifyCall = cli.exec<{ reasons?: string[] }>(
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
        if (reverifyCall.code === 1) {
          groupedDeliveryMissingActions.push("reverify")
          groupedDeliveryExtraManualSteps.push(
            "External domain tool or duplicate ticket required to detect post-delivery asset staleness on a done item",
          )
          refusals.push({ action: "reverify", actor: REV, reasons: reverifyCall.json?.reasons ?? [] })
        }
        const allFixedRefused = (postDriftActions.json?.actions ?? []).every((a) => !a.allowed)
        assetDriftSurfacedOnDoneItem = false
        steps.push({
          actor: REV,
          checkout: "reviewer",
          command: `act ${COMPILER_ID} reverify (after D2 asset edit)`,
          ok: reverifyCall.code === 1 && allFixedRefused,
          summary: "refused by fixed engine (unknown action 'reverify'; all 4 fixed actions closed at stage=done)",
          reasons: reverifyCall.json?.reasons,
        })
      }

      const distinctResultsOk =
        showCompilerAfterD1.json?.item.stage === "done" &&
        showRuntimeAfterD1.json?.item.stage === "building" &&
        postDriftShow.json?.item.stage === "done"

      const passed =
        design === "programmable"
          ? distinctResultsOk && groupedDeliverySingleCommit && preDriftReverifyRefused && assetDriftSurfacedOnDoneItem
          : distinctResultsOk &&
            !groupedDeliverySingleCommit &&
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
      groupedDeliverySingleCommit,
      groupedDeliveryMissingActions,
      groupedDeliveryExtraManualSteps,
      assetDriftSurfacedOnDoneItem,
    },
  }
}
