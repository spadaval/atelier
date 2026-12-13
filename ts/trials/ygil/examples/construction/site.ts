// Project helpers for the "Construction coordination" RFI example in design.md
// (inspired by Autodesk Build RFI handoffs).
import {
  type ActionDiscoverContext,
  type Guard,
  type MergeRule,
  type WorkflowDefinition,
  workflow,
} from "@atelier/workflow"

export interface RfiReply {
  readonly id: string
  readonly drawingRevision: string
  readonly specialist: string
  readonly discipline: string
  readonly body: string
  readonly file: string
}

export interface OfficialAnswerRecord {
  readonly drawingRevision: string
  readonly replyId: string
  readonly designatedBy: string
  readonly note: string
  readonly closed: boolean
}

function roleCheck(role: string) {
  return (ctx: ActionDiscoverContext): readonly string[] =>
    ctx.actor === role || ctx.actor.startsWith(`${role}:`)
      ? []
      : [`actor ${ctx.actor} is not authorized; requires role ${role}.`]
}

export function currentDrawingRevision(ctx: ActionDiscoverContext): string {
  const rev = ctx.item.fields?.drawingRevision
  return typeof rev === "string" && rev.trim() ? rev.trim() : "rev-A"
}

export function repliesForCurrentDrawing(ctx: ActionDiscoverContext): readonly RfiReply[] {
  const rev = currentDrawingRevision(ctx)
  const raw = ctx.item.fields?.replies
  if (!Array.isArray(raw)) return []
  return (raw as readonly RfiReply[]).filter((r) => r.drawingRevision === rev)
}

export const selectedReplyGuard: Guard = {
  id: "selected-reply",
  description: "Closing an RFI requires an official reply designated for the current drawing revision.",
  scope: "discover",
  check: (ctx) => {
    const rev = currentDrawingRevision(ctx)
    const selectedId = ctx.item.fields?.selectedReplyId
    const selectedRev = ctx.item.fields?.selectedReplyRevision
    if (typeof selectedId !== "string" || !selectedId) {
      return [`no official reply has been designated for drawing ${rev}.`]
    }
    if (selectedRev !== rev) {
      return [
        `designated reply ${selectedId} was for earlier drawing ${String(selectedRev ?? "unknown")}, not current drawing ${rev}; designate a current reply before closing.`,
      ]
    }
    return []
  },
}

export function rfiWorkflow(opts: { readonly requiredDiscipline?: string } = {}): WorkflowDefinition {
  const requiredDiscipline = opts.requiredDiscipline

  const disciplineGuard: readonly Guard[] = requiredDiscipline
    ? [
        {
          id: `require-discipline-${requiredDiscipline}`,
          description: `At least one reply from discipline "${requiredDiscipline}" is required for the current drawing.`,
          scope: "discover",
          check: (ctx) => {
            const has = repliesForCurrentDrawing(ctx).some((r) => r.discipline === requiredDiscipline)
            return has
              ? []
              : [`current drawing ${currentDrawingRevision(ctx)} has no reply from required discipline "${requiredDiscipline}".`]
          },
        },
      ]
    : []

  return workflow({
    name: requiredDiscipline ? `construction:rfi(require=${requiredDiscipline})` : "construction:rfi",
    kind: "rfi",
    initialStage: "open",
    terminalStages: ["closed"],
    metadata: { requiredDiscipline: requiredDiscipline ?? null },
    actions: {
      reply: {
        description: "Specialist appends a technical reply without moving the RFI out of open.",
        from: "open",
        git: "commit-branch",
        by: roleCheck("specialist"),
        requires: [
          {
            id: "reply-body",
            description: "Reply requires non-empty `discipline` and `body`.",
            scope: "execute",
            check: (ctx) => {
              const errs: string[] = []
              if (typeof ctx.input.discipline !== "string" || !ctx.input.discipline.trim()) {
                errs.push("Reply requires a non-empty `discipline` (e.g. structural, mep).")
              }
              if (typeof ctx.input.body !== "string" || !ctx.input.body.trim()) {
                errs.push("Reply requires a non-empty `body`.")
              }
              return errs
            },
          },
        ],
        apply: (ctx) => {
          const rev = currentDrawingRevision(ctx)
          const prior = Array.isArray(ctx.item.fields?.replies)
            ? (ctx.item.fields.replies as readonly RfiReply[])
            : []
          const id = `reply-${prior.length + 1}`
          const file = `.atelier/items/${ctx.item.id}/replies/${id}.yaml`
          const entry: RfiReply = {
            id,
            drawingRevision: rev,
            specialist: ctx.actor,
            discipline: String(ctx.input.discipline).trim(),
            body: String(ctx.input.body).trim(),
            file,
          }
          return {
            item: {
              fields: {
                ...(ctx.item.fields ?? {}),
                drawingRevision: rev,
                replies: [...prior, entry],
              },
            },
            sidecars: [{ relativePath: file, content: entry as unknown as Record<string, unknown> }],
            commitMessage: `rfi reply ${id} on ${ctx.item.id} (${rev})`,
          }
        },
      },

      designate: {
        description: "Manager designates one specialist reply as the official response for the current drawing.",
        from: "open",
        git: "commit-branch",
        by: roleCheck("manager"),
        requires: [
          ...disciplineGuard,
          {
            id: "reply-exists-for-drawing",
            description: "Input `replyId` must refer to a reply filed against the current drawing revision.",
            scope: "execute",
            check: (ctx) => {
              const rev = currentDrawingRevision(ctx)
              const replyId = typeof ctx.input.replyId === "string" ? ctx.input.replyId.trim() : ""
              const match = repliesForCurrentDrawing(ctx).find((r) => r.id === replyId)
              if (!match) {
                return [`reply ${JSON.stringify(replyId)} does not exist on current drawing ${rev}.`]
              }
              return []
            },
          },
        ],
        apply: (ctx) => {
          const rev = currentDrawingRevision(ctx)
          const replyId = String(ctx.input.replyId).trim()
          const note = typeof ctx.input.note === "string" ? ctx.input.note.trim() : ""
          return {
            item: {
              fields: {
                ...(ctx.item.fields ?? {}),
                selectedReplyId: replyId,
                selectedReplyRevision: rev,
                selectedBy: ctx.actor,
                officialNote: note,
              },
            },
            commitMessage: `designate ${replyId} as official response for ${ctx.item.id} (${rev})`,
          }
        },
      },

      close: {
        description: "Manager closes the RFI with its designated official response.",
        from: "open",
        to: "closed",
        git: "commit-branch",
        by: roleCheck("manager"),
        requires: [selectedReplyGuard, ...disciplineGuard],
        apply: (ctx) => {
          const rev = currentDrawingRevision(ctx)
          const selectedId = String(ctx.item.fields?.selectedReplyId ?? "")
          const history = Array.isArray(ctx.item.fields?.priorOfficialAnswers)
            ? (ctx.item.fields.priorOfficialAnswers as readonly OfficialAnswerRecord[])
            : []
          const closedRecord: OfficialAnswerRecord = {
            drawingRevision: rev,
            replyId: selectedId,
            designatedBy: String(ctx.item.fields?.selectedBy ?? ctx.actor),
            note: String(ctx.item.fields?.officialNote ?? ""),
            closed: true,
          }
          return {
            item: {
              stage: "closed",
              fields: {
                ...(ctx.item.fields ?? {}),
                priorOfficialAnswers: [...history, closedRecord],
              },
            },
            commitMessage: `close ${ctx.item.id} (${rev}, official=${selectedId})`,
          }
        },
      },

      reopen: {
        description: "Manager reopens a closed RFI for a revised drawing, preserving earlier answers as historical.",
        from: "closed",
        to: "open",
        git: "commit-branch",
        by: roleCheck("manager"),
        requires: [
          {
            id: "new-drawing-revision",
            description: "Reopening requires a new `drawingRevision` distinct from the closed drawing.",
            scope: "execute",
            check: (ctx) => {
              const nextRev = typeof ctx.input.drawingRevision === "string" ? ctx.input.drawingRevision.trim() : ""
              const cur = currentDrawingRevision(ctx)
              if (!nextRev) return ["Reopen requires a non-empty `drawingRevision` (e.g. \"rev-B\")."]
              if (nextRev === cur) return [`drawingRevision must differ from closed drawing ${cur}.`]
              return []
            },
          },
        ],
        apply: (ctx) => {
          const nextRev = String(ctx.input.drawingRevision).trim()
          const reason = typeof ctx.input.reason === "string" ? ctx.input.reason.trim() : "Revised drawing issued."
          return {
            item: {
              stage: "open",
              fields: {
                ...(ctx.item.fields ?? {}),
                drawingRevision: nextRev,
                reopenReason: reason,
                // Deliberately leave selectedReplyRevision at the old drawing so closing immediately is refused
                // while keeping priorOfficialAnswers intact and readable!
              },
            },
            commitMessage: `reopen ${ctx.item.id} for drawing ${nextRev}`,
          }
        },
      },
    },
  })
}

export const fixedRfiMergeGuard: MergeRule = {
  id: "rfi-designated-before-close",
  description: "Fixed workaround: block merge unless fields.selectedReplyId is set.",
  check: (ctx) =>
    typeof ctx.item.fields?.selectedReplyId === "string" && ctx.item.fields.selectedReplyId
      ? []
      : ["No official reply designated in fields.selectedReplyId."],
}
