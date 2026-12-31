// One repository's state as a small document for a reader on another machine
// (atelier-vkxn): what is going on, what waits on a person and what is next.
// ts/README.md, "The snapshot", gives the schema.
//
// `project` copies only the fields named here, so no body, thread or checkout
// path is in it, and a new field of a record never reaches it by itself. Every
// string of the result, whichever field it is in, then passes `outward`, whose
// scrub removes the forms it names and promises no more: a title is free text.
// The lists and the strings have caps, so the size has a bound that does not
// grow with the repository.
import { Effect } from "effect"
import { blockerSatisfied } from "./actions.ts"
import { ConfigError, forgeRemote } from "./base.ts"
import { storedStatus } from "./endings.ts"
import { githubRepository } from "./forge.ts"
import { Git, GitError, OFFLINE } from "./git.ts"
import { type Entry, type MissionSummary, Work } from "./orientation.ts"
import { type ItemStatus, type Priority, PRIORITY_ORDER } from "./records.ts"
import { type RepositoryView, countedMission, openRepository } from "./repository.ts"
import { scrub } from "./scrub.ts"
import type { Env } from "./trust.ts"

/** Bumped on any change a reader could notice, except a field added. */
export const SNAPSHOT_VERSION = 1

/** The most each list holds. `total` beside it counts them all. */
export const SNAPSHOT_CAPS = { waiting_on_human: 10, missions: 15, finished_missions: 3, in_review: 10, startable: 5 } as const
/** The most characters one string holds, the ellipsis that marks a cut apart. */
export const SNAPSHOT_TEXT = 160

/** The first of a list, and how many there are. */
export interface Capped<A> {
  readonly total: number
  readonly first: readonly A[]
}

export interface SnapshotItem {
  readonly id: string
  readonly title: string
  readonly priority: Priority
  readonly mission: string | null
}

export interface SnapshotMission {
  readonly id: string
  readonly title: string
  /** `proposed` on an unmerged branch, `open` on the base, `in_progress` with a started item. */
  readonly state: "proposed" | "open" | "in_progress"
  readonly has_lead: boolean
  /** Its items by status, those a branch proposes included. */
  readonly items: Readonly<Record<ItemStatus, number>>
  /** The newest commit to its records or its items', or on their own branches; null where this clone's history does not say. */
  readonly last_activity_at: string | null
}

export interface RepositorySnapshot {
  readonly schema_version: typeof SNAPSHOT_VERSION
  readonly slug: string
  readonly base_branch: string
  /** The commit the base was read at. */
  readonly revision: string
  /** `branches`: the base and the unmerged branches, as `status` reads. `base`: `revision` alone (`--at`), which shows nothing in review or proposed. */
  readonly view: "branches" | "base"
  readonly generated_at: string
  /** The newest commit on the base or on an unmerged branch that was read. */
  readonly last_commit_at: string | null
  /** The repository's page on GitHub, where its remote names one. */
  readonly forge_url?: string
  /** Whether a record did not read, on the base or on a branch, and so is missing here. */
  readonly incomplete: boolean
  /** Open items labelled `needs-human`, most urgent first. */
  readonly waiting_on_human: Capped<SnapshotItem>
  /** Unfinished missions, the last active first. */
  readonly missions: Capped<SnapshotMission>
  readonly finished_missions: Capped<{ readonly id: string; readonly title: string; readonly state: "done" | "dropped"; readonly finished_at: string | null }>
  readonly in_review: Capped<SnapshotItem & { readonly round: number }>
  /** What a thread could start now, most urgent first. */
  readonly startable: Capped<SnapshotItem>
  readonly counts: {
    readonly open_in_no_mission: number
    readonly blocked: number
    readonly unsettled_deferred_findings: number
  }
}

export interface SnapshotOptions {
  /** Read only this revision, as the base, with no branches. */
  readonly at?: string
  readonly env?: Env
  readonly now?: () => Date
}

/** The state of the repository at `dir`. It writes nothing and reaches no network. */
export function snapshot(dir: string, options: SnapshotOptions = {}): Effect.Effect<RepositorySnapshot, GitError | ConfigError> {
  return Effect.gen(function* () {
    const view = yield* openRepository(dir, { offline: true, env: options.env, ...(options.at !== undefined ? { at: options.at } : {}) })
    const git = new Git(view.root, OFFLINE)
    const times = yield* readTimes(git, view)
    const forge = yield* forgeUrl(git, view)
    return outward(project(new Work(view), times, forge, options.now?.() ?? new Date()))
  })
}

// ------------------------------------------------------------- strings

/** `text` as it may leave the host: on one line, scrubbed, and at most `SNAPSHOT_TEXT` characters and an ellipsis. */
export function outwardText(text: string): string {
  const whole = scrub(text.toWellFormed().replace(/[\s\p{Cc}]+/gu, " ").trim())
  const characters = [...whole]
  // Scrubbed again, since a cut can make a match of what was part of something longer.
  return characters.length > SNAPSHOT_TEXT ? scrub(characters.slice(0, SNAPSHOT_TEXT).join("").trimEnd() + "…") : whole
}

/** `value` with every string in it passed through `outwardText`. */
function outward<A>(value: A): A {
  const walk = (v: unknown): unknown =>
    typeof v === "string" ? outwardText(v) : Array.isArray(v) ? v.map(walk) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v
  return walk(value) as A
}

/**
 * The page of the repository that the forge remote names, or undefined. Only
 * github.com is known to serve one: another host may be an SSH alias, a
 * mirror or a machine on a private network. The page is built from the owner
 * and the name alone, so nothing else in the URL, such as a token, is kept.
 */
export function githubPage(url: string): string | undefined {
  // Without a colon it is a path, `github.com/owner/name` too.
  const named = url.includes(":") ? githubRepository(url) : null
  if (!named || !/^(?:(?:www|ssh)\.)?github\.com$/i.test(named.host) || !/^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/.test(named.slug)) return undefined
  const page = `https://github.com/${named.slug}`
  // A page the scrub or the cap would change is no longer its address.
  return outwardText(page) === page ? page : undefined
}

function forgeUrl(git: Git, view: RepositoryView): Effect.Effect<string | undefined, GitError> {
  return Effect.gen(function* () {
    const remote = view.config.forgeRemote ?? view.base?.remote ?? (yield* forgeRemote(git))
    const r = yield* git.exec(["config", "--get", `remote.${remote}.url`])
    return r.code === 0 ? githubPage(new TextDecoder().decode(r.stdout).trim()) : undefined
  })
}

// --------------------------------------------------------------- times

interface Times {
  /** The newest commit on the base or an unmerged branch, in seconds. */
  readonly newest: number | null
  /** The newest commit that changed a record's directory, by `items/<id>` or `missions/<id>`, or that is on its own unmerged branch. */
  readonly active: ReadonlyMap<string, number>
  /** When each finished mission came to be finished. */
  readonly finished: ReadonlyMap<string, number>
}

interface Change {
  readonly at: number
  /** `items/<id>` or `missions/<id>`. */
  readonly record: string
  readonly file: string
  /** The blob it left, or undefined where it removed the file. */
  readonly oid: string | undefined
}

const RECORD_FILE = /^\.atelier\/((?:items|missions)\/[^/]+)\/(.+)$/

/** The record changes `git log` lists for `revisions`, newest first. */
function changes(git: Git, revisions: readonly string[], shallow: boolean, input?: string): Effect.Effect<Change[], GitError> {
  return git.text(["log", "--no-renames", "--no-abbrev", "--raw", "-z", "--format=%x01%ct%x02%P", ...revisions, "--", ".atelier/items", ".atelier/missions"], input).pipe(
    Effect.map((log) =>
      log.split("\x01").flatMap((chunk) => {
        const [head = "", ...fields] = chunk.split("\0")
        const [at, parents] = head.split("\x02")
        // Where a shallow clone's history is cut, a commit seems to add every file it holds.
        if (!at || (shallow && !parents?.trim())) return []
        const out: Change[] = []
        for (let k = 0; k + 1 < fields.length; k += 2) {
          const m = RECORD_FILE.exec(fields[k + 1]!)
          const oid = fields[k]!.trim().split(" ")[3]
          if (m) out.push({ at: Number(at), record: m[1]!, file: m[2]!, oid: oid && !/^0+$/.test(oid) ? oid : undefined })
        }
        return out
      }),
    ),
  )
}

function readTimes(git: Git, view: RepositoryView): Effect.Effect<Times, GitError> {
  return Effect.gen(function* () {
    // The unmerged branches the view read, and the record each is named for.
    const tips = new Set<string>()
    const own: { record: string; tip: string }[] = []
    for (const [kind, located] of [["items", view.items], ["missions", view.missions]] as const)
      for (const l of located) {
        for (const copy of [l.branch, ...l.elsewhere]) if (copy && !copy.merged) for (const tip of [copy.tip, copy.other]) if (tip) tips.add(tip)
        // A mission's branch is also looked up as an item's: only the record it holds counts.
        if (l.branch?.record && !l.branch.merged) own.push({ record: `${kind}/${l.id}`, tip: l.branch.tip })
      }
    const at = new Map<string, number>()
    for (const line of (yield* git.text(["log", "--no-walk=unsorted", "--format=%x01%H %ct", "--stdin"], [view.baseTip, ...tips].join("\n") + "\n")).split("\x01")) {
      const [commit, time] = line.trim().split(" ")
      if (commit && time) at.set(commit, Number(time))
    }

    const shallow = (yield* git.text(["rev-parse", "--is-shallow-repository"])).trim() === "true"
    // On the base, a change is dated by the merge that brought it.
    const landed = yield* changes(git, ["--first-parent", "--diff-merges=first-parent", view.baseTip], shallow)
    // On a branch, a merge of the base is not work on what it brings.
    const pending = tips.size ? yield* changes(git, ["--no-merges", "--stdin"], shallow, [...tips, `^${view.baseTip}`].join("\n") + "\n") : []

    const active = new Map<string, number>()
    const seen = (record: string, time: number | undefined) => {
      if (time !== undefined && time > (active.get(record) ?? -Infinity)) active.set(record, time)
    }
    for (const c of [...landed, ...pending]) seen(c.record, c.at)
    for (const o of own) seen(o.record, at.get(o.tip))
    return { newest: at.size ? Math.max(...at.values()) : null, active, finished: yield* finishes(git, view, landed, pending) }
  })
}

/**
 * When each finished mission came to be so: the oldest of its record's newest
 * changes that all left it finished. A later edit of a closed mission does not
 * finish it again. Where this clone lacks an older text of a finished mission,
 * as a partial one can, it is the newest change.
 */
function finishes(git: Git, view: RepositoryView, landed: readonly Change[], pending: readonly Change[]): Effect.Effect<Map<string, number>, GitError> {
  return Effect.gen(function* () {
    const over = view.missions.filter((l) => ["done", "dropped"].includes(countedMission(l)?.record.mission.status ?? ""))
    const runs = over.map((l) => ({ id: l.id, changes: (l.base ? landed : pending).filter((c) => c.record === `missions/${l.id}` && c.file === "mission.md") }))
    const oids = [...new Set(runs.flatMap((r) => r.changes.flatMap((c) => (c.oid ? [c.oid] : []))))]
    const texts = new Map((yield* git.readBlobs(oids.map((oid) => ({ oid, path: oid }))).pipe(Effect.orElseSucceed(() => []))).map((b) => [b.path, b.text]))
    const out = new Map<string, number>()
    for (const r of runs)
      for (const [n, c] of r.changes.entries()) {
        const status = c.oid && storedStatus(texts.get(c.oid) ?? "")
        // The newest is the record as it stands, which is finished.
        if (n > 0 && status !== "done" && status !== "dropped") break
        out.set(r.id, c.at)
      }
    return out
  })
}

// ---------------------------------------------------------- projection

const time = (seconds: number | null | undefined) => (seconds === null || seconds === undefined ? null : new Date(seconds * 1000).toISOString())

/** Every field that leaves the host is named here, and nothing is copied whole. */
function project(work: Work, times: Times, forge: string | undefined, now: Date): RepositorySnapshot {
  const { view } = work
  // No caller: nothing below depends on who asks.
  const entries = work.items.map((i) => work.entry(i.dir.item.id, "")!).sort((a, b) => PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority) || (a.id < b.id ? -1 : 1))
  const agreed = entries.filter((e) => !e.proposed)
  const open = agreed.filter((e) => e.status === "open")
  const missions = work.missions.map((m) => work.summary(m.dir.mission.id)!)

  const capped = <A, B>(name: keyof typeof SNAPSHOT_CAPS, all: readonly A[], show: (a: A) => B): Capped<B> => ({ total: all.length, first: all.slice(0, SNAPSHOT_CAPS[name]).map(show) })
  const item = (e: Entry): SnapshotItem => ({ id: e.id, title: e.title, priority: e.priority, mission: e.mission })
  const newestFirst = <A extends { readonly id: string }>(all: readonly A[], at: (a: A) => number | null) => all.map((a) => ({ a, t: at(a) ?? -Infinity })).sort((x, y) => (x.t === y.t ? (x.a.id < y.a.id ? -1 : 1) : y.t - x.t)).map((x) => x.a)

  const itemsOf = (m: MissionSummary) => entries.filter((e) => e.mission === m.id)
  const activity = (m: MissionSummary) => {
    const all = [`missions/${m.id}`, ...itemsOf(m).map((e) => `items/${e.id}`)].flatMap((r) => times.active.get(r) ?? [])
    return all.length ? Math.max(...all) : null
  }
  const mission = (m: MissionSummary): SnapshotMission => {
    const items: Record<ItemStatus, number> = { open: 0, building: 0, in_review: 0, changes_requested: 0, approved: 0, done: 0, dropped: 0 }
    for (const e of itemsOf(m)) items[e.status]++
    return { id: m.id, title: m.title, state: m.state === "proposed" ? "proposed" : m.state === "in progress" ? "in_progress" : "open", has_lead: m.lead !== null, items, last_activity_at: time(activity(m)) }
  }
  const over = (m: MissionSummary) => m.state === "done" || m.state === "dropped"

  return {
    schema_version: SNAPSHOT_VERSION,
    slug: view.config.slug,
    base_branch: view.config.baseBranch,
    revision: view.baseTip,
    view: view.branches ? "branches" : "base",
    generated_at: now.toISOString(),
    last_commit_at: time(times.newest),
    ...(forge !== undefined ? { forge_url: forge } : {}),
    incomplete: work.problems.length > 0,
    waiting_on_human: capped("waiting_on_human", open.filter((e) => e.readiness === "needs human"), item),
    missions: capped("missions", newestFirst(missions.filter((m) => !over(m)), activity), mission),
    finished_missions: capped("finished_missions", newestFirst(missions.filter(over), (m) => times.finished.get(m.id) ?? null), (m) => ({ id: m.id, title: m.title, state: m.state === "done" ? "done" : "dropped", finished_at: time(times.finished.get(m.id)) })),
    in_review: capped("in_review", agreed.filter((e) => e.status === "in_review"), (e) => ({ ...item(e), round: e.round! })),
    startable: capped("startable", open.filter((e) => e.readiness === "startable"), item),
    counts: {
      open_in_no_mission: open.filter((e) => e.mission === null).length,
      blocked: open.filter((e) => e.blockers.some((b) => !blockerSatisfied(b.status))).length,
      unsettled_deferred_findings: entries.reduce((n, e) => n + e.deferred.length, 0),
    },
  }
}
