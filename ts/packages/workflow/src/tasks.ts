// The tasks a workflow answers, built from the records a session reads.
import { Effect } from "effect"
import { type GitError, type ReviewFile, type Session, checklistSection, recordBranch, round, section } from "@atelier/core"
import type { PlanTask, ReviewTask, ValidateTask } from "./api.ts"
import { type Base, sessionProblem } from "./policy.ts"

export class TaskError extends Error {
  readonly _tag = "TaskError"
}

const part = (body: string, heading: string) => section(body, 2, heading)?.trim() ?? ""

/** The paths the item's unmerged branch changes since it left `base`, or undefined when no unmerged branch holds it. */
export function changedPaths(s: Session, id: string, base = s.view.baseTip): Effect.Effect<string[] | undefined, GitError> {
  return Effect.gen(function* () {
    const b = s.work.item(id)?.located.branch
    if (!b || b.merged) return undefined
    const out = yield* s.git.text(["diff", "-z", "--name-only", "--no-renames", `${base}...${b.tip}`])
    return out.split("\0").filter(Boolean)
  })
}

/** The round an item's review is in, as the core decides it. */
const roundOf = (s: Session, id: string) => {
  const f = s.work.facts(id, s.caller)
  return f ? round(f).number : 1
}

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
      paths: (yield* changedPaths(s, id)) ?? [],
      round: roundOf(s, id),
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
 * The review whose verdict counts for item `id`, as committed on its branch,
 * with the paths that branch changes since it left `base`. An approved item
 * gives the approval the merge gate reads, and its recorded verdict stands.
 * An item in review gives the round's pending review, the caller's if it
 * holds one, with the verdict it proposes. A session that reads branches
 * differently from `base` is refused. Anything else is refused rather
 * than guessed: a draft in a checkout is not read, and a change whose branch
 * is gone has no paths to check.
 */
export function validateTask(s: Session, base: Base, id: string, verdict?: ValidateTask["verdict"]): Effect.Effect<ValidateTask, GitError | TaskError> {
  return Effect.gen(function* () {
    // The session chose each record's copy, the item's tip and its merge state
    // by the checkout's configuration; they count only if the base reads them the same way.
    const differ = sessionProblem(base, s.view.config, s.view.baseTip)
    if (differ) return yield* Effect.fail(new TaskError(differ))
    const i = s.work.item(id)
    const f = s.work.facts(id, s.caller)
    if (!i || !f) return yield* Effect.fail(new TaskError(`no item ${id} on the base or any branch this clone has`))
    const status = i.dir.item.status
    let review: ReviewFile | undefined
    let v: ValidateTask["verdict"] | undefined
    if (status === "approved") {
      review = i.facts.approval()
      if (!review) return yield* Effect.fail(new TaskError(`${id} is approved, but no review of its latest round approves it`))
      v = review.review.verdict!
      if (verdict !== undefined && verdict !== v)
        return yield* Effect.fail(new TaskError(`${id}'s approval ${review.name.round}-${review.name.suffix} records ${v}; a recorded verdict is validated as it stands, not as --verdict ${verdict}`))
    } else if (status === "in_review") {
      const n = round(f).number
      const pending = i.dir.reviews.filter((r) => r.name.round === n && r.review.verdict === null)
      review = pending.find((r) => r.review.reviewers.at(-1) === s.caller) ?? (pending.length === 1 ? pending[0] : undefined)
      if (!review)
        return yield* Effect.fail(
          new TaskError(pending.length ? `round ${n} of ${id} has ${pending.length} pending reviews and you hold none of them; validate as the reviewer who holds one` : `round ${n} of ${id} has no pending review on ${recordBranch(s.view.config, id)}`),
        )
      if (verdict === undefined) return yield* Effect.fail(new TaskError(`review ${review.name.round}-${review.name.suffix} of ${id} has no verdict yet; name the one to check with --verdict`))
      v = verdict
    } else return yield* Effect.fail(new TaskError(`${id} is ${status.replace("_", " ")}; only an item in review or approved has a verdict to validate`))
    const paths = yield* changedPaths(s, id, base.tip)
    if (!paths) return yield* Effect.fail(new TaskError(`no unmerged branch holds ${id}, so the paths its change touches are unknown; validation checks a change before it merges`))
    return { kind: "validate" as const, id, verdict: v, reviewer: review.review.reviewers.at(-1) ?? "", round: review.name.round, review: review.review.body, paths }
  })
}
