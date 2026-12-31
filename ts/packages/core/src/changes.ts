// What a branch changes, as one typed value that every kind of delivery
// reads (atelier-2463): the paths, the code among them, each record with
// its status as the branch writes it, as the base would count it once the
// branch lands, and who owns it, and each plan it changes. The rules a merge
// applies to it are `changeConditions`, so an item's, a mission's and a
// backlog branch are judged by one description, and the merge asks again on
// fresh refs after its checks.
//
// The rule it protects: a started item's record reaches the base only in the
// merge of its own branch, since a started record on the base reads as done
// (architecture.md, "Choices, not laws"). So no branch may bring another
// item to the base started or done while that item is started elsewhere, or
// close one that a branch has claimed since it forked. It may still file,
// close or drop other records.
import { Effect } from "effect"
import { type Condition, STARTED, refusal } from "./actions.ts"
import * as edit from "./edit.ts"
import type { ItemDir, MissionDir } from "./findings.ts"
import { type ChangedPath, type Git, GitError } from "./git.ts"
import * as md from "./markdown.ts"
import type { ItemStatus, MissionStatus } from "./records.ts"
import { type Located, named, readAt, statusOnBase } from "./repository.ts"
import type { RepositoryView } from "./repository.ts"

/** What a branch's name says it is for. */
export type DeliveryKind = "item" | "mission" | "backlog"

/** Who owns a record a branch changes. */
export type Owner =
  /** The branch is named for it. */
  | { readonly kind: "this branch" }
  /** Another unmerged branch named for it holds it, with the status there and its holder. */
  | {
      readonly kind: "branch"
      readonly branch: string
      readonly status: string | null
      readonly started: boolean
      readonly holder: string | null
      /** A copy of the branch, either one where it diverged, whose record does not read: who holds it cannot be told. */
      readonly unread?: boolean
    }
  /** No branch is named for it: whoever changes it on the base. */
  | { readonly kind: "base" }

/** One record a branch adds, changes or removes. */
export interface RecordChange {
  readonly kind: "item" | "mission"
  readonly id: string
  readonly change: "added" | "changed" | "removed"
  /** The status the branch writes, at its head; null where it removes the record or it does not read. */
  readonly raw: string | null
  /** The status where the branch forked from the base. */
  readonly fork: string | null
  /** The status on the base now. */
  readonly base: string | null
  /**
   * The status the base counts once the branch lands: as Git merges, the
   * branch's value where it changed the field since it forked, else the
   * base's; a final base copy wins; a started item on the base reads as done.
   */
  readonly effective: string | null
  readonly owner: Owner
  /** The missions it belongs to: its own id for a mission's record, or those an item is in at the fork, the head or the base. */
  readonly missions: readonly string[]
  /** The changed paths of the record's directory. */
  readonly paths: readonly string[]
}

/** A mission whose plan the branch changes. */
export interface PlanChange {
  readonly mission: string
  /** Whether the mission was agreed where the branch forked: an amendment, else a proposal. */
  readonly agreed: boolean
  /** What of the plan changes, in words: sections, plan files, items of a proposed plan. */
  readonly what: readonly string[]
  /** Whether the branch removes `mission.md`. */
  readonly removed: boolean
}

/** Everything a branch changes against the base. */
export interface BranchChanges {
  readonly branch: string
  readonly kind: DeliveryKind
  /** The record the branch is named for; null for a backlog branch. */
  readonly id: string | null
  readonly head: string
  readonly baseTip: string
  readonly fork: string
  /** Every path that differs between the fork and the head: what the branch changed. */
  readonly paths: readonly ChangedPath[]
  /** The code among them: see `isCode`. */
  readonly code: readonly ChangedPath[]
  readonly records: readonly RecordChange[]
  readonly plans: readonly PlanChange[]
}

const RECORD_DIR = /^\.atelier\/(items|missions)\/([^/]+)\//

/** A path `atelier.ts` can import from under `.atelier/`, which `readModules` allows outside the records alone. */
const MODULE = /^\.atelier\/(?!(?:items|missions|work)\/).*\.(?:[cm]?[jt]sx?|json)$/

/** Whether `path` is code: outside `.atelier/`, or a module there, which may be part of the policy. */
export const isCode = (path: string) => !path.startsWith(".atelier/") || MODULE.test(path)

/** The plan documents beside `mission.md`: any but notes, architecture, decisions and reviews. */
function isPlanFile(id: string, path: string): boolean {
  const prefix = `.atelier/missions/${id}/`
  if (!path.startsWith(prefix)) return false
  const rest = path.slice(prefix.length)
  return !["mission.md", "notes.md", "architecture.md", "decisions.md"].includes(rest) && !rest.startsWith("reviews/")
}

const PLAN_SECTIONS = ["Why", "Outcome", "Success criteria", "Scope", "Authority"] as const
const sectionOf = (body: string, h: string) => md.normalizeMarkdown((md.section(body, 2, h) ?? "").trim())

/** What kind of branch `branch` is, from its name and the record it holds at `head`. */
export function deliveryKind(git: Git, view: RepositoryView, branch: string, head: string): Effect.Effect<{ kind: DeliveryKind; id: string | null } | undefined, GitError> {
  return Effect.gen(function* () {
    const n = named(view.config, branch)
    if (!n) return undefined
    if (n.kind === "backlog") return { kind: "backlog" as const, id: null }
    if ((yield* git.file(head, `.atelier/items/${n.id}/item.md`)) !== undefined) return { kind: "item" as const, id: n.id }
    if ((yield* git.file(head, `.atelier/missions/${n.id}/mission.md`)) !== undefined) return { kind: "mission" as const, id: n.id }
    return undefined
  })
}

type Status = ItemStatus | MissionStatus

/**
 * What the branch `branch` at `head` changes against the base the view read.
 * Every path is listed, whatever its bytes; records are read with the strict
 * reader at the fork, the head and the base tip.
 */
export function branchChanges(git: Git, view: RepositoryView, branch: string, head: string): Effect.Effect<BranchChanges, GitError> {
  return Effect.gen(function* () {
    const baseTip = view.baseTip
    const kind = yield* deliveryKind(git, view, branch, head)
    if (!kind) return yield* Effect.fail(new GitError({ args: ["branch", branch], message: `${branch} is not an Atelier branch holding its record` }))
    const fork = (yield* git.text(["merge-base", baseTip, head])).trim()
    const paths = yield* git.changedPaths(fork, head)
    const code = paths.filter((p) => isCode(p.path))
    const dirs = new Map<string, { kind: "items" | "missions"; id: string; paths: string[] }>()
    for (const p of paths) {
      const m = RECORD_DIR.exec(p.path)
      if (!m || !p.utf8) continue
      const key = `${m[1]}/${m[2]}`
      const d = dirs.get(key) ?? { kind: m[1] as "items" | "missions", id: m[2]!, paths: [] }
      d.paths.push(p.path)
      dirs.set(key, d)
    }
    const at = (commit: string, k: "items" | "missions", id: string) =>
      readAt(git, commit, { kind: k, id }).pipe(Effect.map((snap) => (k === "items" ? snap.items.get(id) : snap.missions.get(id)) as ItemDir | MissionDir | undefined))
    const statusOf = (d: ItemDir | MissionDir | undefined): Status | null => (d ? ("item" in d ? d.item.status : d.mission.status) : null)
    const records: RecordChange[] = []
    const plans: PlanChange[] = []
    const missionsTouched = new Set<string>()
    for (const d of [...dirs.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
      const [before, after, now] = [yield* at(fork, d.kind, d.id), yield* at(head, d.kind, d.id), yield* at(baseTip, d.kind, d.id)]
      const own = kind.id === d.id
      if (d.kind === "missions") missionsTouched.add(d.id)
      else for (const x of [before, after]) if (x && "item" in x && x.item.mission) missionsTouched.add(x.item.mission)
      const raw = statusOf(after)
      const was = statusOf(before)
      const base = statusOf(now)
      // As Git merges a field: the branch's value where it changed it, else the base's.
      const picked = now && before && raw === was ? base : raw
      const effective =
        d.kind === "items"
          ? base === "done" || base === "dropped"
            ? base
            : picked === null
              ? null
              : statusOnBase(picked as ItemStatus)
          : base === "done" || base === "dropped"
            ? base
            : picked
      let owner: Owner = { kind: "base" }
      if (own) owner = { kind: "this branch" }
      else {
        const located: Located<ItemDir | MissionDir> | undefined = (d.kind === "items" ? view.items : view.missions).find((l) => l.id === d.id)
        const b = located?.branch
        // Each unmerged copy of the owner branch owns the record, whichever copy the view chose: a merged copy holds nothing, and hides nothing.
        const copies: (ItemDir | MissionDir | undefined)[] = []
        if (b && !b.merged) copies.push(b.record)
        if (b?.diverged && b.other && !(yield* git.isAncestor(b.other, baseTip))) copies.push(yield* at(b.other, d.kind, d.id))
        if (b && copies.length) {
          // A started copy is not hidden by an open one.
          const started = (c: ItemDir | MissionDir | undefined) => d.kind === "items" && c !== undefined && STARTED.includes(statusOf(c) as ItemStatus)
          const chosen = copies.find(started) ?? copies[0]
          const s = statusOf(chosen)
          owner = {
            kind: "branch",
            branch: b.name,
            status: s,
            started: started(chosen),
            holder: chosen && "item" in chosen ? (chosen.item.implementers.at(-1) ?? null) : null,
            ...(copies.some((c) => c === undefined) ? { unread: true } : {}),
          }
        }
      }
      records.push({
        kind: d.kind === "items" ? "item" : "mission",
        id: d.id,
        change: !before && after ? "added" : before && !after && !(yield* git.file(head, `.atelier/${d.kind}/${d.id}/${d.kind === "items" ? "item" : "mission"}.md`)) ? "removed" : "changed",
        raw,
        fork: was,
        base,
        effective,
        owner,
        missions: d.kind === "missions" ? [d.id] : [...new Set([before, after, now].flatMap((x) => (x && "item" in x && x.item.mission ? [x.item.mission] : [])))],
        paths: d.paths,
      })
    }
    // A plan, compared section by section of `mission.md`, by file for its
    // other plan documents, and, while the plan is proposed, by its items.
    for (const id of [...missionsTouched].sort()) {
      const before = (yield* at(fork, "missions", id)) as MissionDir | undefined
      const after = (yield* at(head, "missions", id)) as MissionDir | undefined
      const agreed = before !== undefined && before.mission.status !== "draft"
      const what: string[] = []
      const removed = before !== undefined && after === undefined && (yield* git.file(head, `.atelier/missions/${id}/mission.md`)) === undefined
      if (!before && after) what.push(`adds mission ${id}`)
      else if (removed) what.push(`removes .atelier/missions/${id}/mission.md`)
      else if (before && after) {
        const was = edit.bodyOf(yield* git.text(["show", `${fork}:${before.path}`]))
        const now = edit.bodyOf(yield* git.text(["show", `${head}:${after.path}`]))
        for (const h of PLAN_SECTIONS) if (sectionOf(was, h) !== sectionOf(now, h)) what.push(`its ${h}`)
        if (!agreed && after.mission.status !== "draft" && before.mission.status === "draft") what.push("agrees the old draft")
      }
      for (const p of paths) if (p.utf8 && isPlanFile(id, p.path)) what.push(p.path)
      if (!agreed)
        for (const r of records)
          if (r.kind === "item") {
            const b = (yield* at(fork, "items", r.id)) as ItemDir | undefined
            const a = (yield* at(head, "items", r.id)) as ItemDir | undefined
            if (b?.item.mission === id || a?.item.mission === id) what.push(`item ${r.id}`)
          }
      if (what.length) plans.push({ mission: id, agreed, what, removed })
    }
    return { branch, kind: kind.kind, id: kind.id, head, baseTip, fork, paths, code, records, plans }
  })
}

/**
 * The rules a merge applies to what a branch changes, whatever its kind:
 *
 * - Code merges only from an item's branch (no rule: an override cannot pass it).
 * - An item's branch changes no proposed plan, a proposed plan merges only
 *   from its own mission's branch, and `mission.md` is never removed. An
 *   agreed plan's changes are `planGate`'s (atelier-xzg8).
 * - No branch brings another item to the base in a started status, which reads as done there.
 * - No branch closes an item a branch has claimed since, or edits the open copy of one the base has finished.
 *
 * Filing, closing an open item nobody claimed, dropping, and editing other
 * records stay allowed. A mission branch's own plan standing
 * (`proposalGate`), an amendment's (`planGate`) and an item's approval
 * (`mergeGate`) are the caller's.
 */
export function changeConditions(c: BranchChanges, baseBranch: string): Condition[] {
  const out: Condition[] = []
  if (c.kind !== "item" && c.code.length)
    out.push(
      refusal(
        "code",
        "implementer",
        `${c.branch} changes code (${c.code.map((p) => p.path).join(", ")}), and only an item's branch, reviewed, brings code to ${baseBranch}: start an item for it`,
      ),
    )
  for (const p of c.plans) {
    if (p.removed) {
      out.push(refusal("branch", "planner", `${c.branch} removes .atelier/missions/${p.mission}/mission.md, and a mission is ended by close or drop, never deleted`))
      continue
    }
    // An agreed plan's changes are `planGate`'s: an amendment on a backlog branch, with its own review.
    if (p.agreed) continue
    if (c.kind === "item") {
      out.push(refusal("plan change", "planner", `${c.branch} changes the proposed plan of ${p.mission} (${p.what.join(", ")}), and an item's branch changes no plan: a plan goes through its own plan review`))
      continue
    }
    if (!(c.kind === "mission" && c.id === p.mission))
      out.push(refusal("branch", "planner", `${c.branch} changes the proposed plan of ${p.mission} (${p.what.join(", ")}), which merges only from its own branch, ${p.mission}`))
  }
  for (const r of c.records) {
    if (r.kind !== "item" || r.owner.kind === "this branch") continue
    const changed = r.change === "added" || r.raw !== r.fork
    if (r.raw !== null && STARTED.includes(r.raw as ItemStatus) && changed) {
      out.push(refusal("started elsewhere", "implementer", `${c.branch} brings ${r.id} to ${baseBranch} ${r.raw.replace("_", " ")}, where a started record reads as done: only ${r.id}'s own merge brings it there started`))
      continue
    }
    const closes = r.fork === "open" && r.raw === "done"
    if (r.raw !== "open" && !closes) continue
    if (r.base === "done" || r.base === "dropped") {
      out.push(
        refusal(
          "finished on base",
          "implementer",
          `${c.branch} ${closes ? "closes" : "edits the open copy of"} ${r.id}, which is already ${r.base} on ${baseBranch}: bring the branch up to date and remove the stale edit`,
        ),
      )
      continue
    }
    if (closes && r.owner.kind === "branch" && r.owner.unread && !r.owner.started)
      out.push(
        refusal(
          "invalid records",
          "implementer",
          `${c.branch} closes ${r.id}, whose branch ${r.owner.branch} holds a copy of its record that does not read, so whether it has started cannot be told: fix that record, or drop the item instead`,
        ),
      )
    if (closes && r.owner.kind === "branch" && r.owner.started)
      out.push(
        refusal(
          "started elsewhere",
          "implementer",
          `${c.branch} closes ${r.id}, which has started since on ${r.owner.branch}${r.owner.holder ? `, held by ${r.owner.holder}` : ""}: remove the close, or drop the item instead`,
        ),
      )
  }
  return out
}
