// The planner's record operations: `set` changes an item's or a mission's
// fields, and `drop` ends one that will not be done. Ported from
// crates/atelier-cli/src/plan.rs. Each is checked and committed as the
// lifecycle operations are (`lifecycle.ts`): from the branch tip it read,
// by compare-and-swap, and refused before anything is written.
//
// Where a change goes follows the current tool. An item changes on any
// branch that will merge: its own started branch edits its working copy,
// another branch its base copy. An agreed mission changes on a backlog
// branch, a proposed one on its own branch. A started item's drop or a
// plan's drop names what else its branch holds, since that branch will
// then never merge.
import { Effect } from "effect"
import { type Condition, NEEDS_HUMAN, STARTED, holder, refusal } from "./actions.ts"
import { dropFinding } from "./deferred.ts"
import * as edit from "./edit.ts"
import {
  type Done,
  type LeftBehind,
  type OnBranch,
  type OperationError,
  type Session,
  Refused,
  backlogBranch,
  itemPath,
  merging,
  missionPath,
  ownBranch,
  refuse,
  write,
} from "./lifecycle.ts"
import * as md from "./markdown.ts"
import { PRIORITY_ORDER, type Priority, parseDecisions, parseItem, parseMission } from "./records.ts"
import { named, recordBranch, unagreed } from "./repository.ts"

import { HUMAN } from "./override.ts"
/** The thread that stands for the human, as `--thread human` names it (defined with the override's rules). */
export { HUMAN }

// ------------------------------------------------------------- who and where

type ItemEntry = NonNullable<ReturnType<Session["work"]["item"]>>
type MissionEntry = NonNullable<ReturnType<Session["work"]["mission"]>>

/**
 * Who may change or end an item: anyone while it is open; once started,
 * its holder, its mission's lead or planners, or the human, so no other
 * thread ends work someone holds. A take-over (`start`) is how another
 * thread takes responsibility for it first.
 */
function itemActor(s: Session, action: string, i: ItemEntry): Condition | null {
  if (!STARTED.includes(i.dir.item.status)) return null
  const f = s.work.facts(i.dir.item.id, s.caller)!
  const m = i.dir.item.mission ? s.work.mission(i.dir.item.mission) : undefined
  const may = [holder(f), f.lead, ...(m?.dir.mission.planners ?? []), HUMAN]
  if (may.includes(s.caller)) return null
  return refusal(
    "not holder",
    "implementer",
    `${i.dir.item.id} is ${i.dir.item.status.replace("_", " ")}, held by ${holder(f) ?? "nobody"}: only its holder${m ? `, its mission's lead or planners` : ""} or the human may ${action} it; take it over with atelier start ${i.dir.item.id} first`,
  )
}

/** Who may change or end a mission: its lead, a planner, or the human. */
function missionActor(s: Session, action: string, m: MissionEntry): Condition | null {
  const mission = m.dir.mission
  if (mission.lead === s.caller || mission.planners.includes(s.caller) || s.caller === HUMAN) return null
  return refusal("not lead", "lead", `only ${mission.id}'s lead${mission.lead ? `, ${mission.lead},` : ""} a planner or the human may ${action} it`)
}

/** The checkout's branch when it is an Atelier branch, else a backlog branch for this change. */
function defaultBranch(s: Session, verb: string, id: string, backlogOnly = false): string {
  const b = s.checkout.branch
  const n = b && b !== s.view.config.baseBranch ? named(s.view.config, b) : undefined
  if (n && (!backlogOnly || n.kind === "backlog")) return b!
  return `${s.view.config.branchPrefix}backlog/${verb}-${id}`
}

const oneLine = (x: string) => x.trim() !== "" && !/[\n\r]/.test(x)

/** The item's copy on the branch it is written on. */
function copyAt(s: Session, action: string, on: OnBranch, i: ItemEntry) {
  return Effect.gen(function* () {
    const id = i.dir.item.id
    const text = yield* s.git.show(on.tip, itemPath(id))
    if (text === undefined) {
      const own = recordBranch(s.view.config, id)
      if (!i.located.base && i.located.branch && !i.located.branch.merged)
        return yield* refuse(action, refusal("branch", "planner", `${id} exists only on its branch ${own}: ${action} it there`))
      return yield* refuse(action, refusal("proposed", "planner", `${id} is not on ${on.branch}${i.proposed ? `: it is proposed on ${i.source}, so ${action} it there` : ""}`))
    }
    const item = yield* Effect.try({ try: () => parseItem(itemPath(id), text), catch: (e) => new Refused(action, [refusal("invalid input", "planner", (e as Error).message)]) })
    if (item.status === "done" || item.status === "dropped") return yield* refuse(action, refusal("wrong status", "planner", `${id} is already ${item.status} on ${on.branch}`))
    return { text, item }
  })
}

// --------------------------------------------------------------------- set

/** The fields `set` changes; a field left out stays as it is. A null clears an optional one. */
export interface Fields {
  readonly title?: string
  readonly priority?: string
  readonly labels?: readonly string[]
  readonly mission?: string | null
  readonly blockedBy?: readonly string[]
  readonly causedBy?: string | null
}

const ITEM_ONLY = { priority: "--priority", mission: "--mission", blockedBy: "--blocked-by", causedBy: "--caused-by" } as const

/**
 * `set`: changes the fields of an item that is not done or dropped, or of
 * an open mission. On a started item's own branch it edits the working
 * copy; on any other branch that will merge, the base's copy, which the
 * item's branch picks up when it merges the base. Moving an item into or
 * out of a proposed mission is that plan's change, made on its branch.
 */
export function set(s: Session, id: string, fields: Fields, onto?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "set"
    const given = Object.entries(fields).filter(([, v]) => v !== undefined).map(([k]) => k)
    if (!given.length) return yield* refuse(action, refusal("invalid input", "planner", "name at least one field to set: --title, --priority, --labels, --mission, --blocked-by or --caused-by"))
    if (fields.title !== undefined && !oneLine(fields.title)) return yield* refuse(action, refusal("invalid input", "planner", "a title is one line of text"))
    if (fields.labels?.some((l) => !oneLine(l) || l.includes(","))) return yield* refuse(action, refusal("invalid input", "planner", "each label is one line with no comma"))
    if (s.work.mission(id) && !s.work.item(id)) return yield* setMission(s, id, fields, given, onto)
    const i = s.work.item(id)
    if (!i) return yield* refuse(action, refusal("not found", "planner", `no item or mission ${id} on the base or any branch this clone has`))
    if (fields.priority !== undefined && !PRIORITY_ORDER.includes(fields.priority as Priority))
      return yield* refuse(action, refusal("invalid input", "planner", `a priority is one of ${PRIORITY_ORDER.join(", ")}`))
    if (fields.causedBy && !oneLine(fields.causedBy)) return yield* refuse(action, refusal("invalid input", "planner", "a cause is one item ID or commit, on one line"))
    for (const b of fields.blockedBy ?? []) {
      if (b === id) return yield* refuse(action, refusal("invalid input", "planner", `${id} cannot block itself`))
      if (!s.work.item(b)) return yield* refuse(action, refusal("not found", "planner", `no item ${b}, which it would be blocked by`))
    }
    if (fields.mission) {
      const m = s.work.mission(fields.mission)
      if (!m) return yield* refuse(action, refusal("not found", "planner", `no mission ${fields.mission} on the base or any branch this clone has`))
      if (m.dir.mission.status !== "open" && m.dir.mission.status !== "draft") return yield* refuse(action, refusal("wrong status", "planner", `mission ${fields.mission} is ${m.dir.mission.status}`))
    }
    const status = i.dir.item.status
    if (status === "done" || status === "dropped") return yield* refuse(action, refusal("wrong status", "planner", `${id} is ${status}`))
    const actor = itemActor(s, action, i)
    if (actor) return yield* refuse(action, actor)
    const own = recordBranch(s.view.config, id)
    const branch = onto ?? defaultBranch(s, "set", id)
    const on = branch === own ? yield* ownBranch(s, action, id, i.located) : yield* merging(s, action, branch)
    const { text, item } = yield* copyAt(s, action, on, i)
    if (fields.mission !== undefined && (fields.mission ?? null) !== item.mission) {
      for (const m of [item.mission, fields.mission ?? null]) {
        const mm = m ? s.work.mission(m) : undefined
        if (!m || !mm || !unagreed(mm)) continue
        const plan = recordBranch(s.view.config, m)
        if (on.branch !== plan) return yield* refuse(action, refusal("proposed", "planner", `mission ${m} is proposed, so moving ${id} into or out of it is its plan's change: set it on ${plan}`))
      }
    }
    const front: Record<string, unknown> = {}
    if (fields.title !== undefined) front.title = fields.title.trim()
    if (fields.priority !== undefined) front.priority = fields.priority
    if (fields.labels !== undefined) front.labels = fields.labels.map((l) => l.trim())
    if (fields.mission !== undefined) front.mission = fields.mission || null
    if (fields.blockedBy !== undefined) front.blocked_by = [...fields.blockedBy]
    if (fields.causedBy !== undefined) front.caused_by = fields.causedBy?.trim() || null
    const written = yield* write(s, on, [{ path: itemPath(id), text: edit.setFront(text, front) }], `Set fields of ${id}`)
    const base = on.branch !== own && STARTED.includes(status)
      ? ` ${id} is ${status.replace("_", " ")} on ${own}: this changes its base copy, which reaches the base with ${on.branch} and that branch when it merges the base.`
      : ""
    const asks = (front.labels as string[] | undefined)?.includes(NEEDS_HUMAN) && !item.labels.includes(NEEDS_HUMAN) ? ` ${NEEDS_HUMAN_IS_FOR}` : ""
    return { action, id, written, said: `Set ${given.join(", ")} of ${id} on ${on.branch}.${base}${asks}` }
  })
}

/** Said when a thread labels an item needs-human, so work does not wait on a person by habit. */
const NEEDS_HUMAN_IS_FOR = `${NEEDS_HUMAN} is for a step a revert cannot undo (lost data, money, credentials, anything sent outside), one only a person can do, or work the human set aside: say which in its Goal. Otherwise decide it, take the label off, and tell them what you did.`

function setMission(s: Session, id: string, fields: Fields, given: string[], onto?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "set"
    const m = s.work.mission(id)!
    const itemOnly = given.filter((k): k is keyof typeof ITEM_ONLY => k in ITEM_ONLY).map((k) => ITEM_ONLY[k])
    if (itemOnly.length) return yield* refuse(action, refusal("invalid input", "planner", `a mission takes only --title and --labels, not ${itemOnly.join(", ")}`))
    const status = m.dir.mission.status
    if (status !== "open" && status !== "draft") return yield* refuse(action, refusal("wrong status", "planner", `mission ${id} is ${status}`))
    const actor = missionActor(s, action, m)
    if (actor) return yield* refuse(action, actor)
    const on = yield* missionBranch(s, action, m, "set", onto)
    const text = yield* s.git.show(on.tip, missionPath(id))
    if (text === undefined) return yield* refuse(action, refusal("not found", "planner", `mission ${id} is not on ${on.branch}`))
    const there = parseMission(missionPath(id), text).status
    if (there !== "open" && there !== "draft") return yield* refuse(action, refusal("wrong status", "planner", `mission ${id} is already ${there} on ${on.branch}`))
    const front: Record<string, unknown> = {}
    if (fields.title !== undefined) front.title = fields.title.trim()
    if (fields.labels !== undefined) front.labels = fields.labels.map((l) => l.trim())
    const written = yield* write(s, on, [{ path: missionPath(id), text: edit.setFront(text, front) }], `Set fields of ${id}`)
    return { action, id, written, said: `Set ${given.join(", ")} of mission ${id} on ${on.branch}.` }
  })
}

/** A mission's change is written on its own branch while proposed, and on a backlog branch once agreed. */
function missionBranch(s: Session, action: string, m: MissionEntry, verb: string, onto?: string) {
  return Effect.gen(function* () {
    const id = m.dir.mission.id
    const own = recordBranch(s.view.config, id)
    if (unagreed(m)) {
      if (onto !== undefined && onto !== own) return yield* refuse(action, refusal("branch", "planner", `mission ${id} is proposed: its plan changes on its own branch, ${own}`))
      return yield* ownBranch(s, action, id, m.located)
    }
    const branch = onto ?? defaultBranch(s, verb, id, true)
    if (named(s.view.config, branch)?.kind !== "backlog")
      return yield* refuse(action, refusal("branch", "planner", `mission ${id} is agreed: a change to it goes on a backlog branch, ${s.view.config.branchPrefix}backlog/<slug>`))
    return yield* merging(s, action, branch)
  })
}

// -------------------------------------------------------------------- drop

/**
 * `drop`: ends an item or mission that will not be done, writing
 * `Dropped: <reason>` first in its Report or Result.
 *
 * An open item is dropped on any branch that will merge. A started item is
 * dropped on its own branch, which stops it once pushed, or carried on
 * another branch that will merge, where its base copy is dropped and wins
 * over its branch once that lands. One already dropped on its branch is
 * carried the same way, with the reason written there. An item already
 * merged is refused. An agreed mission is dropped on a backlog branch, a
 * proposed plan on its own branch. A dropped item's or plan's branch never
 * merges, so the drop names each other item it adds or changes.
 */
export function drop(s: Session, id: string, reason: string, onto?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "drop"
    if (!oneLine(reason)) return yield* refuse(action, refusal("invalid input", "planner", "a drop gives its reason, on one line"))
    if (id.includes("/")) return yield* dropFinding(s, id, reason, onto ?? defaultBranch(s, "drop", id.slice(0, id.indexOf("/"))))
    const why = reason.trim()
    if (s.work.mission(id) && !s.work.item(id)) return yield* dropMission(s, id, why, onto)
    const i = s.work.item(id)
    if (!i) return yield* refuse(action, refusal("not found", "planner", `no item or mission ${id} on the base or any branch this clone has`))
    const status = i.dir.item.status
    const own = recordBranch(s.view.config, id)
    const branchCopy = i.located.branch && !i.located.branch.merged ? i.located.branch : undefined
    if (status === "done") return yield* refuse(action, refusal("wrong status", "planner", `${id} is done${i.located.branch?.merged ? `: its branch ${i.located.branch.name} has merged` : ""}, and a finished item is not dropped`))
    if (status === "dropped" && i.source === "base") return yield* refuse(action, refusal("wrong status", "planner", `${id} is already dropped on the base`))
    const branch = onto ?? defaultBranch(s, "drop", id)
    if (status === "dropped") {
      // Dropped on its own branch: what is left is to carry the base's copy.
      if (branch === own) return yield* refuse(action, refusal("wrong status", "planner", `${id} is already dropped on ${own}; carry the drop to the base on another branch that will merge (--branch ${s.view.config.branchPrefix}backlog/<slug>)`))
      const on = yield* merging(s, action, branch)
      const there = md.dropped(i.dir.item.body, "Report") ?? why
      return yield* dropCarried(s, i, on, there, `Carried ${id}'s drop from ${own} onto ${on.branch}: it is dropped on the base once that lands.`)
    }
    const actor = itemActor(s, action, i)
    if (actor) return yield* refuse(action, actor)
    if (!STARTED.includes(status)) {
      const on = yield* merging(s, action, branch)
      const { text } = yield* copyAt(s, action, on, i)
      const updated = edit.editBody(edit.setFront(text, { status: "dropped" }), (b) => edit.putFirst(b, "Report", `Dropped: ${why}`))
      const written = yield* write(s, on, [{ path: itemPath(id), text: updated }], `Drop ${id}`)
      return { action, id, written, said: `Dropped ${id} on ${on.branch}: ${why}. It counts once that branch lands.` }
    }
    if (branch === own) {
      const on = yield* ownBranch(s, action, id, i.located)
      const text = yield* s.git.show(on.tip, itemPath(id))
      if (text === undefined) return yield* refuse(action, refusal("not found", "planner", `${id} is not on ${own}`))
      const updated = edit.editBody(edit.setFront(text, { status: "dropped" }), (b) => edit.putFirst(b, "Report", `Dropped: ${why}`))
      const left = yield* leftBehind(s, own, (other) => other === id)
      const written = yield* write(s, on, [{ path: itemPath(id), text: updated }], `Drop ${id}`)
      const carry = i.located.base
        ? ` Its base copy still reads ${statusWord(i.located.base.item.status)}: carry the drop to the base with atelier drop ${id} --reason '<why>' on another branch that will merge.`
        : ""
      return { action, id, written, leftBehind: left, said: `Dropped ${id} on its branch ${own}: ${why}. Push it to stop the item in every clone.${carry}${leftWords(left)}` }
    }
    if (!branchCopy) return yield* refuse(action, refusal("branch", "planner", `no unmerged branch ${own} holds ${id}`))
    const on = yield* merging(s, action, branch)
    return yield* dropCarried(s, i, on, why, `Dropped ${id} on ${on.branch}: ${why}. Once that lands, the base's dropped copy wins over ${own}, which is left as it is and never merges.`)
  })
}

const statusWord = (s: string) => s.replace("_", " ")

/**
 * The base's copy of a started item, dropped on branch `on` for `why`. An
 * item only on its branch, as after `start --new`, gets its branch's front
 * matter and its Goal, checklist and Scope; its Report, reviews and the
 * rest stay on its branch, so nothing on the base names a review it lacks.
 */
function dropCarried(s: Session, i: ItemEntry, on: OnBranch, why: string, said: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "drop"
    const id = i.dir.item.id
    const own = recordBranch(s.view.config, id)
    const there = yield* s.git.show(on.tip, itemPath(id))
    let text: string
    if (there !== undefined) {
      const item = yield* Effect.try({ try: () => parseItem(itemPath(id), there), catch: (e) => new Refused(action, [refusal("invalid input", "planner", (e as Error).message)]) })
      if (item.status === "dropped" || item.status === "done") return yield* refuse(action, refusal("wrong status", "planner", `${id} is already ${item.status} on ${on.branch}`))
      text = there
    } else if (!i.located.base && i.located.branch?.record) {
      const full = yield* s.git.show(i.located.branch.tip, itemPath(id))
      if (full === undefined) return yield* refuse(action, refusal("not found", "planner", `${id} is not on ${i.located.branch.name}`))
      text = onlyRequirements(full)
    } else return yield* refuse(action, refusal("not found", "planner", `${id} is not on ${on.branch}`))
    const updated = edit.editBody(edit.setFront(text, { status: "dropped" }), (b) => edit.putFirst(b, "Report", `Dropped: ${why}`))
    const left = yield* leftBehind(s, own, (other) => other === id)
    const written = yield* write(s, on, [{ path: itemPath(id), text: updated }], `Drop ${id}`)
    return { action, id, written, leftBehind: left, said: said + leftWords(left) }
  })
}

/** An item's record as its branch holds it, with only its Goal, checklist and Scope in the body. */
function onlyRequirements(text: string): string {
  const body = edit.bodyOf(text)
  const checklist = md.checklistSection(body)
  const parts = [
    ["Goal", md.section(body, 2, "Goal")],
    [checklist?.heading ?? md.CHECKLIST_HEADING, checklist?.content],
    ["Scope", md.section(body, 2, "Scope")],
  ] as const
  const kept = parts
    .filter(([, c]) => c !== undefined)
    .map(([h, c]) => (c!.trim() ? `\n## ${h}\n\n${c!.trim()}\n` : `\n## ${h}\n`))
    .join("")
  return edit.editBody(text, () => kept)
}

function dropMission(s: Session, id: string, why: string, onto?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "drop"
    const m = s.work.mission(id)!
    const status = m.dir.mission.status
    if (status !== "open" && status !== "draft") return yield* refuse(action, refusal("wrong status", "planner", `mission ${id} is ${status}`))
    const actor = missionActor(s, action, m)
    if (actor) return yield* refuse(action, actor)
    const on = yield* missionBranch(s, action, m, "drop", onto)
    const text = yield* s.git.show(on.tip, missionPath(id))
    if (text === undefined) return yield* refuse(action, refusal("not found", "planner", `mission ${id} is not on ${on.branch}`))
    const there = parseMission(missionPath(id), text).status
    if (there !== "open" && there !== "draft") return yield* refuse(action, refusal("wrong status", "planner", `mission ${id} is already ${there} on ${on.branch}`))
    const updated = edit.editBody(edit.setFront(text, { status: "dropped" }), (b) => edit.putFirst(b, "Result", `Dropped: ${why}`))
    const own = recordBranch(s.view.config, id)
    // A proposed plan's branch never merges once dropped: what it holds that
    // is not the plan's own is named.
    const left = unagreed(m) ? yield* leftBehind(s, own, (_, item) => item?.mission === id) : []
    const written = yield* write(s, on, [{ path: missionPath(id), text: updated }], `Drop ${id}`)
    const said = unagreed(m)
      ? `Dropped the plan of ${id} on its branch ${own}: ${why}. Push it and close its pull request; that branch never merges.`
      : `Dropped mission ${id} on ${on.branch}: ${why}. It counts once that lands; its items are left as they are, and none of them can start or merge once it does.`
    return { action, id, written, leftBehind: left, said: said + leftWords(left) }
  })
}

// ------------------------------------------------------------- left behind

/**
 * Each other item that `branch`, local or the forge's copy, adds or changes
 * since it forked from the base, which a drop leaves off the base since
 * that branch will not merge. `owns` says which items the drop itself
 * ends. Committed changes only: a checkout of the branch may hold more.
 */
function leftBehind(s: Session, branch: string, owns: (id: string, item: { mission: string | null } | undefined) => boolean) {
  return Effect.gen(function* () {
    const config = s.view.config
    const tips: { name: string; tip: string }[] = []
    const local = yield* s.git.commit(`refs/heads/${branch}`)
    if (local) tips.push({ name: branch, tip: local })
    const forge = config.forgeRemote ? yield* s.git.commit(`refs/remotes/${config.forgeRemote}/${branch}`) : undefined
    if (forge && forge !== local) {
      // The forge's copy is read first where it is strictly ahead, so a
      // record on both is carried from the newer one; otherwise the local.
      const ahead = local !== undefined && (yield* s.git.isAncestor(local, forge))
      const at = ahead || !local ? 0 : tips.length
      tips.splice(at, 0, { name: `${config.forgeRemote}/${branch}`, tip: forge })
    }
    const found = new Map<string, LeftBehind>()
    for (const { name, tip } of tips) {
      const fork = (yield* s.git.text(["merge-base", s.view.baseTip, tip])).trim()
      const changed = (yield* s.git.text(["diff", "--name-only", "-z", "--no-renames", fork, tip, "--", ".atelier/items/"])).split("\0").filter(Boolean)
      const byItem = new Map<string, string[]>()
      for (const p of changed) {
        const other = /^\.atelier\/items\/([^/]+)\//.exec(p)?.[1]
        if (other) byItem.set(other, [...(byItem.get(other) ?? []), p])
      }
      for (const [other, paths] of byItem) {
        if (found.has(other)) continue
        const text = yield* s.git.show(tip, itemPath(other))
        if (text === undefined) continue
        let item: { title: string; mission: string | null } | undefined
        try {
          item = parseItem(itemPath(other), text)
        } catch {
          item = undefined
        }
        if (owns(other, item)) continue
        const added = (yield* s.git.show(s.view.baseTip, itemPath(other))) === undefined
        found.set(other, { id: other, title: item?.title ?? "its record does not read", on: name, added, fork, paths: paths.sort() })
      }
    }
    return [...found.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  })
}

function leftWords(left: readonly LeftBehind[]): string {
  if (!left.length) return ""
  const lines = left.map((l) =>
    l.added
      ? `- ${l.id} (${l.title}) is filed only on ${l.on}: to keep it, run git checkout ${l.on} -- .atelier/items/${l.id}/ on a branch that will merge, and commit it.`
      : `- ${l.id} (${l.title}): ${l.on} changes ${l.paths.join(", ")}; to keep that, run git diff ${l.fork.slice(0, 12)} ${l.on} -- ${l.paths.join(" ")} | git apply on a branch that will merge, and commit it.`,
  )
  return `\nThat branch will not merge, and it also holds these, which do not reach the base unless carried over:\n${lines.join("\n")}`
}

// ------------------------------------------------------------------ answer

/** Who answers a needs-human question, and where. */
export interface AnswerInput {
  /** Whose answer it records; the caller where nobody is named. */
  readonly from?: string
  /** The branch to write it on; by default the checkout's Atelier branch, else `backlog/answer-<id>`. */
  readonly onto?: string
}

/**
 * `answer` (`answerQuestion`, since `answer` names a finding's answer in findings.ts): records an answer to item `id`, which asks the human a question
 * (labelled `needs-human` and not finished), as a `## Decisions` entry,
 * `### <date>: <title>` with `Answer by <whom>: <words>`, the shape both the
 * TypeScript and the Rust readers read, and removes the label in the same
 * commit. A started item with an unmerged branch is answered on that
 * branch, whose copy is the one that lands and may be the only one that
 * asks; any other item where `set` writes, a branch that will merge.
 *
 * The entry says whose answer it is. The human's is under the name `from`
 * gives, and a thread that passes on their words names them with `from` and
 * itself on a `Relayed by` line. A thread that settles the question itself,
 * since the choice is easy to undo, answers under its own name. Refused,
 * writing nothing, for words or a name that are not one line, or an item
 * not found, finished or not labelled `needs-human` (on the branch it would
 * be written on, too).
 */
export function answerQuestion(s: Session, id: string, words: string, o: AnswerInput = {}): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "answer"
    const text = words.trim()
    if (!oneLine(words)) return yield* refuse(action, refusal("invalid input", "human", "an answer is given in words, on one line"))
    const human = s.caller === HUMAN
    const from = (o.from ?? s.caller).trim()
    const relayed = !human && from !== s.caller
    if (!oneLine(from) || from.includes(": "))
      return yield* refuse(action, refusal("invalid input", "human", "an answer names whose it is on one line with no `: ` (`--from`)"))
    const i = s.work.item(id)
    if (!i) return yield* refuse(action, refusal("not found", "planner", `no item ${id} on the base or any branch this clone has`))
    const status = i.dir.item.status
    if (status === "done" || status === "dropped") return yield* refuse(action, refusal("wrong status", "planner", `${id} is ${status}, and a finished item waits on nobody`))
    if (!i.dir.item.labels.includes(NEEDS_HUMAN)) return yield* refuse(action, refusal("wrong status", "planner", `${id} is not labelled ${NEEDS_HUMAN}, so no question of it waits on the human`))
    const own = recordBranch(s.view.config, id)
    // A started item's copy on its own branch is the one that lands when it
    // merges, and may be the only one that asks: the answer goes there.
    const onOwn = STARTED.includes(status) && i.located.branch !== undefined && !i.located.branch.merged
    const branch = o.onto ?? (onOwn ? own : defaultBranch(s, "answer", id))
    const on = branch === own ? yield* ownBranch(s, action, id, i.located) : yield* merging(s, action, branch)
    const { text: record, item } = yield* copyAt(s, action, on, i)
    if (!item.labels.includes(NEEDS_HUMAN))
      return yield* refuse(
        action,
        refusal(
          "wrong status",
          "planner",
          onOwn && on.branch !== own
            ? `${id} is not labelled ${NEEDS_HUMAN} on ${on.branch}: its question is on its own branch ${own}, so answer it there`
            : `${id} is not labelled ${NEEDS_HUMAN} on ${on.branch}: its question is answered there already`,
        ),
      )
    const entry = [`### ${s.now().slice(0, 10)}: ${item.title}`, "", `Answer by ${from}: ${text}`, ...(relayed ? [`Relayed by ${s.caller}`] : [])].join("\n")
    const updated = edit.editBody(edit.setFront(record, { labels: item.labels.filter((l) => l !== NEEDS_HUMAN) }), (b) => {
      const kept = md.section(b, 2, "Decisions")?.trim()
      return edit.setSection(b, "Decisions", kept ? `${kept}\n\n${entry}` : entry)
    })
    // Read back as every reader will: the last entry is this answer, whole.
    const last = parseDecisions(itemPath(id), edit.bodyOf(updated)).at(-1)
    if (last?.answer?.by !== from || last.answer.text !== text)
      return yield* refuse(action, refusal("invalid input", "planner", `written so, \`## Decisions\` in ${itemPath(id)} would not read back as this answer: look there for a code fence that is not closed`))
    const written = yield* write(s, on, [{ path: itemPath(id), text: updated }], `Answer ${id}'s question`)
    const started = on.branch !== own && STARTED.includes(status)
      ? ` ${id} is ${status.replace("_", " ")} on ${own}: this changes its base copy, which that branch picks up when it merges the base.`
      : ""
    return { action, id, written, said: `Recorded ${from}'s answer to ${id}${relayed ? `, relayed by ${s.caller}` : ""}, and removed its ${NEEDS_HUMAN} label, on ${on.branch}. It counts once that branch lands.${started}` }
  })
}
