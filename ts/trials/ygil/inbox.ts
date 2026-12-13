// Unified Trial Inbox for the `atelier-ygil` attention trial (architecture.md).
// Combines two real clients on disposable copies:
//   1. Real Atelier `Desk` (`ts/packages/desk/src/server.ts`) serving a disposable
//      v3 Git repository with a proposed plan (`t-p9`) waiting on human go-ahead.
//   2. Real standalone compiled `atelier-trial` CLI serving a disposable Drydock
//      Git repository with the Lance cooling design question (`lance-cooling`),
//      paired with a disposable Kiln ADE local state store (`DisposableAdeStore`).
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { Effect } from "effect"
import { Git, bodyOf, checkGoAhead } from "../../packages/core/src/index.ts"
import { Fixture } from "../../packages/core/test/fixture.ts"
import { FakeGitHub } from "../../packages/delivery/test/fake-forge.ts"
import { parseConfig } from "../../packages/desk/src/config.ts"
import { type Forge, GitHubForge, forgeWrites } from "../../packages/desk/src/forge.ts"
import { APP_HEADER, Desk } from "../../packages/desk/src/server.ts"
import type { CompiledTrialCli } from "../runner/cli-harness.ts"
import { TrialCheckout, TrialRepo } from "../runner/git-fixture.ts"
import { gitText, readFileAt } from "../runtime/git.ts"
import { itemYamlPath, serializeYaml } from "../runtime/records.ts"
import {
  type AdeDraftPin,
  type AdeLocation,
  DisposableAdeStore,
  SANITIZED_LANCE_BLUEPRINT_V1,
  SANITIZED_LANCE_BLUEPRINT_V2,
  SANITIZED_MAKER_KIT_V1,
  SANITIZED_SIM_CHECKER_V1,
  type UnsavedResponseDraft,
  buildAdeDeepLink,
  buildSimCheckerResult,
} from "./kiln-ade.ts"

const PLAN_BODY = `## Why

Coordinate Drydock ship decisions alongside engineering plans in one inbox.

## Outcome

A single inbox names who can act, what waits, why, and the exact version being judged.

## Success criteria

- Stale responses are refused at the write target without discarding unsaved work.
- Direct and relayed answers are distinguished honestly.

## Scope

Disposable trial copy only.

## Authority

Human authorization required before merging the proposed plan.
`

export interface InboxEntry {
  readonly id: string
  readonly source: "atelier-desk" | "drydock-trial"
  readonly kind: string
  readonly title: string
  readonly stage: string
  readonly whoCanAct: readonly string[]
  readonly whatWaits: string
  readonly why: string
  readonly versionJudging: {
    readonly commit: string
    readonly subjectRevision: string
    readonly freshness: "fresh" | "stale" | "unknown"
    readonly determinedBy: string
  }
  readonly writeTarget: string
  readonly adeLink?: string
  readonly unsavedDraft?: UnsavedResponseDraft
  readonly uncommittedPins?: readonly AdeDraftPin[]
}

export interface RespondResult {
  readonly status: number
  readonly ok: boolean
  readonly conflict: boolean
  readonly writeTarget: string
  readonly expectedRevision: string
  readonly liveRevision: string
  readonly draftPreserved: boolean
  readonly uncommittedPinsPreserved: boolean
  readonly channel: "direct" | "relayed"
  readonly relayedBy?: string
  readonly attributedTo?: string
  readonly authorityNotice: string
  readonly commit?: string
  readonly message: string
}

export interface RecoveredPlanAuthorization {
  readonly ok: boolean
  readonly planId: string
  readonly branchTip: string | null
  readonly authorizedCommit: string | null
  readonly authorizedBy: string | null
  readonly relayedBy: string | null
  readonly authorizedAt: string | null
  readonly direction: string | null
  readonly validCount: number
  readonly invalidLines: readonly string[]
  readonly error?: string
}

export interface AgentRecoveryReport {
  readonly checkoutUsed: string
  readonly adeStoreAccessible: false
  readonly recovered: {
    readonly lanceQuestion: {
      readonly id: string
      readonly stage: string
      readonly decidedRevision: string
      readonly selectedChoice: string
      readonly decidedBy: string
      readonly channel: string
      readonly adeLink: string
      readonly rationale: string
      readonly historyCount: number
      readonly channelsRecorded: readonly string[]
    }
    readonly planAuthorization: {
      readonly planId: string
      readonly authorizedCommit: string
      readonly authorizedBy: string
      readonly relayedBy: string | null
      readonly authorizedAt: string
      readonly direction: string
      readonly branchTip: string
      readonly matchesSubmittedTarget: boolean
    }
  }
  readonly negativeRecoveryChecks: {
    readonly missingAuthorizationRejected: boolean
  }
  readonly invisibleWithoutAde: readonly string[]
  readonly uncertainties: {
    readonly authority: readonly string[]
    readonly evidence: readonly string[]
    readonly updateConflicts: readonly string[]
  }
}

export interface AttentionTrialOutcome {
  readonly inboxInitial: readonly InboxEntry[]
  readonly adeLinkOpened: { readonly url: string; readonly parsed: AdeLocation; readonly openFlags: number }
  readonly movedDraftPin: AdeDraftPin
  readonly lanceRaceRefusal: RespondResult
  readonly lanceCliStaleRefusal: { readonly code: number; readonly reasons: readonly string[] }
  readonly planRaceRefusal: RespondResult
  readonly lanceDirectDecision: RespondResult
  readonly lanceRelayedFollowup: RespondResult
  readonly planAuthorization: RespondResult
  readonly localIdentitySpoofDemo: {
    readonly deskAcceptedLoopbackHeaderWithoutHumanProof: boolean
    readonly cliAcceptedActorFlagWithoutHumanProof: boolean
    readonly note: string
  }
  readonly interruptions: {
    readonly bundledInboxInitialTouch: number
    readonly raceRetryTouch: number
    readonly totalBundled: number
    readonly unbundledSeparateToolsEstimate: number
  }
  readonly agentRecoveryWithoutAde: AgentRecoveryReport
  readonly clientClassification: {
    readonly realClientsOnCopies: readonly string[]
    readonly simulatedAde: readonly string[]
    readonly fixtureOnlyInteractions: readonly string[]
  }
}

/**
 * Independently recover a plan's authorization strictly from a Git clone's
 * records using `@atelier/core`'s `checkGoAhead` parser/verifier. Takes zero
 * inbox, Desk, or ADE client state so retained client objects cannot
 * manufacture a recovered commit or attribution.
 */
export async function recoverPlanAuthorizationFromClone(
  cloneDir: string,
  planId: string,
  ref = `refs/remotes/origin/${planId}`,
): Promise<RecoveredPlanAuthorization> {
  let branchTip: string
  try {
    branchTip = gitText(cloneDir, ["rev-parse", "--verify", `${ref}^{commit}`])
  } catch (err) {
    return {
      ok: false,
      planId,
      branchTip: null,
      authorizedCommit: null,
      authorizedBy: null,
      relayedBy: null,
      authorizedAt: null,
      direction: null,
      validCount: 0,
      invalidLines: [],
      error: err instanceof Error ? err.message : String(err),
    }
  }

  const missionPath = `.atelier/missions/${planId}/mission.md`
  const missionMd = readFileAt(cloneDir, branchTip, missionPath)
  if (!missionMd) {
    return {
      ok: false,
      planId,
      branchTip,
      authorizedCommit: null,
      authorizedBy: null,
      relayedBy: null,
      authorizedAt: null,
      direction: null,
      validCount: 0,
      invalidLines: [],
      error: `${missionPath} not found at ${branchTip}`,
    }
  }

  let body: string
  try {
    body = bodyOf(missionMd)
  } catch (err) {
    return {
      ok: false,
      planId,
      branchTip,
      authorizedCommit: null,
      authorizedBy: null,
      relayedBy: null,
      authorizedAt: null,
      direction: null,
      validCount: 0,
      invalidLines: [],
      error: err instanceof Error ? err.message : String(err),
    }
  }

  const check = await Effect.runPromise(checkGoAhead(new Git(cloneDir), missionPath, body))
  if (check.invalid.length > 0 || !check.covering) {
    return {
      ok: false,
      planId,
      branchTip,
      authorizedCommit: null,
      authorizedBy: null,
      relayedBy: null,
      authorizedAt: null,
      direction: null,
      validCount: check.given,
      invalidLines: check.invalid,
      error:
        check.invalid.length > 0
          ? `invalid go-ahead line(s): ${check.invalid.join("; ")}`
          : `no covering go-ahead found in ${missionPath} at ${branchTip.slice(0, 12)}`,
    }
  }

  return {
    ok: true,
    planId,
    branchTip,
    authorizedCommit: check.covering.commit,
    authorizedBy: check.covering.from,
    relayedBy: check.covering.relayedBy,
    authorizedAt: check.covering.at,
    direction: check.covering.direction,
    validCount: check.given,
    invalidLines: [],
  }
}

function readExample(relPath: string): string {
  return readFileSync(join(import.meta.dir, "examples", relPath), "utf8")
}

async function deskReq(
  desk: Desk,
  path: string,
  init: RequestInit = {},
): Promise<{ readonly status: number; readonly body: Record<string, unknown> }> {
  const headers = new Headers(init.headers)
  if (!headers.has("host")) headers.set("host", "localhost:3780")
  const res = await desk.handle(new Request(`http://localhost:3780${path}`, { ...init, headers }))
  const text = await res.text()
  let body: Record<string, unknown> = {}
  try {
    body = JSON.parse(text) as Record<string, unknown>
  } catch {
    body = { raw: text }
  }
  return { status: res.status, body }
}

/**
 * Runs the full `architecture.md` Attention trial end-to-end on disposable copies
 * using real Atelier `Desk` + compiled `atelier-trial` CLI + local HTTP Trial Inbox
 * + disposable Kiln ADE store, then runs a clean-clone Git-only agent recovery check.
 */
export async function runAttentionTrial(cli: CompiledTrialCli): Promise<AttentionTrialOutcome> {
  const prevGitConfigCount = process.env.GIT_CONFIG_COUNT
  const prevGitConfigKey0 = process.env.GIT_CONFIG_KEY_0
  const prevGitConfigVal0 = process.env.GIT_CONFIG_VALUE_0
  process.env.GIT_CONFIG_COUNT = "1"
  process.env.GIT_CONFIG_KEY_0 = "url./nonexistent/github/.insteadOf"
  process.env.GIT_CONFIG_VALUE_0 = "https://github.com/"

  const adeStateDir = mkdtempSync(join(tmpdir(), "atelier-ygil-ade-"))
  const deskStateDir = mkdtempSync(join(tmpdir(), "atelier-ygil-desk-state-"))
  const recoveryRoot = mkdtempSync(join(tmpdir(), "atelier-ygil-recovery-"))

  // 1. Disposable Atelier v3 copy served by the REAL Desk server (with FakeGitHub bare forge).
  const deskFixture = Fixture.withOrigin()
  const fakeGh = new FakeGitHub(`${deskFixture.dir}-origin.git`)
  deskFixture.git("remote", "set-url", "origin", fakeGh.url)
  deskFixture.git("config", `url.${fakeGh.bare}.insteadOf`, fakeGh.url)
  deskFixture
    .mission("t-m1", { lead: "lead", body: PLAN_BODY })
    .item("t-a1", { mission: "t-m1" })
    .commit("Seed agreed mission t-m1")
  deskFixture.git("push", "-q", "origin", "master")
  const planCommitV1 = deskFixture.onBranch("t-p9", (x) => {
    x.mission("t-p9", { body: PLAN_BODY }).item("t-q8", { mission: "t-p9" })
  })
  deskFixture.git("push", "-q", "origin", "t-p9")
  deskFixture.git("fetch", "-q", "origin")
  fakeGh.open("t-p9")

  const deskRepoName = basename(deskFixture.dir)
  const forge: Forge = {
    listPullRequests: async () => [],
    checks: async () => [],
    writes: forgeWrites(new GitHubForge(fakeGh.transport)),
  }
  const desk = new Desk(
    parseConfig(
      { caller: "human", repos: [deskFixture.dir], fetch_seconds: 0, state: deskStateDir },
      "/nowhere/desk.toml",
    ),
    { forge, builtFrom: "atelier-ygil-trial" },
  )

  // 2. Disposable Drydock Git repository served via compiled `atelier-trial` CLI.
  const simV1 = buildSimCheckerResult({
    target: "lance",
    blueprintPath: "src/ships/fleet/lance.ts",
    blueprintText: SANITIZED_LANCE_BLUEPRINT_V1,
    toolText: SANITIZED_SIM_CHECKER_V1,
    makerKitPath: "src/ships/maker-kit/ironvane.ts",
    makerKitText: SANITIZED_MAKER_KIT_V1,
    passed: true,
    tracksMakerKit: false,
  })

  const drydockRepo = TrialRepo.create(
    "drydock-attention",
    {
      "atelier.ts": readExample("drydock/atelier-linked.ts"),
      "drydock.ts": readExample("drydock/drydock.ts"),
      "src/ships/fleet/lance.ts": SANITIZED_LANCE_BLUEPRINT_V1,
      "src/ships/maker-kit/ironvane.ts": SANITIZED_MAKER_KIT_V1,
      "tools/sim-checker/check.ts": SANITIZED_SIM_CHECKER_V1,
      ".kiln/results/sim-checker/result.json": `${JSON.stringify(simV1, null, 2)}\n`,
      [itemYamlPath("lance-cooling")]: serializeYaml({
        id: "lance-cooling",
        kind: "design-question",
        stage: "open",
        title: "Approve Lance dual-train cooling loop redesign",
        goal: "Review the redesigned vital cooling loop and split hot loop on the Lance corvette before game integration.",
        fields: {
          assetId: "lance",
          blueprint: "src/ships/fleet/lance.ts",
          makerKit: "src/ships/maker-kit/ironvane.ts",
          recordedMakerKitDigest: simV1.makerKitDigest,
          openFlags: ["FLG-lance-cooling"],
        },
      }),
    },
    "atelier-ygil-drydock-attn-",
  )

  const humanDrydock = drydockRepo.clone("human-inbox")
  const agentDrydock = drydockRepo.clone("agent-shipwright")
  cli.exec(humanDrydock.dir, ["trust"], { json: true })
  cli.exec(agentDrydock.dir, ["trust"], { json: true })

  // Disposable ADE local store (outside Git!)
  const adeStore = new DisposableAdeStore(adeStateDir, "drydock")

  const readLiveLance = (): {
    readonly commit: string
    readonly digest: string
    readonly stage: string
    readonly freshness: "fresh" | "stale" | "unknown"
    readonly determinedBy: string
    readonly adeLink: string
  } => {
    humanDrydock.fetch()
    // Fast-forward master/lance-cooling view if remote advanced
    const actionsRes = cli.exec<{
      readonly stage: string
      readonly located: { readonly commit: string }
      readonly actions: readonly {
        readonly action: string
        readonly guidance: readonly string[]
      }[]
    }>(humanDrydock.dir, ["actions", "lance-cooling"], { actor: "design-owner:sumeet", json: true })
    if (actionsRes.code !== 0 || !actionsRes.json) {
      throw new Error(`failed to query lance-cooling actions: ${actionsRes.stdout} ${actionsRes.stderr}`)
    }
    const decideOffer = actionsRes.json.actions.find((a) => a.action === "decide")
    const guidance = decideOffer?.guidance ?? []
    const revLine = guidance.find((l) => l.startsWith("Current subject revision: ")) ?? ""
    const digest = revLine.replace("Current subject revision: ", "").trim()
    const freshLine = guidance.find((l) => l.startsWith("Freshness: ")) ?? ""
    const freshness: "fresh" | "stale" | "unknown" = freshLine.includes("Freshness: fresh")
      ? "fresh"
      : freshLine.includes("Freshness: unknown")
        ? "unknown"
        : "stale"
    const byMatch = /\[by ([^\]]+)\]/.exec(freshLine)
    const determinedBy = byMatch?.[1] ?? "kiln:asset-digest"
    const adeLink = buildAdeDeepLink("http://127.0.0.1:4173", {
      experience: "drydock",
      perspective: "stage",
      target: "lance",
      stageMode: "review",
      part: "cooling-loop",
      flag: "FLG-lance-cooling",
      proposal: digest,
    })
    return {
      commit: actionsRes.json.located.commit,
      digest,
      stage: actionsRes.json.stage,
      freshness,
      determinedBy,
      adeLink,
    }
  }

  const readLivePlan = async (): Promise<{
    readonly commit: string
    readonly title: string
    readonly stage: string
    readonly why: string
  }> => {
    deskFixture.git("fetch", "-q", "origin")
    const { body } = await deskReq(desk, `/api/repos/${deskRepoName}/missions/t-p9`)
    const mission = body.mission as { readonly title?: string; readonly state?: string } | undefined
    const tip = gitText(deskFixture.dir, ["rev-parse", "refs/remotes/origin/t-p9"])
    return {
      commit: tip,
      title: mission?.title ?? "Proposed mission plan t-p9",
      stage: mission?.state ?? "proposed",
      why: "Proposed mission plan awaits human authorization on its exact commit before execution.",
    }
  }

  const buildInboxEntries = async (): Promise<readonly InboxEntry[]> => {
    const [plan, lance] = await Promise.all([readLivePlan(), Promise.resolve(readLiveLance())])
    const ade = adeStore.read()
    const lancePins = Object.values(ade.pins).filter((p) => p.assetId === "lance")
    const entries: InboxEntry[] = [
      {
        id: "t-p9",
        source: "atelier-desk",
        kind: "mission-plan",
        title: plan.title,
        stage: plan.stage,
        whoCanAct: ["human"],
        whatWaits: "Mission plan t-p9 awaits go-ahead before items can start.",
        why: plan.why,
        versionJudging: {
          commit: plan.commit,
          subjectRevision: plan.commit,
          freshness: "fresh",
          determinedBy: "atelier-desk:git-head",
        },
        writeTarget: `atelier-desk (POST /api/action -> origin/t-p9:.atelier/missions/t-p9/mission.md)`,
        ...(ade.drafts["t-p9"] ? { unsavedDraft: ade.drafts["t-p9"] } : {}),
      },
      {
        id: "lance-cooling",
        source: "drydock-trial",
        kind: "design-question",
        title: "Approve Lance dual-train cooling loop redesign",
        stage: lance.stage,
        whoCanAct: ["design-owner"],
        whatWaits: "Lance patrol corvette cooling topology awaits design-owner judgment.",
        why: "Cooling loop was split into two hot loops with dual-train heat exchangers; game integration waits on approval.",
        versionJudging: {
          commit: lance.commit,
          subjectRevision: lance.digest,
          freshness: lance.freshness,
          determinedBy: lance.determinedBy,
        },
        writeTarget: `atelier-trial CLI (branch lance-cooling:.atelier/items/lance-cooling.yaml + decisions sidecar) & simulated ADE store (ade-store.json)`,
        adeLink: lance.adeLink,
        ...(ade.drafts["lance-cooling"] ? { unsavedDraft: ade.drafts["lance-cooling"] } : {}),
        uncommittedPins: lancePins,
      },
    ]
    return entries
  }

  // 3. Real local HTTP Trial Inbox server (ephemeral loopback port).
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url)
      if (req.method === "GET" && url.pathname === "/api/inbox") {
        const items = await buildInboxEntries()
        return Response.json({ items })
      }
      if (req.method === "GET" && url.pathname === "/ade/open") {
        const targetUrl = url.searchParams.get("url") ?? ""
        const parsed = adeStore.recordOpenLink(targetUrl)
        const state = adeStore.read()
        return Response.json({
          opened: true,
          url: targetUrl,
          parsed,
          openFlags: state.flags.filter((f) => f.status === "open").length,
          pins: Object.values(state.pins),
        })
      }
      if (req.method === "POST" && url.pathname === "/api/ade/pin") {
        const body = (await req.json()) as {
          pinId: string
          assetId: string
          part: string
          coords: [number, number, number]
          note: string
        }
        const pin = adeStore.moveDraftPin(body)
        return Response.json({ ok: true, pin, gitCommitted: false })
      }
      if (req.method === "POST" && url.pathname === "/api/draft") {
        const body = (await req.json()) as {
          itemId: string
          targetRevision: string
          choice: string
          rationale: string
        }
        const draft = adeStore.saveDraft(body)
        return Response.json({ ok: true, draft, gitCommitted: false })
      }
      if (req.method === "POST" && url.pathname === "/api/respond") {
        const body = (await req.json()) as {
          id: string
          expectedRevision: string
          choice: string
          rationale: string
          actor: string
          channel: "direct" | "relayed"
          relayedBy?: string
          attributedTo?: string
        }
        const authorityNotice =
          body.channel === "direct"
            ? "atelier-kmb9 limit: local loopback UI/CLI cannot cryptographically prove a human clicked approve vs a local agent sending the same request."
            : `Relayed answer explicitly attributed to ${body.attributedTo ?? "human"} via ${body.relayedBy ?? body.actor}; trust depends on the relaying agent.`

        if (body.id === "t-p9") {
          const writeTarget = "atelier-desk:POST /api/action -> origin/t-p9"
          const livePlan = await readLivePlan()
          const deskRes = await deskReq(desk, "/api/action", {
            method: "POST",
            headers: { "content-type": "application/json", [APP_HEADER]: "1" },
            body: JSON.stringify({
              repo: deskRepoName,
              action: "authorize",
              id: "t-p9",
              commit: body.expectedRevision,
              direction: body.rationale,
            }),
          })
          const resultKind = deskRes.body.result
          if (resultKind !== "done") {
            const payload: RespondResult = {
              status: 409,
              ok: false,
              conflict: true,
              writeTarget,
              expectedRevision: body.expectedRevision,
              liveRevision: livePlan.commit,
              draftPreserved: Boolean(adeStore.getDraft("t-p9")),
              uncommittedPinsPreserved: Object.keys(adeStore.read().pins).length > 0,
              channel: body.channel,
              ...(body.relayedBy ? { relayedBy: body.relayedBy } : {}),
              ...(body.attributedTo ? { attributedTo: body.attributedTo } : {}),
              authorityNotice,
              message: String(deskRes.body.reason ?? deskRes.body.error ?? "Desk refused stale plan authorization."),
            }
            return Response.json(payload, { status: 409 })
          }
          adeStore.clearDraft("t-p9")
          const afterTip = gitText(deskFixture.dir, ["rev-parse", "refs/remotes/origin/t-p9"])
          const payload: RespondResult = {
            status: 200,
            ok: true,
            conflict: false,
            writeTarget,
            expectedRevision: body.expectedRevision,
            liveRevision: livePlan.commit,
            draftPreserved: false,
            uncommittedPinsPreserved: Object.keys(adeStore.read().pins).length > 0,
            channel: body.channel,
            ...(body.relayedBy ? { relayedBy: body.relayedBy } : {}),
            ...(body.attributedTo ? { attributedTo: body.attributedTo } : {}),
            authorityNotice,
            commit: afterTip,
            message: `Authorized plan t-p9 at ${body.expectedRevision.slice(0, 12)} via real Atelier Desk.`,
          }
          return Response.json(payload)
        }

        if (body.id === "lance-cooling") {
          const writeTarget = "atelier-trial:act lance-cooling decide -> origin/lance-cooling"
          const liveLance = readLiveLance()
          if (liveLance.digest !== body.expectedRevision) {
            const payload: RespondResult = {
              status: 409,
              ok: false,
              conflict: true,
              writeTarget,
              expectedRevision: body.expectedRevision,
              liveRevision: liveLance.digest,
              draftPreserved: Boolean(adeStore.getDraft("lance-cooling")),
              uncommittedPinsPreserved: Object.keys(adeStore.read().pins).length > 0,
              channel: body.channel,
              ...(body.relayedBy ? { relayedBy: body.relayedBy } : {}),
              ...(body.attributedTo ? { attributedTo: body.attributedTo } : {}),
              authorityNotice,
              message: `Stale decision refused at write target: expected ${body.expectedRevision}, live ship digest is ${liveLance.digest}. Unsaved draft and ADE pin preserved.`,
            }
            return Response.json(payload, { status: 409 })
          }
          const actInput: Record<string, unknown> = {
            revision: body.expectedRevision,
            choice: body.choice,
            rationale: body.rationale,
            channel: body.channel,
            ...(body.relayedBy ? { relayedBy: body.relayedBy } : {}),
            ...(body.attributedTo ? { attributedTo: body.attributedTo } : {}),
          }
          const res = cli.exec<{ readonly ok?: boolean; readonly commit?: string; readonly reasons?: readonly string[] }>(
            humanDrydock.dir,
            ["act", "lance-cooling", "decide", "--input", JSON.stringify(actInput)],
            { actor: body.actor, json: true },
          )
          if (res.code !== 0 || !res.json?.ok) {
            const payload: RespondResult = {
              status: 409,
              ok: false,
              conflict: true,
              writeTarget,
              expectedRevision: body.expectedRevision,
              liveRevision: liveLance.digest,
              draftPreserved: Boolean(adeStore.getDraft("lance-cooling")),
              uncommittedPinsPreserved: Object.keys(adeStore.read().pins).length > 0,
              channel: body.channel,
              ...(body.relayedBy ? { relayedBy: body.relayedBy } : {}),
              ...(body.attributedTo ? { attributedTo: body.attributedTo } : {}),
              authorityNotice,
              message: (res.json?.reasons ?? [res.stdout || res.stderr]).join("; "),
            }
            return Response.json(payload, { status: 409 })
          }
          const pushed = humanDrydock.push("lance-cooling")
          if (!pushed.ok) {
            throw new Error(`failed to push lance-cooling: ${pushed.stderr}`)
          }
          adeStore.clearDraft("lance-cooling")
          adeStore.resolveFlag("FLG-lance-cooling")
          const payload: RespondResult = {
            status: 200,
            ok: true,
            conflict: false,
            writeTarget,
            expectedRevision: body.expectedRevision,
            liveRevision: liveLance.digest,
            draftPreserved: false,
            uncommittedPinsPreserved: Object.keys(adeStore.read().pins).length > 0,
            channel: body.channel,
            ...(body.relayedBy ? { relayedBy: body.relayedBy } : {}),
            ...(body.attributedTo ? { attributedTo: body.attributedTo } : {}),
            authorityNotice,
            ...(res.json.commit ? { commit: res.json.commit } : {}),
            message: `Recorded ${body.channel} decision (${body.choice}) for lance-cooling @ ${liveLance.digest}.`,
          }
          return Response.json(payload)
        }

        return Response.json({ error: `Unknown inbox item ${body.id}` }, { status: 404 })
      }
      return Response.json({ error: "Not found" }, { status: 404 })
    },
  })

  const baseUrl = `http://127.0.0.1:${server.port}`

  try {
    // Step 1: Human opens the unified Trial Inbox (1 bundled interruption covering BOTH plan and Lance).
    const inboxInitialRes = (await fetch(`${baseUrl}/api/inbox`).then((r) => r.json())) as { items: InboxEntry[] }
    const inboxInitial = inboxInitialRes.items
    const initialLance = inboxInitial.find((i) => i.id === "lance-cooling")!
    const initialPlan = inboxInitial.find((i) => i.id === "t-p9")!

    // Step 2: Human opens ADE by deep link from the inbox entry.
    const adeOpenRes = (await fetch(
      `${baseUrl}/ade/open?url=${encodeURIComponent(initialLance.adeLink!)}`,
    ).then((r) => r.json())) as { url: string; parsed: AdeLocation; openFlags: number }

    // Step 3: Human moves a draft pin in ADE and saves an unsaved draft note WITHOUT committing to Git.
    const movedPinRes = (await fetch(`${baseUrl}/api/ade/pin`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        pinId: "pin-lance-radiator",
        assetId: "lance",
        part: "cooling-loop",
        coords: [14.2, 2.4, -3.1],
        note: "Move heat exchanger return header 1.8m aft for maintenance clearance (uncommitted ADE draft pin)",
      }),
    }).then((r) => r.json())) as { pin: AdeDraftPin }

    await fetch(`${baseUrl}/api/draft`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        itemId: "lance-cooling",
        targetRevision: initialLance.versionJudging.subjectRevision,
        choice: "approve-split-loop",
        rationale: "Approve split hot loop once bypass valve clearance is verified.",
      }),
    })
    await fetch(`${baseUrl}/api/draft`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        itemId: "t-p9",
        targetRevision: initialPlan.versionJudging.commit,
        choice: "authorize",
        rationale: "Proceed with unified inbox trial plan.",
      }),
    })

    // Step 4: RACE! While the human's draft is open, an agent delivers Lance V2 to master
    // (the accepted base, separate from the lance-cooling decision branch!) AND another agent edits plan t-p9!
    const simV2 = buildSimCheckerResult({
      target: "lance",
      blueprintPath: "src/ships/fleet/lance.ts",
      blueprintText: SANITIZED_LANCE_BLUEPRINT_V2,
      toolText: SANITIZED_SIM_CHECKER_V1,
      makerKitPath: "src/ships/maker-kit/ironvane.ts",
      makerKitText: SANITIZED_MAKER_KIT_V1,
      passed: true,
      tracksMakerKit: false,
    })
    agentDrydock.gitText("checkout", "-q", "master")
    agentDrydock.commit(
      {
        "src/ships/fleet/lance.ts": SANITIZED_LANCE_BLUEPRINT_V2,
        ".kiln/results/sim-checker/result.json": `${JSON.stringify(simV2, null, 2)}\n`,
      },
      "Agent shipwright delivers CV-204 bypass valve and 58 kW radiator margin to master",
    )
    const pushedAgentLance = agentDrydock.push("master")
    if (!pushedAgentLance.ok) throw new Error(`agent lance push to master failed: ${pushedAgentLance.stderr}`)

    // Meanwhile an agent also updates plan t-p9 on its remote branch!
    const otherPlanClone = mkdtempSync(join(recoveryRoot, "plan-agent-"))
    gitText(otherPlanClone, ["clone", "-q", fakeGh.bare, "."])
    gitText(otherPlanClone, ["config", "user.name", "Agent Planner"])
    gitText(otherPlanClone, ["config", "user.email", "planner@atelier.invalid"])
    gitText(otherPlanClone, ["checkout", "-q", "t-p9"])
    const planAgentCheckout = new TrialCheckout("plan-agent", otherPlanClone)
    const planCommitV2 = planAgentCheckout.commit(
      {
        ".atelier/missions/t-p9/notes.md": "# Revised plan note\n\nClarify write-target recheck on stale commit.\n",
      },
      "Agent planner revises t-p9 before human go-ahead",
    )
    void planCommitV2
    planAgentCheckout.push("t-p9")
    deskFixture.git("fetch", "-q", "origin")

    // Step 5: Human submits stale responses targeting the OLD revisions -> BOTH UI/HTTP AND direct CLI refuse,
    // and BOTH unsaved drafts + moved ADE pin are preserved!
    const lanceRaceRefusal = (await fetch(`${baseUrl}/api/respond`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "lance-cooling",
        expectedRevision: initialLance.versionJudging.subjectRevision,
        choice: "approve-split-loop",
        rationale: "Approve split hot loop once bypass valve clearance is verified.",
        actor: "design-owner:sumeet",
        channel: "direct",
      }),
    }).then((r) => r.json())) as RespondResult

    const cliStaleRes = cli.exec<{ readonly reasons?: readonly string[] }>(
      humanDrydock.dir,
      [
        "act",
        "lance-cooling",
        "decide",
        "--input",
        JSON.stringify({
          revision: initialLance.versionJudging.subjectRevision,
          choice: "approve-split-loop",
          rationale: "Direct CLI stale check.",
        }),
      ],
      { actor: "design-owner:sumeet", json: true },
    )
    const lanceCliStaleRefusal = {
      code: cliStaleRes.code,
      reasons: cliStaleRes.json?.reasons ?? [cliStaleRes.stdout || cliStaleRes.stderr],
    }

    const planRaceRefusal = (await fetch(`${baseUrl}/api/respond`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "t-p9",
        expectedRevision: planCommitV1,
        choice: "authorize",
        rationale: "Proceed with unified inbox trial plan.",
        actor: "human",
        channel: "direct",
      }),
    }).then((r) => r.json())) as RespondResult

    // Step 6: Human refreshes inbox (sees updated revisions + preserved unsaved draft) and submits against live revisions!
    const inboxRefreshed = (await fetch(`${baseUrl}/api/inbox`).then((r) => r.json())) as { items: InboxEntry[] }
    const freshLance = inboxRefreshed.items.find((i) => i.id === "lance-cooling")!
    const freshPlan = inboxRefreshed.items.find((i) => i.id === "t-p9")!

    const lanceDirectDecision = (await fetch(`${baseUrl}/api/respond`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "lance-cooling",
        expectedRevision: freshLance.versionJudging.subjectRevision,
        choice: "approve-split-loop-with-cv204",
        rationale: "Verified CV-204 cross-feed bypass valve and 58 kW margin in ADE review view.",
        actor: "design-owner:sumeet",
        channel: "direct",
      }),
    }).then((r) => r.json())) as RespondResult

    const planAuthorization = (await fetch(`${baseUrl}/api/respond`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "t-p9",
        expectedRevision: freshPlan.versionJudging.commit,
        choice: "authorize",
        rationale: "Reviewed revised t-p9 notes; authorized to proceed.",
        actor: "human",
        channel: "direct",
      }),
    }).then((r) => r.json())) as RespondResult

    // Step 7: Also exercise an explicitly RELAYED follow-up confirmation (agent relaying human chat note)
    // vs local identity spoofing limit (`atelier-kmb9`).
    const lanceRelayedFollowup = (await fetch(`${baseUrl}/api/respond`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "lance-cooling",
        expectedRevision: freshLance.versionJudging.subjectRevision,
        choice: "approve-split-loop-with-cv204",
        rationale: "Relayed from human chat: keep radiator margin telemetry visible beside solver margin.",
        actor: "design-owner:relayed-by-lead",
        channel: "relayed",
        relayedBy: "agent:lead",
        attributedTo: "human:sumeet",
      }),
    }).then((r) => r.json())) as RespondResult

    // Demonstrate atelier-kmb9: a local process with zero out-of-band confirmation can send
    // APP_HEADER: "1" to localhost Desk (rejected only on bad Origin, not on local process identity),
    // and can pass `--actor design-owner:sumeet` directly to the CLI.
    const spoofDeskProbe = await deskReq(desk, "/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", [APP_HEADER]: "1" },
      body: JSON.stringify({
        repo: deskRepoName,
        action: "authorize",
        id: "t-p9",
        commit: "0000000000000000000000000000000000000000",
        direction: "Local agent probe",
      }),
    })
    // Status 200 (refused on commit mismatch, NOT 403 unauthorized!) proves the loopback header alone does not exclude local agents.
    const deskAcceptedLoopbackHeaderWithoutHumanProof = spoofDeskProbe.status === 200
    const cliProbe = cli.exec(humanDrydock.dir, ["actions", "lance-cooling"], {
      actor: "design-owner:sumeet",
      json: true,
    })
    const cliAcceptedActorFlagWithoutHumanProof = cliProbe.code === 0

    // Step 8: Independent Git-only agent recovery from completely fresh clones WITHOUT ADE store access!
    const freshDrydockDir = join(recoveryRoot, "fresh-drydock")
    gitText(recoveryRoot, ["clone", "-q", drydockRepo.originDir, freshDrydockDir])
    gitText(freshDrydockDir, ["remote", "set-head", "origin", "master"])
    const showNoCode = cli.exec<{
      readonly item: {
        readonly id: string
        readonly stage: string
        readonly fields?: Record<string, unknown>
      }
      readonly located: { readonly commit: string }
    }>(freshDrydockDir, ["show", "lance-cooling", "--no-code"], { json: true })
    if (showNoCode.code !== 0 || !showNoCode.json) {
      throw new Error(`fresh clone show failed: ${showNoCode.stdout} ${showNoCode.stderr}`)
    }
    const itemFields = showNoCode.json.item.fields ?? {}
    const decisions = Array.isArray(itemFields.decisions)
      ? (itemFields.decisions as readonly Record<string, unknown>[])
      : []
    const lastDecisionPointer = decisions.at(-1)
    const sidecarPath = typeof lastDecisionPointer?.file === "string" ? lastDecisionPointer.file : ""
    const sidecarRaw = sidecarPath
      ? readFileAt(freshDrydockDir, showNoCode.json.located.commit, sidecarPath) ?? ""
      : ""
    const parsedSidecar = sidecarRaw ? (Bun.YAML.parse(sidecarRaw) as Record<string, unknown>) : {}

    const freshPlanDir = join(recoveryRoot, "fresh-plan")
    gitText(recoveryRoot, ["clone", "-q", fakeGh.bare, freshPlanDir])
    gitText(freshPlanDir, ["fetch", "-q", "origin", "t-p9"])
    // Derive commit, attribution, and direction strictly from the fresh clone via `@atelier/core`'s `checkGoAhead`.
    const recoveredPlan = await recoverPlanAuthorizationFromClone(freshPlanDir, "t-p9")
    if (!recoveredPlan.ok || !recoveredPlan.authorizedCommit || !recoveredPlan.branchTip) {
      throw new Error(`Independent plan recovery from fresh clone failed: ${recoveredPlan.error ?? "unknown error"}`)
    }
    // Negative check on the pre-authorization commit in the same fresh clone: must NOT report recovered!
    const preAuthRecovery = await recoverPlanAuthorizationFromClone(freshPlanDir, "t-p9", planCommitV1)
    const matchesSubmittedTarget = recoveredPlan.authorizedCommit === freshPlan.versionJudging.commit
    if (!matchesSubmittedTarget) {
      throw new Error(
        `Independently recovered authorizedCommit ${recoveredPlan.authorizedCommit} !== submitted target ${freshPlan.versionJudging.commit}`,
      )
    }
    const channelsRecorded = decisions.map((d) => String(d.channel ?? "unknown"))

    const agentRecoveryWithoutAde: AgentRecoveryReport = {
      checkoutUsed: "fresh Git clone (no .kiln/ade-store.json, --no-code, core checkGoAhead)",
      adeStoreAccessible: false,
      recovered: {
        lanceQuestion: {
          id: showNoCode.json.item.id,
          stage: showNoCode.json.item.stage,
          decidedRevision: String(itemFields.decidedRevision ?? ""),
          selectedChoice: String(itemFields.selectedChoice ?? ""),
          decidedBy: String(itemFields.decidedBy ?? ""),
          channel: String(itemFields.decisionChannel ?? ""),
          adeLink: String(itemFields.link ?? ""),
          rationale: String(parsedSidecar.rationale ?? ""),
          historyCount: decisions.length,
          channelsRecorded,
        },
        planAuthorization: {
          planId: recoveredPlan.planId,
          authorizedCommit: recoveredPlan.authorizedCommit,
          authorizedBy: recoveredPlan.authorizedBy!,
          relayedBy: recoveredPlan.relayedBy,
          authorizedAt: recoveredPlan.authorizedAt!,
          direction: recoveredPlan.direction!,
          branchTip: recoveredPlan.branchTip,
          matchesSubmittedTarget,
        },
      },
      negativeRecoveryChecks: {
        missingAuthorizationRejected: !preAuthRecovery.ok && preAuthRecovery.authorizedCommit === null,
      },
      invisibleWithoutAde: [
        `Uncommitted ADE draft pin (${movedPinRes.pin.pinId} at [${movedPinRes.pin.coords.join(", ")}]: "${movedPinRes.pin.note}") lives only in simulated local ade-store.json, never in Git.`,
        "Rendered 3D viewport camera pose and visual appearance seen in ADE are not stored in Git.",
        "Any unsaved browser draft text sitting in ADE/inbox before conflict resolution is invisible in Git.",
      ],
      uncertainties: {
        authority: [
          "Local loopback Desk (X-Atelier-Desk: 1) and CLI (--actor design-owner:sumeet) cannot cryptographically distinguish a human click from a local agent process on the same host (atelier-kmb9).",
          "Relayed decision round 2 explicitly records channel=relayed and relayedBy=agent:lead, so an independent reader knows trust depends on the relaying agent rather than direct human proof.",
        ],
        evidence: [
          "Git preserves the ship digest, ADE deep link, and text rationale, but NOT the rendered 3D viewport or uncaptured visual geometry inspected in ADE.",
          "If an untracked upstream input (e.g. maker-kit under Kiln TSK-79) changes without invalidating Kiln's blueprint+tool digest, freshness is uncertain (`unknown`) unless transitive inputs are hashed.",
        ],
        updateConflicts: [
          "Uncommitted ADE draft pins and local unsaved drafts live outside Git; an agent editing src/ships/fleet/lance.ts cannot see them ahead of time and only discovers the conflict when the human submits and the write target rejects the stale revision.",
          "Because Git records and ADE local state are two separate stores without a cross-store transaction, resolving a flag in ADE vs committing a decision in Git can momentarily drift if one write fails.",
        ],
      },
    }

    return {
      inboxInitial,
      adeLinkOpened: adeOpenRes,
      movedDraftPin: movedPinRes.pin,
      lanceRaceRefusal,
      lanceCliStaleRefusal,
      planRaceRefusal,
      lanceDirectDecision,
      lanceRelayedFollowup,
      planAuthorization,
      localIdentitySpoofDemo: {
        deskAcceptedLoopbackHeaderWithoutHumanProof,
        cliAcceptedActorFlagWithoutHumanProof,
        note: "Both Desk loopback header and CLI --actor flag accept local process invocations without out-of-band human confirmation (atelier-kmb9).",
      },
      interruptions: {
        bundledInboxInitialTouch: 1,
        raceRetryTouch: 1,
        totalBundled: 2,
        unbundledSeparateToolsEstimate: 4,
      },
      agentRecoveryWithoutAde,
      clientClassification: {
        realClientsOnCopies: [
          "Real Atelier Desk server (`ts/packages/desk/src/server.ts`) handling `/api/repos/.../missions/t-p9` and `POST /api/action` (authorize + stale-commit refusal) against a disposable v3 Git copy and bare forge.",
          "Real standalone compiled `atelier-trial` CLI binary running outside the source tree against disposable multi-checkout Drydock Git repositories.",
          "Local HTTP Trial Inbox coordinator (`Bun.serve` on ephemeral loopback port) serving `GET /api/inbox`, `POST /api/draft`, and `POST /api/respond` with live write-target revision rechecks against Desk and `atelier-trial` (excluding the simulated ADE routes below).",
        ],
        simulatedAde: [
          "Simulated Kiln ADE link router & local store (`GET /ade/open`, `POST /api/ade/pin`, `DisposableAdeStore` in `ade-store.json` outside Git) — NOT the real Kiln ADE app, 3D WebGL viewport, or SQLite store; mirrors only Kiln's `ade-url.ts` URL schema.",
        ],
        fixtureOnlyInteractions: [
          "FakeGitHub over a local bare remote stands in for GitHub PR API and remote branch protection.",
          "Sanitized Lance blueprint/maker-kit/sim-checker files stand in for private Drydock experience assets.",
        ],
      },
    }
  } finally {
    server.stop(true)
    await desk.close().catch(() => null)
    drydockRepo.dispose()
    deskFixture.dispose()
    rmSync(adeStateDir, { recursive: true, force: true })
    rmSync(deskStateDir, { recursive: true, force: true })
    rmSync(recoveryRoot, { recursive: true, force: true })
    if (prevGitConfigCount === undefined) delete process.env.GIT_CONFIG_COUNT
    else process.env.GIT_CONFIG_COUNT = prevGitConfigCount
    if (prevGitConfigKey0 === undefined) delete process.env.GIT_CONFIG_KEY_0
    else process.env.GIT_CONFIG_KEY_0 = prevGitConfigKey0
    if (prevGitConfigVal0 === undefined) delete process.env.GIT_CONFIG_VALUE_0
    else process.env.GIT_CONFIG_VALUE_0 = prevGitConfigVal0
  }
}
