// The tasks a workflow answers, built from the records a session reads.
import { Effect } from "effect"
import { type GitError, type Session, checklistSection, recordBranch, section } from "@atelier/core"
import type { PlanTask, ReviewTask, ValidateTask } from "./api.ts"

export class TaskError extends Error {
  readonly _tag = "TaskError"
}

const part = (body: string, heading: string) => section(body, 2, heading)?.trim() ?? ""

/** The paths the item's branch changes since it left the base. */
export function changedPaths(s: Session, id: string): Effect.Effect<string[], GitError> {
  return Effect.gen(function* () {
    const tip = s.work.item(id)?.located.branch?.tip
    if (!tip) return []
    const out = yield* s.git.text(["diff", "-z", "--name-only", "--no-renames", `${s.view.baseTip}...${tip}`])
    return out.split("\0").filter(Boolean)
  })
}

const latestReview = (s: Session, id: string) => s.work.item(id)?.dir.reviews.toSorted((a, b) => a.name.round - b.name.round).at(-1)

export function reviewTask(s: Session, id: string): Effect.Effect<ReviewTask, GitError | TaskError> {
  return Effect.gen(function* () {
    const i = s.work.item(id)
    if (!i) return yield* Effect.fail(new TaskError(`no item ${id} on the base or any branch this clone has`))
    const body = i.dir.item.body
    const mission = i.dir.item.mission ? s.work.mission(i.dir.item.mission) : undefined
    return {
      kind: "review" as const,
      id,
      title: i.dir.item.title,
      goal: part(body, "Goal"),
      scope: part(body, "Scope"),
      outcome: mission ? part(mission.dir.mission.body, "Outcome") : "",
      paths: yield* changedPaths(s, id),
      round: latestReview(s, id)?.name.round ?? 1,
      checklist: checklistSection(body)?.content.trim() ?? "",
      report: part(body, "Report"),
    }
  })
}

export function planTask(s: Session, id: string): Effect.Effect<PlanTask, TaskError> {
  const m = s.work.mission(id)
  if (!m) return Effect.fail(new TaskError(`no mission ${id} on the base or any branch this clone has`))
  const body = m.dir.mission.body
  return Effect.succeed({
    kind: "plan" as const,
    id,
    title: m.dir.mission.title,
    why: part(body, "Why"),
    outcome: part(body, "Outcome"),
    criteria: part(body, "Success criteria"),
    items: s.work.items.filter((i) => i.dir.item.mission === id).map((i) => `${i.dir.item.id}: ${i.dir.item.title}`),
  })
}

/**
 * The latest review of item `id` as committed on its branch, with `verdict`
 * when the reviewer has not recorded one yet: a draft in a checkout is not
 * read, so what is validated is what would merge.
 */
export function validateTask(s: Session, id: string, verdict?: ValidateTask["verdict"]): Effect.Effect<ValidateTask, GitError | TaskError> {
  return Effect.gen(function* () {
    if (!s.work.item(id)) return yield* Effect.fail(new TaskError(`no item ${id} on the base or any branch this clone has`))
    const r = latestReview(s, id)
    if (!r) return yield* Effect.fail(new TaskError(`${id} has no review on ${recordBranch(s.view.config, id)} to validate`))
    const v = verdict ?? r.review.verdict
    if (!v) return yield* Effect.fail(new TaskError(`the latest review of ${id} has no verdict yet; name the verdict to check`))
    return {
      kind: "validate" as const,
      id,
      verdict: v,
      reviewer: r.review.reviewers.at(-1) ?? "",
      round: r.name.round,
      review: r.review.body,
      paths: yield* changedPaths(s, id),
    }
  })
}
