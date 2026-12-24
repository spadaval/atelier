// The lead's ruling on an item at the round cap, and the history view that
// prints each override a commit records. See override.ts for the rules.
import { Effect } from "effect"
import { type Condition, cappedRound, refusal } from "./actions.ts"
import * as edit from "./edit.ts"
import { Git, type GitError } from "./git.ts"
import { type Done, type OperationError, REQUIREMENTS, type Session, itemPath, itemScope, missionPath, ownBranch, refuse, requirement, write } from "./lifecycle.ts"
import * as md from "./markdown.ts"
import { RULINGS_HEADING, type RulingKind, SKIP_BY_TRAILER, SKIP_TRAILER, mayRule, oneLine, rulingLine, rulingOn } from "./override.ts"

/**
 * `rule`: the lead of an item's mission, the holder of an item in none, or
 * the human, rules on the round that took the item to the cap, under `## Rulings` on the item's branch.
 * Either lets its holder submit the next round; `reshape` is refused until
 * the Goal, checklist or Scope on the branch differs from what that round
 * reviewed, so the lead reshapes the item first. To merge
 * past it the lead overrides the merge gate; to drop it, `drop`.
 */
export function rule(s: Session, id: string, kind: RulingKind, reason: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "rule"
    const i = s.work.item(id)
    const f = s.work.facts(id, s.caller)
    if (!i || !f) return yield* refuse(action, refusal("not found", "planner", `no item ${id} on the base or any branch this clone has`))
    const asked = cappedRound(f)
    if (asked === null)
      return yield* refuse(action, refusal("wrong status", "lead", `${id} is ${i.dir.item.status.replace("_", " ")} after ${i.dir.reviews.length ? `round ${Math.max(...i.dir.reviews.map((r) => r.name.round))}` : "no review"}: a ruling is owed only once a round at or past the cap asks for changes`))
    const out: Condition[] = []
    const scope = itemScope(s, i)
    if (!mayRule(scope))
      out.push(
        scope.mission
          ? refusal("not lead", "lead", `only ${scope.mission}'s lead${scope.lead ? `, ${scope.lead},` : ""} or the human rules on ${id}`)
          : refusal("not holder", "lead", `${id} has no mission, so only ${scope.holder ? `the thread holding it, ${scope.holder}, or ` : ""}the human rules on it`),
      )
    if (!oneLine(reason)) out.push(refusal("invalid input", "lead", "a ruling gives its reason, on one line"))
    if (rulingOn(i.dir.item.body, asked)) out.push(refusal("invalid input", "lead", `round ${asked} of ${id} is already ruled on`))
    if (out.length) return yield* refuse(action, ...out)
    const on = yield* ownBranch(s, action, id, i.located, true)
    const text = yield* s.git.show(on.tip, itemPath(id))
    if (text === undefined) return yield* refuse(action, refusal("not found", "planner", `${itemPath(id)} is not on ${on.branch}`))
    // A reshape is made before it is ruled: the Goal, checklist or Scope on
    // the branch already differs from what the capped round reviewed. So
    // the ruling alone decides whether the next submit may go ahead
    // (`roundCap`), for the model and the operation alike.
    if (kind === "reshape") {
      const reviewed = i.dir.reviews.find((r) => r.name.round === asked)!.review.commit
      const then = (yield* s.git.commit(reviewed)) ? yield* s.git.show(reviewed, itemPath(id)) : undefined
      const body = edit.bodyOf(text)
      if (then === undefined || REQUIREMENTS.every((name) => requirement(edit.bodyOf(then), name) === requirement(body, name)))
        return yield* refuse(
          action,
          refusal(
            "not reshaped",
            "lead",
            `${id}'s Goal, ${md.CHECKLIST_HEADING} and Scope on ${on.branch} read as round ${asked} reviewed them${then === undefined ? " (its reviewed commit is not in this clone)" : ""}: commit the new shape there first, then rule`,
            true,
          ),
        )
    }
    const line = rulingLine({ round: asked, kind, by: s.caller, at: s.now(), reason })
    const updated = edit.editBody(text, (body) => {
      const now = (md.section(body, 2, RULINGS_HEADING) ?? "").trim()
      return edit.setSection(body, RULINGS_HEADING, now ? `${now}\n${line}` : line)
    })
    const written = yield* write(s, on, [{ path: itemPath(id), text: updated }], `Rule on ${id}'s round ${asked}: ${kind}`)
    const next = kind === "fix" ? `its holder fixes it and submits round ${asked + 1}` : `its holder builds the new shape and submits round ${asked + 1}`
    return { action, id, written, said: `Ruled on ${id}'s round ${asked}: ${kind}. Next, ${next}.` }
  })
}

// ---------------------------------------------------------------- history

/** One commit that changed a record, with the overrides its trailers record. */
export interface Logged {
  readonly commit: string
  readonly time: string
  readonly subject: string
  /** Each `Atelier-Skip` trailer: `<rule>: <reason>`. */
  readonly skips: readonly string[]
  /** The thread an `Atelier-Skip-By` trailer names; null where the commit does not say. */
  readonly by: string | null
}

/**
 * Every commit on the base, local branches and the forge's branches that
 * changed the records of `id` (every record without one), newest first.
 * A merge is listed only when it records an override: otherwise it only
 * brings in changes listed where they were made.
 */
export function history(s: Session, id?: string): Effect.Effect<Logged[], GitError> {
  return Effect.gen(function* () {
    const config = s.view.config
    const trailer = (key: string) => `%(trailers:key=${key},valueonly,separator=%x1f)`
    const paths = id ? [itemPath(id).replace(/item\.md$/, ""), missionPath(id).replace(/mission\.md$/, "")] : [".atelier/"]
    const out = yield* new Git(s.view.root).text([
      "log",
      "--full-history",
      "--topo-order",
      "--no-color",
      `--format=%x01%H%x02%P%x02%cI%x02%s%x02${trailer(SKIP_TRAILER)}%x02${trailer(SKIP_BY_TRAILER)}`,
      config.baseBranch,
      "--branches",
      ...(config.forgeRemote ? [`--remotes=${config.forgeRemote}`] : []),
      "--",
      ...paths,
    ])
    return out
      .split("\x01")
      .filter((x) => x.trim())
      .flatMap((entry) => {
        const [commit = "", parents = "", time = "", subject = "", skips = "", by = ""] = entry.replace(/\n+$/, "").split("\x02")
        const logged = {
          commit,
          time,
          subject,
          skips: skips.split("\x1f").map((x) => x.trim()).filter(Boolean),
          by: by.split("\x1f").map((x) => x.trim()).filter(Boolean)[0] ?? null,
        }
        return parents.trim().includes(" ") && !logged.skips.length ? [] : [logged]
      })
  })
}

/** `<time> <commit> <subject>`, then each override with the thread that passed it. */
export function logLine(l: Logged): string {
  const skips = l.skips.map((x) => `skip ${x} (${l.by ? `by ${l.by}` : "thread not recorded"})`)
  return [`${l.time} ${l.commit.slice(0, 12)} ${l.subject}`, ...skips].join("; ")
}
