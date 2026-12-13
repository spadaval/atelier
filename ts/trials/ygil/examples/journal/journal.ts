// Project helpers for the "Journal publishing" example in design.md
// (inspired by PLOS One editorial & peer-review process).
import {
  type ActionContext,
  type ActionDiscoverContext,
  type Guard,
  type ReviewRule,
  type WorkflowDefinition,
  workflow,
} from "@atelier/workflow"

export interface RefereeReport {
  readonly id: string
  readonly revision: string
  readonly referee: string
  readonly recommendation: "favorable" | "revise" | "reject"
  readonly summary: string
  readonly file: string
}

export interface DecisionLetter {
  readonly id: string
  readonly revision: string
  readonly editor: string
  readonly outcome: "revise" | "consult" | "accept"
  readonly rationale: string
  readonly file: string
}

function roleCheck(role: string) {
  return (ctx: ActionDiscoverContext): readonly string[] =>
    ctx.actor === role || ctx.actor.startsWith(`${role}:`)
      ? []
      : [`actor ${ctx.actor} is not authorized; requires role ${role}.`]
}

export function currentRevision(ctx: ActionDiscoverContext): string {
  const rev = ctx.item.fields?.manuscriptRevision
  return typeof rev === "string" && rev.trim() ? rev.trim() : ctx.change.headCommit.slice(0, 12)
}

export function reportsForCurrentRevision(ctx: ActionDiscoverContext): readonly RefereeReport[] {
  const rev = currentRevision(ctx)
  const raw = ctx.item.fields?.reports
  if (!Array.isArray(raw)) return []
  return (raw as readonly RefereeReport[]).filter((r) => r.revision === rev)
}

export function requireReports(minCount: number): Guard {
  return {
    id: `reports-min-${minCount}`,
    description: `At least ${minCount} referee report(s) must exist for the current manuscript revision.`,
    scope: "discover",
    check: (ctx) => {
      const count = reportsForCurrentRevision(ctx).length
      return count >= minCount
        ? []
        : [`current revision ${currentRevision(ctx)} has ${count} referee report(s); requires at least ${minCount}.`]
    },
  }
}

export const responseLetterRequired: Guard = {
  id: "response-letter-required",
  description: "Returning a revision requires a non-empty `responseLetter` and updated `manuscriptRevision`.",
  scope: "execute",
  check: (ctx) => {
    const errs: string[] = []
    if (typeof ctx.input.responseLetter !== "string" || !ctx.input.responseLetter.trim()) {
      errs.push("Author return requires a non-empty `responseLetter`.")
    }
    if (typeof ctx.input.manuscriptRevision !== "string" || !ctx.input.manuscriptRevision.trim()) {
      errs.push("Author return must declare the new `manuscriptRevision` (e.g. \"r2\").")
    }
    return errs
  },
}

const decisionLetterRequired: Guard = {
  id: "decision-letter-required",
  description: "Editorial decision must include a non-empty `letter` attached to the current revision.",
  scope: "execute",
  check: (ctx) =>
    typeof ctx.input.letter === "string" && ctx.input.letter.trim().length > 0
      ? []
      : ["Editorial decision requires a non-empty decision `letter`."],
}

export function manuscriptWorkflow(opts: { readonly minReports?: number } = {}): WorkflowDefinition {
  const minReports = opts.minReports ?? 1
  const reportsGuard = requireReports(minReports)

  const recordDecisionLetter = (ctx: ActionContext, outcome: "revise" | "consult" | "accept", nextStage: string) => {
    const rev = currentRevision(ctx)
    const prior = Array.isArray(ctx.item.fields?.decisionLetters)
      ? (ctx.item.fields.decisionLetters as readonly DecisionLetter[])
      : []
    const seq = prior.length + 1
    const id = `dl-${seq}-${rev}`
    const file = `.atelier/items/${ctx.item.id}/decisions/${id}.yaml`
    const letterText = String(ctx.input.letter).trim()
    const entry: DecisionLetter = {
      id,
      revision: rev,
      editor: ctx.actor,
      outcome,
      rationale: letterText,
      file,
    }
    return {
      item: {
        stage: nextStage,
        fields: {
          ...(ctx.item.fields ?? {}),
          decisionLetters: [...prior, entry],
          latestDecisionRevision: rev,
          latestDecisionOutcome: outcome,
        },
      },
      sidecars: [
        {
          relativePath: file,
          content: {
            ...entry,
            commit: ctx.change.headCommit,
            attachedToRevision: rev,
          },
        },
      ],
      commitMessage: `${outcome} ${ctx.item.id} (${rev})`,
    }
  }

  return workflow({
    name: `journal:manuscript(minReports=${minReports})`,
    kind: "manuscript",
    initialStage: "draft",
    terminalStages: ["accepted"],
    metadata: { minReports },
    actions: {
      submit: {
        description: "Submit manuscript draft to peer review.",
        from: "draft",
        to: "review",
        git: "commit-branch",
        by: roleCheck("author"),
        apply: (ctx) => {
          const rev =
            typeof ctx.input.manuscriptRevision === "string" && ctx.input.manuscriptRevision.trim()
              ? ctx.input.manuscriptRevision.trim()
              : "r1"
          return {
            item: {
              stage: "review",
              fields: {
                ...(ctx.item.fields ?? {}),
                manuscriptRevision: rev,
                author: ctx.actor,
              },
            },
            commitMessage: `submit manuscript ${ctx.item.id} (${rev})`,
          }
        },
      },

      report: {
        description: "Referee records a peer-review report on the current manuscript revision (cannot accept).",
        from: "review",
        git: "commit-branch",
        by: roleCheck("referee"),
        requires: [
          {
            id: "report-fields",
            description: "Referee report requires `recommendation` (favorable|revise|reject) and `summary`.",
            scope: "execute",
            check: (ctx) => {
              const errs: string[] = []
              if (!["favorable", "revise", "reject"].includes(String(ctx.input.recommendation))) {
                errs.push("recommendation must be favorable, revise, or reject.")
              }
              if (typeof ctx.input.summary !== "string" || !ctx.input.summary.trim()) {
                errs.push("summary must be non-empty.")
              }
              return errs
            },
          },
        ],
        apply: (ctx) => {
          const rev = currentRevision(ctx)
          const prior = Array.isArray(ctx.item.fields?.reports)
            ? (ctx.item.fields.reports as readonly RefereeReport[])
            : []
          const id = `rep-${prior.length + 1}-${rev}`
          const file = `.atelier/items/${ctx.item.id}/reports/${id}.yaml`
          const entry: RefereeReport = {
            id,
            revision: rev,
            referee: ctx.actor,
            recommendation: ctx.input.recommendation as "favorable" | "revise" | "reject",
            summary: String(ctx.input.summary).trim(),
            file,
          }
          return {
            item: {
              fields: {
                ...(ctx.item.fields ?? {}),
                reports: [...prior, entry],
              },
            },
            sidecars: [{ relativePath: file, content: entry as unknown as Record<string, unknown> }],
            commitMessage: `referee report ${id} on ${ctx.item.id} (${rev})`,
          }
        },
      },

      revise: {
        description: "Editor requests revision after referee reports arrive.",
        from: "review",
        to: "revision",
        git: "commit-branch",
        by: roleCheck("editor"),
        requires: [reportsGuard, decisionLetterRequired],
        apply: (ctx) => recordDecisionLetter(ctx, "revise", "revision"),
      },

      return: {
        description: "Author returns revised manuscript with point-by-point response letter to editor.",
        from: "revision",
        to: "editor",
        git: "commit-branch",
        by: roleCheck("author"),
        requires: [responseLetterRequired],
        apply: (ctx) => {
          const newRev = String(ctx.input.manuscriptRevision).trim()
          const file = `.atelier/items/${ctx.item.id}/responses/${newRev}.yaml`
          return {
            item: {
              stage: "editor",
              fields: {
                ...(ctx.item.fields ?? {}),
                manuscriptRevision: newRev,
                latestResponseFile: file,
              },
            },
            sidecars: [
              {
                relativePath: file,
                content: {
                  revision: newRev,
                  author: ctx.actor,
                  responseLetter: String(ctx.input.responseLetter).trim(),
                },
              },
            ],
            commitMessage: `return revision ${newRev} for ${ctx.item.id}`,
          }
        },
      },

      consult: {
        description: "Editor sends returned revision back to referees for another round of peer review.",
        from: "editor",
        to: "review",
        git: "commit-branch",
        by: roleCheck("editor"),
        requires: [decisionLetterRequired],
        apply: (ctx) => recordDecisionLetter(ctx, "consult", "review"),
      },

      accept: {
        description: "Editor accepts manuscript from either editorial desk or peer review.",
        from: ["editor", "review"],
        to: "accepted",
        git: "commit-branch",
        by: roleCheck("editor"),
        requires: [
          decisionLetterRequired,
          {
            id: "reports-when-in-review",
            description: `Accepting directly from peer review requires at least ${minReports} report(s) on this revision.`,
            scope: "discover",
            check: (ctx) => (ctx.item.stage === "review" ? reportsGuard.check(ctx) : []),
          },
        ],
        apply: (ctx) => recordDecisionLetter(ctx, "accept", "accepted"),
      },
    },
  })
}

/**
 * Duplicate-policy workaround needed under `@atelier/fixed`: because fixed only
 * has `review` (not `editor` vs `review` vs `consult`), we must encode editor
 * role authority inside a custom ReviewRule while still losing `consult`/`return`.
 */
export const fixedEditorOnlyReviewRule: ReviewRule = {
  id: "journal-editor-only-approval",
  description: "Only an editor (never a referee) may record an approving editorial verdict.",
  phase: "actor",
  check: (ctx) =>
    ctx.actor === "editor" || ctx.actor.startsWith("editor:")
      ? []
      : [`actor ${ctx.actor} is not an editor; favorable referee reports cannot accept a manuscript.`],
}
