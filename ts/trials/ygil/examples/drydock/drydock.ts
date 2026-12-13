// Project helpers for the "Kiln, Drydock" example in design.md.
// Pure ESNext TypeScript importing only `@atelier/workflow` — zero Node/Bun imports.
import {
  type ActionDiscoverContext,
  type DecisionRule,
  type FreshnessAssessment,
  type MergeRule,
  type WorkItem,
  type WorkflowDefinition,
  workflow,
} from "@atelier/workflow"

/** Deterministic 64-bit hex fingerprint (pure TS, no Node crypto needed in external fixtures). */
export function shortHash(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ (ch + (i & 0xff)), 0x85ebca6b) >>> 0
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`
}

export interface KilnCheckResult {
  readonly check: string
  readonly passed: boolean
  readonly blueprintDigest: string
  readonly toolDigest: string
  readonly tracksMakerKit?: boolean
  readonly makerKitDigest?: string
}

export type ShipReadSource = "accepted-base" | "candidate"

export interface ShipSnapshot {
  readonly id: string
  readonly readSource: ShipReadSource
  readonly sourceCommit: string
  readonly blueprintPath: string
  readonly makerKitPath: string
  readonly blueprintDigest: string
  readonly toolDigest: string
  readonly makerKitDigest: string
  readonly tracksMakerKit: boolean
  readonly digest: string
  readonly kilnResult?: KilnCheckResult
  readonly openFlags: readonly string[]
}

/**
 * Read a ship asset snapshot. Defaults to `"accepted-base"` (via
 * `ctx.change.readAcceptedBaseFile`) so linked design-question decisions
 * evaluate against the current accepted base rather than a stale copy on the
 * decision branch. Pass `{ source: "candidate" }` (or call `candidateShip`)
 * for candidate branch certification or explicit historical inspection.
 */
export function ship(
  assetId: string,
  ctx: ActionDiscoverContext,
  opts: { readonly source?: ShipReadSource } = {},
): ShipSnapshot {
  const readSource: ShipReadSource = opts.source ?? "accepted-base"
  const reader = readSource === "accepted-base" ? ctx.change.readAcceptedBaseFile : ctx.change.readFile
  const sourceCommit = readSource === "accepted-base" ? ctx.change.baseCommit : ctx.change.headCommit

  const fields = ctx.item.fields ?? {}
  const blueprintPath =
    typeof fields.blueprint === "string" ? fields.blueprint : `src/ships/fleet/${assetId}.ts`
  const makerKitPath =
    typeof fields.makerKit === "string" ? fields.makerKit : "src/ships/maker-kit/ironvane.ts"
  const toolPath = "tools/sim-checker/check.ts"
  const resultPath = ".kiln/results/sim-checker/result.json"

  const blueprintText = reader?.(blueprintPath) ?? ""
  const toolText = reader?.(toolPath) ?? ""
  const makerKitText = reader?.(makerKitPath) ?? ""
  const resultRaw = reader?.(resultPath)

  let kilnResult: KilnCheckResult | undefined
  if (resultRaw) {
    try {
      kilnResult = JSON.parse(resultRaw) as KilnCheckResult
    } catch {
      kilnResult = undefined
    }
  }

  const blueprintDigest = shortHash(`${blueprintPath}\0${blueprintText}`)
  const toolDigest = shortHash(`${toolPath}\0${toolText}`)
  const makerKitDigest = shortHash(`${makerKitPath}\0${makerKitText}`)
  const tracksMakerKit = kilnResult?.tracksMakerKit === true
  // Audited checks (`tracksMakerKit: true`) bind the ship's revision contract
  // to blueprint + sim-checker + maker-kit so subsequent maker-kit edits age
  // both checks and decisions. Untracked checks (`tracksMakerKit: false`,
  // reproducing Kiln TSK-79) intentionally omit maker-kit from the digest.
  const digest = tracksMakerKit
    ? `ship-${shortHash(`${blueprintDigest}:${toolDigest}:${makerKitDigest}`)}`
    : `ship-${shortHash(`${blueprintDigest}:${toolDigest}`)}`

  const openFlags = Array.isArray(fields.openFlags)
    ? fields.openFlags.filter((f): f is string => typeof f === "string")
    : []

  return {
    id: assetId,
    readSource,
    sourceCommit,
    blueprintPath,
    makerKitPath,
    blueprintDigest,
    toolDigest,
    makerKitDigest,
    tracksMakerKit,
    digest,
    ...(kilnResult ? { kilnResult } : {}),
    openFlags,
  }
}

export function candidateShip(assetId: string, ctx: ActionDiscoverContext): ShipSnapshot {
  return ship(assetId, ctx, { source: "candidate" })
}

/**
 * Determine freshness of a ship check or design decision, explicitly naming
 * which system made the determination:
 * - Tracked inputs (`blueprint`, `sim-checker`, and `maker-kit` when
 *   `tracksMakerKit === true`) validate the check's stored digest against live
 *   bytes and report `freshness: "stale"` (`kiln:sim-checker`) when out of date.
 * - Untracked maker-kit edits (`tracksMakerKit !== true`, Kiln TSK-79) are
 *   kept separately marked `freshness: "unknown"` (`atelier:untracked-dependency-check`).
 * - A recorded decision revision that differs from live `snapshot.digest` is
 *   `freshness: "stale"` (`kiln:asset-digest`).
 */
export function assessShipFreshness(
  snapshot: ShipSnapshot,
  recordedRevision: string | undefined,
  item: WorkItem,
): FreshnessAssessment {
  const fields = item.fields ?? {}
  const recordedMakerKit =
    typeof fields.recordedMakerKitDigest === "string"
      ? fields.recordedMakerKitDigest
      : snapshot.kilnResult?.makerKitDigest

  if (snapshot.kilnResult) {
    if (
      snapshot.kilnResult.blueprintDigest !== snapshot.blueprintDigest ||
      snapshot.kilnResult.toolDigest !== snapshot.toolDigest
    ) {
      return {
        status: "stale",
        reason: `Kiln sim-checker result is stale against live ${snapshot.blueprintPath} or sim-checker.`,
        determinedBy: "kiln:sim-checker",
      }
    }
    if (snapshot.kilnResult.tracksMakerKit === true) {
      if (!snapshot.kilnResult.makerKitDigest || snapshot.kilnResult.makerKitDigest !== snapshot.makerKitDigest) {
        return {
          status: "stale",
          reason: `Kiln audited sim-checker result is stale: tracked maker kit (${snapshot.makerKitPath}) changed from ${snapshot.kilnResult.makerKitDigest ?? "missing"} to ${snapshot.makerKitDigest}.`,
          determinedBy: "kiln:sim-checker",
        }
      }
    } else if (recordedMakerKit && recordedMakerKit !== snapshot.makerKitDigest) {
      return {
        status: "unknown",
        reason: `Upstream maker kit (${snapshot.makerKitPath}) changed from ${recordedMakerKit} to ${snapshot.makerKitDigest}, which Kiln sim-checker does not track (TSK-79).`,
        determinedBy: "atelier:untracked-dependency-check",
      }
    }
  } else if (recordedMakerKit && recordedMakerKit !== snapshot.makerKitDigest) {
    return {
      status: "unknown",
      reason: `Upstream maker kit (${snapshot.makerKitPath}) changed from ${recordedMakerKit} to ${snapshot.makerKitDigest}; Kiln check has no transitive input digest.`,
      determinedBy: "atelier:untracked-dependency-check",
    }
  }

  if (recordedRevision && recordedRevision !== snapshot.digest) {
    return {
      status: "stale",
      reason: `Ship revision changed (recorded=${recordedRevision}, live=${snapshot.digest}).`,
      determinedBy: "kiln:asset-digest",
    }
  }

  if (!recordedRevision) {
    return {
      status: "stale",
      reason: "No design-owner decision has been recorded yet.",
      determinedBy: "atelier:decision",
    }
  }

  return {
    status: "fresh",
    reason: snapshot.tracksMakerKit
      ? `Matches audited ship digest ${snapshot.digest} (including tracked maker kit) and latest sim-checker run.`
      : `Matches ship digest ${snapshot.digest} and latest sim-checker run.`,
    determinedBy: "kiln:asset-digest",
  }
}

/**
 * Strict decision rule: refuse recording a new design-owner decision while the
 * underlying Kiln sim-checker result is missing, failed, stale (including
 * tracked maker-kit edits), or has unknown freshness (untracked TSK-79 edits).
 */
export const simCheckerFreshRule: DecisionRule<ShipSnapshot> = {
  id: "sim-checker-fresh",
  description: "Strict policy requires a passing, up-to-date Kiln sim-checker result matching live inputs.",
  check: (ctx) => {
    const snap = ctx.subject
    if (!snap.kilnResult) return ["Kiln sim-checker result is missing (.kiln/results/sim-checker/result.json)."]
    if (!snap.kilnResult.passed) return ["Kiln sim-checker reported passed=false."]
    const checkFreshness = assessShipFreshness(snap, snap.digest, ctx.item)
    if (checkFreshness.status === "stale") {
      return [`stale check (${checkFreshness.determinedBy}): ${checkFreshness.reason}`]
    }
    if (checkFreshness.status === "unknown") {
      return [`unknown freshness (${checkFreshness.determinedBy}): ${checkFreshness.reason}`]
    }
    return []
  },
}

/** Build a Kiln ADE deep link matching Kiln's `packages/ade/src/ade-url.ts` schema. */
export function openInAde(
  shipId: string,
  digest: string,
  opts: { readonly baseUrl?: string; readonly part?: string; readonly flag?: string } = {},
): string {
  const base = (opts.baseUrl ?? "http://127.0.0.1:4173").replace(/\/+$/, "")
  const part = encodeURIComponent(opts.part ?? "cooling-loop")
  const flag = encodeURIComponent(opts.flag ?? `FLG-${shipId}-cooling`)
  const target = encodeURIComponent(shipId)
  const rev = encodeURIComponent(digest)
  return `${base}/drydock/stage?target=${target}&mode=review&part=${part}&flag=${flag}&proposal=${rev}`
}

export const suitePassed: MergeRule = {
  id: "drydock-suite-passed",
  description: "Drydock code changes require `fields.suite === \"passed\"` before merge.",
  check: (ctx) =>
    ctx.item.fields?.suite === "passed"
      ? []
      : [`Drydock test suite has status ${JSON.stringify(ctx.item.fields?.suite ?? "missing")}; requires "passed".`],
}

/**
 * Competing programmable implementation: define ship certification stages directly
 * in `atelier.ts` (`concept -> systems -> lighting -> certified`), mirroring
 * `experiences/drydock/src/workflows.ts`.
 */
export function shipStagesWorkflow(opts: { readonly strictFreshness?: boolean } = {}): WorkflowDefinition {
  const strictFreshness = Boolean(opts.strictFreshness)

  const checkSimFresh = (ctx: ActionDiscoverContext): readonly string[] => {
    const snap = candidateShip(ctx.item.id, ctx)
    if (!snap.kilnResult) return ["Kiln sim-checker result is missing (.kiln/results/sim-checker/result.json)."]
    if (!snap.kilnResult.passed) return ["Kiln sim-checker reported passed=false."]
    const freshness = assessShipFreshness(snap, snap.digest, ctx.item)
    if (freshness.status === "stale") return [`stale check (${freshness.determinedBy}): ${freshness.reason}`]
    if (strictFreshness && freshness.status === "unknown") {
      return [`unknown freshness refused by strict policy (${freshness.determinedBy}): ${freshness.reason}`]
    }
    if (snap.openFlags.length > 0) {
      return [`open ADE flags remain: ${snap.openFlags.join(", ")}.`]
    }
    return []
  }

  return workflow({
    name: strictFreshness ? "drydock:ship-strict" : "drydock:ship",
    kind: "ship",
    initialStage: "concept",
    terminalStages: ["certified"],
    metadata: { strictFreshness, owner: "project-typescript" },
    actions: {
      "verify-systems": {
        description: "Advance ship from concept to systems after sim-checker passes on live blueprint.",
        from: "concept",
        to: "systems",
        git: "commit-branch",
        requires: [
          {
            id: "blueprint-and-hull",
            description: "Ship record must declare blueprint and hullClass.",
            scope: "discover",
            check: (ctx) => {
              const errs: string[] = []
              if (typeof ctx.item.fields?.blueprint !== "string") errs.push("Missing fields.blueprint.")
              if (typeof ctx.item.fields?.hullClass !== "string") errs.push("Missing fields.hullClass.")
              return errs
            },
          },
          {
            id: "sim-checker-fresh",
            description: "Kiln sim-checker must be passing and fresh against the live ship.",
            scope: "discover",
            check: (ctx) => checkSimFresh(ctx),
          },
        ],
        apply: (ctx) => {
          const snap = candidateShip(ctx.item.id, ctx)
          return {
            item: {
              stage: "systems",
              fields: {
                ...(ctx.item.fields ?? {}),
                verifiedDigest: snap.digest,
                recordedMakerKitDigest: snap.makerKitDigest,
              },
            },
            commitMessage: `verify-systems ${ctx.item.id} @ ${snap.digest}`,
          }
        },
      },

      "set-lighting": {
        description: "Record interior illuminance target and move ship to lighting review.",
        from: "systems",
        to: "lighting",
        git: "commit-branch",
        requires: [
          {
            id: "sim-checker-fresh",
            description: "Kiln sim-checker must remain fresh.",
            scope: "discover",
            check: (ctx) => checkSimFresh(ctx),
          },
          {
            id: "lighting-lux-valid",
            description: "Input `lightTargetLux` must be a number between 10 and 1000.",
            scope: "execute",
            check: (ctx) => {
              const lux = ctx.input.lightTargetLux
              return typeof lux === "number" && lux >= 10 && lux <= 1000
                ? []
                : [`lightTargetLux must be a number in [10, 1000], got ${JSON.stringify(lux)}.`]
            },
          },
        ],
        apply: (ctx) => ({
          item: {
            stage: "lighting",
            fields: {
              ...(ctx.item.fields ?? {}),
              lightTargetLux: ctx.input.lightTargetLux,
            },
          },
          commitMessage: `set-lighting ${ctx.item.id} (${String(ctx.input.lightTargetLux)} lux)`,
        }),
      },

      certify: {
        description: "Certify the ship on its current digest after design-owner acceptance.",
        from: "lighting",
        to: "certified",
        git: "commit-branch",
        by: (ctx) =>
          ctx.actor === "design-owner" || ctx.actor.startsWith("design-owner:")
            ? []
            : [`actor ${ctx.actor} cannot certify a ship; requires design-owner.`],
        requires: [
          {
            id: "sim-checker-fresh",
            description: "Kiln sim-checker must be fresh and flags cleared.",
            scope: "discover",
            check: (ctx) => checkSimFresh(ctx),
          },
          {
            id: "digest-match",
            description: "Certification must target the live ship digest and include rationale.",
            scope: "execute",
            check: (ctx) => {
              const snap = candidateShip(ctx.item.id, ctx)
              const errs: string[] = []
              if (ctx.input.digest !== snap.digest) {
                errs.push(`stale certification: input digest ${String(ctx.input.digest ?? "missing")} !== live ${snap.digest}.`)
              }
              if (typeof ctx.input.rationale !== "string" || !ctx.input.rationale.trim()) {
                errs.push("Certification requires a non-empty `rationale`.")
              }
              return errs
            },
          },
        ],
        apply: (ctx) => {
          const snap = candidateShip(ctx.item.id, ctx)
          const sidecarPath = `.atelier/items/${ctx.item.id}/certifications/${snap.digest}.yaml`
          return {
            item: {
              stage: "certified",
              fields: {
                ...(ctx.item.fields ?? {}),
                certifiedDigest: snap.digest,
                certifiedBy: ctx.actor,
                adeLink: openInAde(snap.id, snap.digest),
              },
            },
            sidecars: [
              {
                relativePath: sidecarPath,
                content: {
                  shipId: snap.id,
                  digest: snap.digest,
                  makerKitDigest: snap.makerKitDigest,
                  certifiedBy: ctx.actor,
                  rationale: String(ctx.input.rationale).trim(),
                  adeLink: openInAde(snap.id, snap.digest),
                },
              },
            ],
            commitMessage: `certify ${ctx.item.id} @ ${snap.digest}`,
          }
        },
      },
    },
  })
}
