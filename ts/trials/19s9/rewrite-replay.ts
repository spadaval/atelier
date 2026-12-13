// Done-when #2 trial: replay the real atelier-lbf7 coordination events from
// architecture.md under identical simulated protected-base constraints:
//   Event 1: gz5j split -> atelier-xzg8 (for k2if) and atelier-6tem (for 2463 & k2if) [e7cb6b359]
//   Event 2: svrd round-3 cap ruling -> atelier-lg09 enabler blocking active svrd [7189a9321]
//   Event 3: earlier slices land; k2if splits -> atelier-43ls, atelier-zsqd (for k2if)
//            plus unrelated post-cutover follow-up atelier-zmho (blocked by atelier-en75) [98f355815, ca009d5db, aa93f1f6e]
//   Event 4: atelier-43ls and atelier-zsqd land -> k2if becomes unblocked while zmho stays blocked by en75
//
// Compares four strategies across BOTH designs (programmable & fixed):
//   - explicit-unbatched: explicit blockedBy edits, separate backlog branch per item/blocker change
//   - explicit-batched: explicit blockedBy edits, one backlog branch per split event
//   - derived-links: derivedRequiredForBlockers (`requiredFor` on child records) + batched filing
//   - naive-siblings: naiveSiblingBlockers (every unfinished sibling blocks cutover -> zmho false positive!)
//
// All merge and record-write totals are verified directly against Git history
// (`git rev-list --first-parent --merges --count origin/master` and `git log`),
// separating coordination subtotals, common item landings, setup writes, and
// modeled (scripted) human-interruption estimates.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { ActionOffer } from "../engines/types.ts"
import type { StepTrace, VariantOutcome } from "../runner/contract.ts"
import type { CompiledTrialCli } from "../runner/cli-harness.ts"
import { type TrialCheckout, TrialRepo } from "../runner/git-fixture.ts"
import type { DesignKind } from "../runtime/loader.ts"
import { itemYamlPath, serializeYaml } from "../runtime/records.ts"

const EXAMPLES_DIR = join(import.meta.dir, "examples")
const readExample = (rel: string) => readFileSync(join(EXAMPLES_DIR, rel), "utf8")

export type ReplayStrategy = "explicit-unbatched" | "explicit-batched" | "derived-links" | "naive-siblings"

export interface BlockerCheck {
  readonly event: string
  readonly itemId: string
  readonly expectedIds: readonly string[]
  readonly actual: readonly { readonly id: string; readonly reason: string }[]
  readonly exactMatch: boolean
  readonly falsePositives: readonly string[]
  readonly missing: readonly string[]
}

export interface RewriteReplayDetails {
  readonly design: DesignKind
  readonly strategy: ReplayStrategy
  // Coordination breakdown (events 1-3 filing & rulings)
  readonly coordinationNewItems: number
  readonly roundCapRuleWrites: number
  readonly administrativeEdits: number
  readonly conflictResolutionWrites: number
  // Common landings performed during events 3 & 4 (identical across strategies)
  readonly itemLandingRecordWrites: number
  readonly itemLandingMerges: number
  // Common setup before event 1 (3 submit + 3 review writes on atelier-svrd)
  readonly seedRecordWrites: number
  // Git-measured totals across the replay (excluding common seed setup)
  readonly observedMasterItemRecordWrites: number
  readonly observedBranchRecordWritesAfterSeed: number
  readonly observedTotalReplayRecordWrites: number
  readonly coordinationMerges: number
  readonly observedProtectedBaseMerges: number
  readonly conflicts: number
  // Scripted estimate of human interruptions (modeled, not observed live human actions)
  readonly modeledHumanInterruptions: number
  readonly falsePositiveBlockers: number
  readonly directMasterPushRefused: boolean
  readonly roundCapRulingSupported: boolean
  readonly roundCapRefusalReason?: string
  readonly checks: readonly BlockerCheck[]
}

const MISSION = "atelier-lbf7"

function makeItem(spec: Record<string, unknown>): string {
  return serializeYaml({
    kind: "change",
    mission: MISSION,
    ...spec,
  })
}

function readYamlObj(clone: TrialCheckout, id: string): Record<string, unknown> {
  const raw = clone.gitText("show", `HEAD:${itemYamlPath(id)}`)
  return Bun.YAML.parse(raw) as Record<string, unknown>
}

function mergeBacklogBranch(
  lead: TrialCheckout,
  slug: string,
  writes: Readonly<Record<string, string>>,
  message: string,
): { readonly commit: string } {
  lead.fetch()
  lead.gitText("checkout", "-q", "-B", "master", "origin/master")
  lead.gitText("checkout", "-q", "-b", `backlog/${slug}`, "master")
  lead.commit(writes, message)
  lead.gitText("checkout", "-q", "master")
  lead.gitText("merge", "--no-ff", "-q", "-m", `Merge backlog/${slug}: ${message}`, `backlog/${slug}`)
  const commit = lead.head()
  const push = lead.push("master")
  if (!push.ok) {
    throw new Error(`mergeBacklogBranch(${slug}) push failed: ${push.stderr.trim()}`)
  }
  return { commit }
}

function landItemDone(lead: TrialCheckout, id: string, title: string): void {
  lead.fetch()
  lead.gitText("checkout", "-q", "-B", "master", "origin/master")
  const branch = `land-${id}`
  lead.gitText("checkout", "-q", "-b", branch, "master")
  const current = readYamlObj(lead, id)
  lead.commit({ [itemYamlPath(id)]: serializeYaml({ ...current, stage: "done" }) }, `Land ${id} (${title})`)
  lead.gitText("checkout", "-q", "master")
  lead.gitText("merge", "--no-ff", "-q", "-m", `Merge ${id}: done`, branch)
  const push = lead.push("master")
  if (!push.ok) {
    throw new Error(`landItemDone(${id}) push failed: ${push.stderr.trim()}`)
  }
}

function checkBlockers(
  cli: CompiledTrialCli,
  dir: string,
  design: DesignKind,
  event: string,
  itemId: string,
  expectedIds: readonly string[],
): { readonly check: BlockerCheck; readonly cliCall: number } {
  const res = cli.exec<{ blockers?: Array<{ id: string; reason: string }> }>(dir, ["show", itemId], {
    engine: design,
    json: true,
  })
  if (res.code !== 0 || !res.json) {
    throw new Error(`show ${itemId} failed during ${event} (code=${res.code}): ${res.stderr || res.stdout}`)
  }
  const actual = res.json.blockers ?? []
  const actualIds = new Set(actual.map((b) => b.id))
  const expectedSet = new Set(expectedIds)
  const falsePositives = [...actualIds].filter((id) => !expectedSet.has(id)).sort()
  const missing = [...expectedSet].filter((id) => !actualIds.has(id)).sort()
  const allHaveReasons = actual.every((b) => b.reason.trim().length > 0)
  return {
    cliCall: 1,
    check: {
      event,
      itemId,
      expectedIds: [...expectedIds].sort(),
      actual,
      exactMatch: falsePositives.length === 0 && missing.length === 0 && allHaveReasons,
      falsePositives,
      missing,
    },
  }
}

export function runRewriteReplay(
  cli: CompiledTrialCli,
  design: DesignKind,
  strategy: ReplayStrategy,
): { readonly outcome: VariantOutcome; readonly details: RewriteReplayDetails } {
  const useDerived = strategy === "derived-links"
  const useNaive = strategy === "naive-siblings"
  const batched = strategy !== "explicit-unbatched"

  const atelierSource = useDerived
    ? design === "programmable"
      ? readExample("programmable-grouped-delivery.ts")
      : readExample("fixed-derived.ts")
    : useNaive
      ? readExample(`${design}-naive-siblings.ts`)
      : readExample(`${design}-derived.ts`)

  const initialFiles: Record<string, string> = {
    "atelier.ts": atelierSource,
    "rules/blockers.ts": readExample("rules/blockers.ts"),
    [itemYamlPath("atelier-en75")]: serializeYaml({
      id: "atelier-en75",
      kind: "change",
      stage: "open",
      title: "Install atelier 0.12.0 CLI on hosts (human gate)",
      goal: "Human installs the cutover CLI on work hosts.",
    }),
    [itemYamlPath("atelier-gz5j")]: makeItem({
      id: "atelier-gz5j",
      stage: "building",
      implementer: "agent:gz5j",
      implementers: ["agent:gz5j"],
      title: "Record operations (set, drop, close, amendments, override)",
      goal: "Port record operations to TypeScript CLI.",
    }),
    [itemYamlPath("atelier-svrd")]: makeItem({
      id: "atelier-svrd",
      stage: "building",
      implementer: "agent:svrd",
      implementers: ["agent:svrd"],
      title: "Deliver workflow and guidance through project extensions",
      goal: "Run bundled workflows and project extensions.",
    }),
    [itemYamlPath("atelier-2463")]: makeItem({
      id: "atelier-2463",
      stage: "open",
      blockedBy: ["atelier-svrd"],
      title: "Git delivery, push, PR and merge in TypeScript CLI",
      goal: "Ship delivery operations.",
    }),
    [itemYamlPath("atelier-9gat")]: makeItem({
      id: "atelier-9gat",
      stage: "open",
      blockedBy: ["atelier-gz5j"],
      title: "Desk server and UI on shared TypeScript model",
      goal: "Serve Desk from the TypeScript model.",
    }),
    [itemYamlPath("atelier-k2if")]: makeItem({
      id: "atelier-k2if",
      kind: "cutover",
      stage: "open",
      blockedBy: useNaive ? [] : ["atelier-gz5j", "atelier-2463", "atelier-9gat"],
      title: "Validate the cutover, ship the Bun CLI and retire Rust",
      goal: "Rehearse cutover and retire Rust workspace.",
    }),
  }

  const repo = TrialRepo.create(`19s9-replay-${design}-${strategy}`, initialFiles)
  repo.enableProtectedBaseHook()

  const steps: StepTrace[] = []
  const refusals: { action: string; actor: string; reasons: readonly string[] }[] = []
  const checks: BlockerCheck[] = []

  let coordinationNewItems = 0
  let roundCapRuleWrites = 0
  let administrativeEdits = 0
  let conflictResolutionWrites = 0
  let itemLandingRecordWrites = 0
  let itemLandingMerges = 0
  let coordinationMerges = 0
  let seedRecordWrites = 0
  let conflicts = 0
  let modeledHumanInterruptions = 0
  let cliCalls = 0
  let policySource = ""
  let importedFiles: readonly string[] = []
  let directMasterPushRefused = false
  let roundCapRulingSupported = false
  let roundCapCheckedOk = true
  let roundCapRefusalReason: string | undefined

  try {
    const lead = repo.clone("lead")
    const svrdWorker = repo.clone("svrd-worker")
    const reviewer = repo.clone("reviewer")
    cli.exec(lead.dir, ["trust"], { json: true })
    cli.exec(svrdWorker.dir, ["trust"], { json: true })
    cli.exec(reviewer.dir, ["trust"], { json: true })
    cliCalls += 3

    const initialMaster = lead.gitText("rev-parse", "origin/master")

    // Verify simulated protected-base hook rejects a direct non-merge commit to master.
    const probe = repo.clone("probe")
    probe.commit({ "README.probe": "direct push attempt\n" }, "Direct commit to master")
    const directPush = probe.push("master")
    directMasterPushRefused =
      !directPush.ok &&
      directPush.stderr.includes("protected-base") &&
      directPush.stderr.includes("direct unmerged push")
    steps.push({
      actor: "agent:probe",
      checkout: "probe",
      command: "git push origin master (direct unmerged commit)",
      ok: directMasterPushRefused,
      summary: directMasterPushRefused
        ? "refused by simulated protected-base pre-receive hook (direct unmerged push)"
        : `unexpected result: ${directPush.stderr.trim() || "allowed"}`,
    })

    // Seed active branch `atelier-svrd` with 3 review rounds requesting changes (round cap!).
    svrdWorker.gitText("checkout", "-q", "-b", "atelier-svrd", "origin/master")
    for (let round = 1; round <= 3; round++) {
      svrdWorker.commit({ "src/workflow/base.ts": `export const ROUND = ${round}\n` }, `svrd attempt ${round}`)
      const sub = cli.exec(
        svrdWorker.dir,
        ["act", "atelier-svrd", "submit", "--input", JSON.stringify({ summary: `Attempt ${round}` })],
        { actor: "agent:svrd", engine: design, json: true },
      )
      cliCalls++
      if (sub.code !== 0) throw new Error(`failed to seed svrd submit round ${round}: ${sub.stderr || sub.stdout}`)
      seedRecordWrites++
      const pushSub = svrdWorker.push("atelier-svrd")
      if (!pushSub.ok) throw new Error(`failed to push svrd submit round ${round}: ${pushSub.stderr}`)

      reviewer.fetch()
      const actInfo = cli.exec<{ change: { headCommit: string }; policy: { source: string; importedFiles: string[] } }>(
        reviewer.dir,
        ["actions", "atelier-svrd"],
        { actor: "agent:rev", engine: design, json: true },
      )
      cliCalls++
      if (actInfo.code !== 0 || !actInfo.json) throw new Error(`failed to inspect svrd round ${round}`)
      if (!policySource) {
        policySource = actInfo.json.policy.source ?? ""
        importedFiles = actInfo.json.policy.importedFiles ?? []
      }
      const head = actInfo.json.change.headCommit
      const rev = cli.exec(
        reviewer.dir,
        [
          "act",
          "atelier-svrd",
          "review",
          "--input",
          JSON.stringify({
            commit: head,
            verdict: "changes",
            checked: [`Round ${round} base resolution probe`],
            rationale: `Round ${round}: validate can still read branch-chosen base configuration.`,
            omissions: ["none"],
          }),
        ],
        { actor: "agent:rev", engine: design, json: true },
      )
      cliCalls++
      if (rev.code !== 0) throw new Error(`failed to seed svrd review round ${round}: ${rev.stderr || rev.stdout}`)
      seedRecordWrites++
      const pushRev = reviewer.push("atelier-svrd")
      if (!pushRev.ok) throw new Error(`failed to push svrd review round ${round}: ${pushRev.stderr}`)

      svrdWorker.fetch()
      svrdWorker.gitText("checkout", "-q", "atelier-svrd")
      svrdWorker.gitText("merge", "--ff-only", "-q", "origin/atelier-svrd")
    }
    const seedSvrdHead = svrdWorker.head()

    // -------------------------------------------------------------------------
    // EVENT 1: gz5j split (provenance e7cb6b359)
    // New atelier-xzg8 (waits on gz5j; required for k2if)
    // New atelier-6tem (waits on gz5j; required for 2463 and k2if)
    // -------------------------------------------------------------------------
    const xzg8Yaml = makeItem({
      id: "atelier-xzg8",
      stage: "open",
      blockedBy: ["atelier-gz5j"],
      ...(useDerived
        ? {
            requiredFor: "atelier-k2if",
            fields: { requiredForReason: "plan amendments and deferred findings needed before cutover" },
          }
        : {}),
      title: "Plan amendments and deferred findings in TypeScript CLI",
      goal: "Split from atelier-gz5j to keep review size small.",
    })
    const sixTemYaml = makeItem({
      id: "atelier-6tem",
      stage: "open",
      blockedBy: ["atelier-gz5j"],
      ...(useDerived
        ? {
            requiredFor: ["atelier-2463", "atelier-k2if"],
            fields: { requiredForReason: "lead override and check-naming rule called by 2463 merge and cutover" },
          }
        : {}),
      title: "Lead override and round cap in TypeScript CLI",
      goal: "Split from atelier-gz5j; provides check-naming rule for atelier-2463.",
    })

    if (useDerived || useNaive) {
      // Only create the 2 new child files; target items 2463 & k2if stay untouched!
      // (Note: under naive-siblings, 2463 still needs an explicit blocker for 6tem because
      // naiveSiblingBlockers only applies to cutover items — charge that honest admin edit!)
      const writes: Record<string, string> = {
        [itemYamlPath("atelier-xzg8")]: xzg8Yaml,
        [itemYamlPath("atelier-6tem")]: sixTemYaml,
      }
      coordinationNewItems += 2
      if (useNaive) {
        lead.fetch()
        lead.gitText("checkout", "-q", "-B", "master", "origin/master")
        const cur2463 = readYamlObj(lead, "atelier-2463")
        writes[itemYamlPath("atelier-2463")] = serializeYaml({
          ...cur2463,
          blockedBy: [...((cur2463.blockedBy as string[]) ?? []), "atelier-6tem"],
        })
        administrativeEdits += 1
      }
      mergeBacklogBranch(lead, "e1-split-gz5j", writes, "Split atelier-gz5j into xzg8 and 6tem")
      coordinationMerges += 1
    } else if (batched) {
      lead.fetch()
      lead.gitText("checkout", "-q", "-B", "master", "origin/master")
      const cur2463 = readYamlObj(lead, "atelier-2463")
      const curK2if = readYamlObj(lead, "atelier-k2if")
      mergeBacklogBranch(
        lead,
        "e1-split-gz5j",
        {
          [itemYamlPath("atelier-xzg8")]: xzg8Yaml,
          [itemYamlPath("atelier-6tem")]: sixTemYaml,
          [itemYamlPath("atelier-2463")]: serializeYaml({
            ...cur2463,
            blockedBy: [...((cur2463.blockedBy as string[]) ?? []), "atelier-6tem"],
          }),
          [itemYamlPath("atelier-k2if")]: serializeYaml({
            ...curK2if,
            blockedBy: [...((curK2if.blockedBy as string[]) ?? []), "atelier-xzg8", "atelier-6tem"],
          }),
        },
        "Split atelier-gz5j and update explicit blockers on 2463 and k2if",
      )
      coordinationNewItems += 2
      administrativeEdits += 2
      coordinationMerges += 1
    } else {
      // explicit-unbatched: file each slice + update each target's blockedBy separately
      mergeBacklogBranch(lead, "e1-file-xzg8", { [itemYamlPath("atelier-xzg8")]: xzg8Yaml }, "File atelier-xzg8")
      coordinationNewItems += 1
      coordinationMerges += 1
      mergeBacklogBranch(lead, "e1-file-6tem", { [itemYamlPath("atelier-6tem")]: sixTemYaml }, "File atelier-6tem")
      coordinationNewItems += 1
      coordinationMerges += 1
      lead.fetch()
      lead.gitText("checkout", "-q", "-B", "master", "origin/master")
      const cur2463 = readYamlObj(lead, "atelier-2463")
      mergeBacklogBranch(
        lead,
        "e1-block-2463",
        {
          [itemYamlPath("atelier-2463")]: serializeYaml({
            ...cur2463,
            blockedBy: [...((cur2463.blockedBy as string[]) ?? []), "atelier-6tem"],
          }),
        },
        "Block atelier-2463 on atelier-6tem",
      )
      administrativeEdits += 1
      coordinationMerges += 1
      lead.fetch()
      lead.gitText("checkout", "-q", "-B", "master", "origin/master")
      const curK2if = readYamlObj(lead, "atelier-k2if")
      mergeBacklogBranch(
        lead,
        "e1-block-k2if",
        {
          [itemYamlPath("atelier-k2if")]: serializeYaml({
            ...curK2if,
            blockedBy: [...((curK2if.blockedBy as string[]) ?? []), "atelier-xzg8", "atelier-6tem"],
          }),
        },
        "Block atelier-k2if on atelier-xzg8 and atelier-6tem",
      )
      administrativeEdits += 1
      coordinationMerges += 1
    }

    lead.fetch()
    for (const [id, expected] of [
      ["atelier-xzg8", ["atelier-gz5j"]],
      ["atelier-6tem", ["atelier-gz5j"]],
      ["atelier-2463", ["atelier-svrd", "atelier-6tem"]],
      [
        "atelier-k2if",
        useNaive
          ? ["atelier-gz5j", "atelier-svrd", "atelier-2463", "atelier-9gat", "atelier-xzg8", "atelier-6tem"]
          : ["atelier-gz5j", "atelier-2463", "atelier-9gat", "atelier-xzg8", "atelier-6tem"],
      ],
    ] as const) {
      const c = checkBlockers(cli, lead.dir, design, "after-e1-gz5j-split", id, expected)
      cliCalls += c.cliCall
      checks.push(c.check)
    }
    steps.push({
      actor: "lead:lbf7",
      checkout: "lead",
      command: "Event 1: split atelier-gz5j (e7cb6b359)",
      ok: true,
      summary: `newItems=${coordinationNewItems}, adminEdits=${administrativeEdits}, coordMerges=${coordinationMerges}`,
    })

    // -------------------------------------------------------------------------
    // EVENT 2: svrd round-3 cap ruling creating enabler atelier-lg09 (provenance 7189a9321)
    // -------------------------------------------------------------------------
    modeledHumanInterruptions += 1 // modeled estimate: lead ruling at round cap
    const lg09Yaml = makeItem({
      id: "atelier-lg09",
      stage: "open",
      ...(useDerived
        ? {
            requiredFor: "atelier-svrd",
            fields: { requiredForReason: "base-resolution enabler required before atelier-svrd round 4" },
          }
        : {}),
      title: "Resolve the base once in the shared model",
      goal: "Enabler split out of atelier-svrd at the round cap.",
    })

    if (useDerived) {
      // Only create atelier-lg09.yaml; active atelier-svrd.yaml on master is NOT touched!
      mergeBacklogBranch(lead, "e2-file-lg09", { [itemYamlPath("atelier-lg09")]: lg09Yaml }, "File enabler atelier-lg09 for svrd")
      coordinationNewItems += 1
      coordinationMerges += 1
    } else if (batched) {
      lead.fetch()
      lead.gitText("checkout", "-q", "-B", "master", "origin/master")
      const curSvrd = readYamlObj(lead, "atelier-svrd")
      mergeBacklogBranch(
        lead,
        "e2-file-lg09-and-block-svrd",
        {
          [itemYamlPath("atelier-lg09")]: lg09Yaml,
          [itemYamlPath("atelier-svrd")]: serializeYaml({
            ...curSvrd,
            blockedBy: ["atelier-lg09"],
          }),
        },
        "File atelier-lg09 and block atelier-svrd explicitly",
      )
      coordinationNewItems += 1
      administrativeEdits += 1
      coordinationMerges += 1
    } else {
      mergeBacklogBranch(lead, "e2-file-lg09", { [itemYamlPath("atelier-lg09")]: lg09Yaml }, "File enabler atelier-lg09")
      coordinationNewItems += 1
      coordinationMerges += 1
      lead.fetch()
      lead.gitText("checkout", "-q", "-B", "master", "origin/master")
      const curSvrd = readYamlObj(lead, "atelier-svrd")
      mergeBacklogBranch(
        lead,
        "e2-block-svrd",
        {
          [itemYamlPath("atelier-svrd")]: serializeYaml({
            ...curSvrd,
            blockedBy: ["atelier-lg09"],
          }),
        },
        "Block atelier-svrd on atelier-lg09",
      )
      administrativeEdits += 1
      coordinationMerges += 1
    }

    // Active `atelier-svrd` branch now merges `origin/master` to pick up the lead's ruling/enabler!
    // Under explicit blockers, `.atelier/items/atelier-svrd.yaml` was modified BOTH on master
    // (blockedBy: [atelier-lg09]) and on branch `atelier-svrd` (round-3 review) -> REAL GIT MERGE CONFLICT!
    svrdWorker.fetch()
    svrdWorker.gitText("checkout", "-q", "atelier-svrd")
    const svrdMergeMaster = svrdWorker.git("merge", "--no-edit", "origin/master")
    if (!svrdMergeMaster.ok) {
      const unmerged = svrdWorker
        .gitText("diff", "--name-only", "--diff-filter=U")
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
      if (unmerged.length !== 1 || unmerged[0] !== itemYamlPath("atelier-svrd")) {
        throw new Error(
          `Expected merge conflict specifically on ${itemYamlPath("atelier-svrd")}, got unmerged=[${unmerged.join(", ")}] stderr=${svrdMergeMaster.stderr.trim()}`,
        )
      }
      conflicts += 1
      conflictResolutionWrites += 1
      modeledHumanInterruptions += 1 // modeled estimate: manual conflict resolution on svrd branch
      // Resolve conflict preserving branch review state + master's blockedBy, then commit merge.
      const branchSvrd = Bun.YAML.parse(svrdWorker.gitText("show", "HEAD:.atelier/items/atelier-svrd.yaml")) as Record<string, unknown>
      svrdWorker.writeFile(
        itemYamlPath("atelier-svrd"),
        serializeYaml({ ...branchSvrd, blockedBy: ["atelier-lg09"] }),
      )
      svrdWorker.gitText("add", itemYamlPath("atelier-svrd"))
      svrdWorker.gitText("commit", "-q", "-m", "Resolve merge conflict on atelier-svrd.yaml after explicit blocker edit")
      const pushResolved = svrdWorker.push("atelier-svrd")
      if (!pushResolved.ok) throw new Error(`push after conflict resolution failed: ${pushResolved.stderr}`)
    } else {
      const pushClean = svrdWorker.push("atelier-svrd")
      if (!pushClean.ok) throw new Error(`push after clean merge failed: ${pushClean.stderr}`)
    }

    // Test round-cap ruling action on `atelier-svrd` (programmable vs fixed contrast on derived-links).
    if (useDerived) {
      lead.fetch()
      const preRuleActions = cli.exec<{ actions: ActionOffer[] }>(svrdWorker.dir, ["actions", "atelier-svrd"], {
        actor: "agent:svrd",
        engine: design,
        json: true,
      })
      cliCalls++
      const preSubmitOffer = preRuleActions.json?.actions.find((a) => a.action === "submit")

      if (design === "programmable") {
        const preRuleSubmit = cli.exec<{ refused?: boolean; reasons?: string[] }>(
          svrdWorker.dir,
          ["act", "atelier-svrd", "submit", "--input", JSON.stringify({ summary: "Round 4 without ruling" })],
          { actor: "agent:svrd", engine: design, json: true },
        )
        cliCalls++
        const submitRefusedAtCap =
          preSubmitOffer?.allowed === false &&
          Boolean(preSubmitOffer.reasons.some((r) => r.includes("round-cap-ruling"))) &&
          preRuleSubmit.code === 1 &&
          preRuleSubmit.json?.refused === true &&
          Boolean(preRuleSubmit.json?.reasons?.some((r) => r.includes("round-cap-ruling")))
        if (preRuleSubmit.code === 1) {
          refusals.push({
            action: "submit",
            actor: "agent:svrd",
            reasons: preRuleSubmit.json?.reasons ?? [],
          })
        }
        const ruleCall = cli.exec<{ ok?: boolean; reasons?: string[] }>(
          lead.dir,
          [
            "act",
            "atelier-svrd",
            "rule",
            "--input",
            JSON.stringify({
              ruling: "Fix base resolution at the cause via enabler atelier-lg09 before round 4.",
              enabler: "atelier-lg09",
            }),
          ],
          { actor: "lead:lbf7", engine: design, json: true },
        )
        cliCalls++
        const pushRule = ruleCall.code === 0 ? lead.push("atelier-svrd") : { ok: false, stderr: "" }
        roundCapRulingSupported = submitRefusedAtCap && ruleCall.code === 0 && pushRule.ok
        roundCapCheckedOk = roundCapRulingSupported
        if (ruleCall.code === 0 && pushRule.ok) {
          roundCapRuleWrites += 1
        }
      } else {
        // Fixed lifecycle has no round-cap guard (submit stays allowed) and refuses unknown action `rule`.
        const ruleCall = cli.exec<{ refused?: boolean; reasons?: string[] }>(
          lead.dir,
          [
            "act",
            "atelier-svrd",
            "rule",
            "--input",
            JSON.stringify({
              ruling: "Fix base resolution at the cause via enabler atelier-lg09 before round 4.",
              enabler: "atelier-lg09",
            }),
          ],
          { actor: "lead:lbf7", engine: design, json: true },
        )
        cliCalls++
        roundCapRefusalReason = ruleCall.json?.reasons?.find((r) => r.includes('unknown action "rule"')) ?? ""
        const fixedRefusedRuleCorrectly =
          preSubmitOffer?.allowed === true &&
          ruleCall.code === 1 &&
          ruleCall.json?.refused === true &&
          roundCapRefusalReason.includes('unknown action "rule"')
        roundCapRulingSupported = false
        roundCapCheckedOk = fixedRefusedRuleCorrectly
        refusals.push({
          action: "rule",
          actor: "lead:lbf7",
          reasons: ruleCall.json?.reasons ?? [],
        })
      }
    }

    lead.fetch()
    // Measure actual Git branch record writes on origin/atelier-svrd after seeding (before branch deletion).
    const svrdCommitsAfterSeed = lead
      .gitText("rev-list", "--first-parent", `${seedSvrdHead}..origin/atelier-svrd`)
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
    let observedBranchRecordWritesAfterSeed = 0
    for (const c of svrdCommitsAfterSeed) {
      const changed = lead.gitText("diff", "--name-only", `${c}^1`, c, "--", itemYamlPath("atelier-svrd"))
      if (changed.trim() === itemYamlPath("atelier-svrd")) {
        observedBranchRecordWritesAfterSeed += 1
      }
    }

    const svrdCheck = checkBlockers(cli, lead.dir, design, "after-e2-svrd-ruling", "atelier-svrd", ["atelier-lg09"])
    cliCalls += svrdCheck.cliCall
    checks.push(svrdCheck.check)
    steps.push({
      actor: "lead:lbf7",
      checkout: "lead",
      command: "Event 2: svrd round-cap ruling -> atelier-lg09 (7189a9321)",
      ok: svrdCheck.check.exactMatch && roundCapCheckedOk,
      summary: `svrd blockers=[${svrdCheck.check.actual.map((b) => b.id).join(",")}], conflicts=${conflicts}, roundCapAction=${roundCapRulingSupported}`,
    })

    // -------------------------------------------------------------------------
    // EVENT 3: Earlier slices land; k2if splits into cutover slices (43ls, zsqd)
    // plus unrelated post-cutover follow-up atelier-zmho (waits on en75, NOT for k2if)
    // Provenance: 98f355815, ca009d5db, aa93f1f6e
    // -------------------------------------------------------------------------
    for (const doneId of [
      "atelier-gz5j",
      "atelier-lg09",
      "atelier-svrd",
      "atelier-xzg8",
      "atelier-6tem",
      "atelier-2463",
      "atelier-9gat",
    ]) {
      landItemDone(lead, doneId, "earlier slice")
      itemLandingRecordWrites += 1
      itemLandingMerges += 1
      // Remove merged branch refs so `show` reads the landed master state.
      lead.deleteRemoteBranch(doneId)
      lead.git("branch", "-D", doneId)
    }

    const slice43ls = makeItem({
      id: "atelier-43ls",
      stage: "open",
      ...(useDerived
        ? {
            requiredFor: "atelier-k2if",
            fields: { requiredForReason: "build, install command and release workflow required for cutover" },
          }
        : {}),
      title: "Build, install command and release workflow",
      goal: "Split out of atelier-k2if cutover.",
    })
    const sliceZsqd = makeItem({
      id: "atelier-zsqd",
      stage: "open",
      blockedBy: ["atelier-43ls"],
      ...(useDerived
        ? {
            requiredFor: "atelier-k2if",
            fields: { requiredForReason: "remove retired Rust workspace before final cutover validation" },
          }
        : {}),
      title: "Remove the Rust workspace after parity freeze",
      goal: "Split out of atelier-k2if cutover.",
    })
    const followUpZmho = makeItem({
      id: "atelier-zmho",
      stage: "open",
      blockedBy: ["atelier-en75"],
      // Deliberately NOT requiredFor atelier-k2if: post-cutover follow-up waiting on human install en75!
      title: "Rewrite Agent Factory skill for Bun commands once hosts run it",
      goal: "Post-cutover follow-up waiting on human host rollout (atelier-en75).",
    })

    if (useDerived || useNaive) {
      mergeBacklogBranch(
        lead,
        "e3-split-k2if",
        {
          [itemYamlPath("atelier-43ls")]: slice43ls,
          [itemYamlPath("atelier-zsqd")]: sliceZsqd,
          [itemYamlPath("atelier-zmho")]: followUpZmho,
        },
        "Split atelier-k2if into 43ls, zsqd and post-cutover follow-up zmho",
      )
      coordinationNewItems += 3
      coordinationMerges += 1
    } else if (batched) {
      lead.fetch()
      lead.gitText("checkout", "-q", "-B", "master", "origin/master")
      const curK2if = readYamlObj(lead, "atelier-k2if")
      mergeBacklogBranch(
        lead,
        "e3-split-k2if",
        {
          [itemYamlPath("atelier-43ls")]: slice43ls,
          [itemYamlPath("atelier-zsqd")]: sliceZsqd,
          [itemYamlPath("atelier-zmho")]: followUpZmho,
          [itemYamlPath("atelier-k2if")]: serializeYaml({
            ...curK2if,
            blockedBy: ["atelier-43ls", "atelier-zsqd"],
          }),
        },
        "Split atelier-k2if and update explicit blockedBy on k2if",
      )
      coordinationNewItems += 3
      administrativeEdits += 1
      coordinationMerges += 1
    } else {
      mergeBacklogBranch(lead, "e3-file-43ls", { [itemYamlPath("atelier-43ls")]: slice43ls }, "File atelier-43ls")
      coordinationNewItems += 1
      coordinationMerges += 1
      mergeBacklogBranch(lead, "e3-file-zsqd", { [itemYamlPath("atelier-zsqd")]: sliceZsqd }, "File atelier-zsqd")
      coordinationNewItems += 1
      coordinationMerges += 1
      mergeBacklogBranch(lead, "e3-file-zmho", { [itemYamlPath("atelier-zmho")]: followUpZmho }, "File atelier-zmho")
      coordinationNewItems += 1
      coordinationMerges += 1
      lead.fetch()
      lead.gitText("checkout", "-q", "-B", "master", "origin/master")
      const curK2if = readYamlObj(lead, "atelier-k2if")
      mergeBacklogBranch(
        lead,
        "e3-block-k2if",
        {
          [itemYamlPath("atelier-k2if")]: serializeYaml({
            ...curK2if,
            blockedBy: ["atelier-43ls", "atelier-zsqd"],
          }),
        },
        "Update atelier-k2if explicit prerequisites to 43ls and zsqd",
      )
      administrativeEdits += 1
      coordinationMerges += 1
    }

    lead.fetch()
    for (const [id, expected] of [
      ["atelier-zsqd", ["atelier-43ls"]],
      ["atelier-zmho", ["atelier-en75"]],
      // Genuine blockers for k2if are ONLY 43ls and zsqd — NEVER zmho!
      ["atelier-k2if", ["atelier-43ls", "atelier-zsqd"]],
    ] as const) {
      const c = checkBlockers(cli, lead.dir, design, "after-e3-k2if-split", id, expected)
      cliCalls += c.cliCall
      checks.push(c.check)
    }

    // -------------------------------------------------------------------------
    // EVENT 4: atelier-43ls and atelier-zsqd land -> k2if should have 0 blockers!
    // (Under naive-siblings, atelier-zmho STILL falsely blocks k2if!)
    // -------------------------------------------------------------------------
    landItemDone(lead, "atelier-43ls", "build & install")
    itemLandingRecordWrites += 1
    itemLandingMerges += 1
    landItemDone(lead, "atelier-zsqd", "remove rust workspace")
    itemLandingRecordWrites += 1
    itemLandingMerges += 1
    lead.fetch()

    const k2ifFinal = checkBlockers(cli, lead.dir, design, "after-e4-prereqs-done", "atelier-k2if", [])
    cliCalls += k2ifFinal.cliCall
    checks.push(k2ifFinal.check)
    const zmhoFinal = checkBlockers(cli, lead.dir, design, "after-e4-prereqs-done", "atelier-zmho", ["atelier-en75"])
    cliCalls += zmhoFinal.cliCall
    checks.push(zmhoFinal.check)

    // Measure actual Git totals directly from origin/master and verify against breakdown!
    const observedProtectedBaseMerges = Number(
      lead.gitText("rev-list", "--first-parent", "--merges", "--count", "origin/master"),
    )
    const observedMasterItemRecordWrites = lead
      .gitText("log", "--no-merges", "--name-only", "--format=", `${initialMaster}..origin/master`, "--", ".atelier/items/")
      .split("\n")
      .map((s) => s.trim())
      .filter((p) => /^\.atelier\/items\/[^/]+\.yaml$/.test(p)).length
    const observedTotalReplayRecordWrites = observedMasterItemRecordWrites + observedBranchRecordWritesAfterSeed

    const totalsMatchGit =
      observedProtectedBaseMerges === coordinationMerges + itemLandingMerges &&
      observedMasterItemRecordWrites === coordinationNewItems + administrativeEdits + itemLandingRecordWrites &&
      observedBranchRecordWritesAfterSeed === conflictResolutionWrites + roundCapRuleWrites

    const falsePositiveBlockers = checks.reduce((sum, c) => sum + c.falsePositives.length, 0)

    // Note: for `naive-siblings`, we expect falsePositiveBlockers > 0 (exhibiting the
    // exact failure mode from design.md). For the three genuine strategies, every check must match!
    const allChecksExact = checks.every((c) => c.exactMatch)
    const passed = useNaive
      ? directMasterPushRefused &&
        totalsMatchGit &&
        k2ifFinal.check.falsePositives.includes("atelier-zmho") &&
        falsePositiveBlockers >= 2
      : directMasterPushRefused && totalsMatchGit && roundCapCheckedOk && allChecksExact && falsePositiveBlockers === 0

    steps.push({
      actor: "lead:lbf7",
      checkout: "lead",
      command: `Event 3 & 4: k2if split + prereqs land (${strategy})`,
      ok: passed,
      summary: `final k2if blockers=[${k2ifFinal.check.actual.map((b) => b.id).join(",")}], gitMerges=${observedProtectedBaseMerges} (${coordinationMerges} coord + ${itemLandingMerges} landings), gitWrites=${observedTotalReplayRecordWrites}, conflicts=${conflicts}`,
    })

    return {
      outcome: {
        design,
        variant: `rewrite-replay/${strategy}`,
        passed,
        policySource,
        importedFiles,
        steps,
        refusals,
        metrics: {
          recordWrites: observedTotalReplayRecordWrites,
          merges: observedProtectedBaseMerges,
          conflicts,
          cliCalls,
          refusals: refusals.length,
          humanInterruptions: modeledHumanInterruptions,
        },
      },
      details: {
        design,
        strategy,
        coordinationNewItems,
        roundCapRuleWrites,
        administrativeEdits,
        conflictResolutionWrites,
        itemLandingRecordWrites,
        itemLandingMerges,
        seedRecordWrites,
        observedMasterItemRecordWrites,
        observedBranchRecordWritesAfterSeed,
        observedTotalReplayRecordWrites,
        coordinationMerges,
        observedProtectedBaseMerges,
        conflicts,
        modeledHumanInterruptions,
        falsePositiveBlockers,
        directMasterPushRefused,
        roundCapRulingSupported,
        ...(roundCapRefusalReason ? { roundCapRefusalReason } : {}),
        checks,
      },
    }
  } finally {
    repo.dispose()
  }
}
