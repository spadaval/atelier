// Project helpers for the "Film production" shot review example in design.md
// (inspired by Flow Production Tracking).
// Media binaries stay in the studio's own tools; Git stores only take metadata,
// media URIs, digests, and the supervisor's exact selection + rationale.
import {
  type ActionDiscoverContext,
  type Guard,
  type ReviewRule,
  type WorkflowDefinition,
  workflow,
} from "@atelier/workflow"

export interface ShotTake {
  readonly takeNumber: number
  readonly id: string
  readonly artist: string
  readonly mediaUri: string
  readonly mediaDigest: string
  readonly qcStatus: "passed" | "pending" | "failed"
  readonly notes: string
  readonly file: string
}

function roleCheck(role: string) {
  return (ctx: ActionDiscoverContext): readonly string[] =>
    ctx.actor === role || ctx.actor.startsWith(`${role}:`)
      ? []
      : [`actor ${ctx.actor} is not authorized; requires role ${role}.`]
}

export function takesOf(ctx: ActionDiscoverContext): readonly ShotTake[] {
  const raw = ctx.item.fields?.takes
  return Array.isArray(raw) ? (raw as readonly ShotTake[]) : []
}

export const hasTake: Guard = {
  id: "has-take",
  description: "Input `takeNumber` must match an existing submitted take for this shot.",
  scope: "execute",
  check: (ctx) => {
    const num = ctx.input.takeNumber
    if (typeof num !== "number" || !Number.isInteger(num) || num <= 0) {
      return [`select requires a positive integer takeNumber, got ${JSON.stringify(num)}.`]
    }
    const found = takesOf(ctx).find((t) => t.takeNumber === num)
    if (!found) {
      const avail = takesOf(ctx)
        .map((t) => t.takeNumber)
        .join(", ")
      return [`take ${num} does not exist on shot ${ctx.item.id} (available: ${avail || "none"}).`]
    }
    return []
  },
}

export const qcPassedGuard: Guard = {
  id: "take-qc-passed",
  description: "Selected take must have `qcStatus === \"passed\"`.",
  scope: "execute",
  check: (ctx) => {
    const num = ctx.input.takeNumber
    const found = takesOf(ctx).find((t) => t.takeNumber === num)
    if (!found) return []
    return found.qcStatus === "passed"
      ? []
      : [`take ${found.takeNumber} (${found.id}) has qcStatus "${found.qcStatus}"; requires "passed".`]
  },
}

export function shotWorkflow(opts: { readonly requireQcPass?: boolean } = {}): WorkflowDefinition {
  const requireQcPass = Boolean(opts.requireQcPass)

  return workflow({
    name: requireQcPass ? "film:shot(qc-required)" : "film:shot",
    kind: "shot",
    initialStage: "review",
    terminalStages: ["selected"],
    metadata: { requireQcPass, mediaLocation: "external-studio-storage" },
    actions: {
      submit: {
        description: "Artist submits a new take metadata pointer (media stays in studio storage).",
        from: "review",
        git: "commit-branch",
        by: roleCheck("artist"),
        requires: [
          {
            id: "take-number-unique",
            description: "Explicit `takeNumber` must be a positive integer not already used on this shot.",
            scope: "execute",
            check: (ctx) => {
              const raw = ctx.input.takeNumber
              if (raw === undefined) return []
              if (typeof raw !== "number" || !Number.isInteger(raw) || raw <= 0) {
                return [`takeNumber must be a positive integer, got ${JSON.stringify(raw)}.`]
              }
              if (takesOf(ctx).some((t) => t.takeNumber === raw)) {
                return [
                  `take ${raw} already exists on shot ${ctx.item.id}; take numbers are immutable and cannot be reused.`,
                ]
              }
              return []
            },
          },
          {
            id: "take-metadata",
            description: "Take requires `mediaUri` (non-repo studio URI), `mediaDigest`, and `notes`.",
            scope: "execute",
            check: (ctx) => {
              const errs: string[] = []
              const uri = typeof ctx.input.mediaUri === "string" ? ctx.input.mediaUri.trim() : ""
              if (!uri || !uri.includes("://")) {
                errs.push("mediaUri must be an external studio URI (e.g. studio://shot-042/take-003.exr); keep media out of Git.")
              }
              if (typeof ctx.input.mediaDigest !== "string" || !ctx.input.mediaDigest.trim()) {
                errs.push("mediaDigest must be non-empty.")
              }
              if (typeof ctx.input.notes !== "string" || !ctx.input.notes.trim()) {
                errs.push("notes must be non-empty.")
              }
              return errs
            },
          },
        ],
        apply: (ctx) => {
          const prior = takesOf(ctx)
          const maxExisting = prior.reduce((m, t) => Math.max(m, t.takeNumber), 0)
          const takeNumber =
            typeof ctx.input.takeNumber === "number" && Number.isInteger(ctx.input.takeNumber)
              ? ctx.input.takeNumber
              : maxExisting + 1
          const id = `take-${String(takeNumber).padStart(3, "0")}`
          const file = `.atelier/items/${ctx.item.id}/takes/${id}.yaml`
          const qcRaw = ctx.input.qcStatus
          const qcStatus: "passed" | "pending" | "failed" =
            qcRaw === "passed" || qcRaw === "failed" ? qcRaw : "pending"
          const take: ShotTake = {
            takeNumber,
            id,
            artist: ctx.actor,
            mediaUri: String(ctx.input.mediaUri).trim(),
            mediaDigest: String(ctx.input.mediaDigest).trim(),
            qcStatus,
            notes: String(ctx.input.notes).trim(),
            file,
          }
          return {
            item: {
              fields: {
                ...(ctx.item.fields ?? {}),
                takes: [...prior, take],
                latestTakeNumber: Math.max(takeNumber, ...prior.map((t) => t.takeNumber), 0),
              },
            },
            sidecars: [{ relativePath: file, content: take as unknown as Record<string, unknown> }],
            commitMessage: `submit ${id} for ${ctx.item.id}`,
          }
        },
      },

      select: {
        description: "Supervisor selects a specific take (including an earlier take) with rationale.",
        from: "review",
        to: "selected",
        git: "commit-branch",
        by: roleCheck("supervisor"),
        requires: [
          hasTake,
          ...(requireQcPass ? [qcPassedGuard] : []),
          {
            id: "selection-rationale",
            description: "Supervisor selection requires a non-empty `rationale`.",
            scope: "execute",
            check: (ctx) =>
              typeof ctx.input.rationale === "string" && ctx.input.rationale.trim().length > 0
                ? []
                : ["Selection requires a non-empty `rationale` explaining why this take won."],
          },
        ],
        apply: (ctx) => {
          const num = Number(ctx.input.takeNumber)
          const chosen = takesOf(ctx).find((t) => t.takeNumber === num)!
          const allTakeNumbers = takesOf(ctx).map((t) => t.takeNumber)
          const file = `.atelier/items/${ctx.item.id}/selection.yaml`
          const rationale = String(ctx.input.rationale).trim()
          const selectionRecord = {
            shotId: ctx.item.id,
            selectedTakeNumber: chosen.takeNumber,
            selectedTakeId: chosen.id,
            takeFile: chosen.file,
            mediaUri: chosen.mediaUri,
            mediaDigest: chosen.mediaDigest,
            comparedTakes: allTakeNumbers,
            supervisor: ctx.actor,
            rationale,
          }
          return {
            item: {
              stage: "selected",
              fields: {
                ...(ctx.item.fields ?? {}),
                selectedTakeNumber: chosen.takeNumber,
                selectedTakeId: chosen.id,
                selectedMediaUri: chosen.mediaUri,
                selectedMediaDigest: chosen.mediaDigest,
                selectionRationale: rationale,
                selectedBy: ctx.actor,
                selectionFile: file,
              },
            },
            sidecars: [{ relativePath: file, content: selectionRecord }],
            commitMessage: `select ${chosen.id} for ${ctx.item.id}`,
          }
        },
      },
    },
  })
}

export const fixedSupervisorOnlyRule: ReviewRule = {
  id: "film-supervisor-only",
  description: "Fixed workaround: only a supervisor may approve a shot review (still bound to tip commit, not an earlier take).",
  phase: "actor",
  check: (ctx) =>
    ctx.actor === "supervisor" || ctx.actor.startsWith("supervisor:")
      ? []
      : [`actor ${ctx.actor} is not a supervisor.`],
}
