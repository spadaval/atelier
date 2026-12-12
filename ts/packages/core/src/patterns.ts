// Patterns in delivered work, for a gardener (atelier-kw1a): which paths and
// components merged items changed most often, how many of those items needed
// more than one review round, and for each an item to inspect and one to
// compare. It only reads. Every number names the commits it was read at, so
// another agent can check it with Git alone.
//
// A done item is not always a merged item: it can be closed with a result,
// carried on another branch, or delivered before history named its merges.
// An item's changes are counted only where the base's first-parent history
// holds exactly one merge of the item's own branch; every other done item is
// listed as unattributed, with the reason, and counts nowhere.
import { Effect } from "effect"
import { type Git, type GitError } from "./git.ts"
import { type RepositoryView, type Snapshot, named, readAt, statusOnBase } from "./repository.ts"
import { type ItemStatus, type Problem, parseItem } from "./records.ts"
import { Work } from "./orientation.ts"

export const PATTERNS_SCHEMA = "atelier.patterns"
export const PATTERNS_VERSION = 1

/** Record paths, left out of the changed paths: every item changes its own. */
export const RECORD_PATHS = [".atelier/items/", ".atelier/missions/"] as const

const DESCRIPTOR = "atelier-component.toml"
/** The row for changed paths under no component's directory. */
export const NO_COMPONENT = "(no component)"

/** One done item whose delivery history attributes to it. */
export interface Delivery {
  readonly id: string
  readonly title: string
  /** The merge of the item's branch on the base's first-parent history. */
  readonly merge: string
  /** The merge's first parent: the base the item's changes are measured against. */
  readonly parent: string
  readonly time: string
  /** Review rounds recorded at the merge; null when it records none, or they do not read. */
  readonly rounds: number | null
  /** The verdict of each review recorded at the merge, by round, as `<round>-<suffix>: <verdict>`. */
  readonly reviews: readonly string[]
  /** Paths the merge changed on the base, records left out. */
  readonly paths: readonly string[]
  /** Components (by descriptor name, read at the base tip) those paths fall under. */
  readonly components: readonly string[]
}

/** A done item whose changes history cannot attribute to it. */
export interface Unattributed {
  readonly id: string
  readonly title: string
  readonly reason: string
  /** First-parent merges of its branch, when there is more than one. */
  readonly merges: readonly string[]
}

export interface Example {
  readonly id: string
  readonly rounds: number
  readonly merge: string
  readonly parent: string
  /** Changed paths it shares with the item to inspect (for the comparison). */
  readonly shared: number
}

export interface Row {
  /** A path, or a component's name. */
  readonly key: string
  /** The items whose merges changed it, newest merge first. */
  readonly items: readonly string[]
  /** Of those, how many had known review rounds, and how many needed more than one. */
  readonly known: number
  readonly repeated: number
  /** Whether its share of repeated review is above the baseline, on at least two known items. */
  readonly aboveBaseline: boolean
  /** The item among them with the most rounds, if any needed more than one. */
  readonly inspect: Example | null
  /** A one-round item among them sharing the most changed paths with `inspect`. */
  readonly compare: Example | null
  /** Open items whose title or body names it. */
  readonly bearsOn: readonly BearsOn[]
  /** One paragraph a gardener can paste into a new or existing item. */
  readonly evidence: string
}

/** An open item that names a row's key, with where its record was read. */
export interface BearsOn {
  readonly id: string
  readonly title: string
  /** `base`, or the unmerged branch its counted copy was read from. */
  readonly from: string
  /** The commit it was read at: the base tip, or that branch's tip. */
  readonly commit: string
}

export interface Patterns {
  readonly schema: typeof PATTERNS_SCHEMA
  readonly version: typeof PATTERNS_VERSION
  readonly base: { readonly branch: string; readonly tip: string }
  /**
   * The command that reads the same base again: every count, item and commit
   * here. A `bearsOn` entry read from a branch is a live suggestion it does
   * not reproduce; each names its branch and commit.
   */
  readonly rerun: string
  /** How an item's changes were attributed, in words. */
  readonly rule: string
  /** Done items on the base. */
  readonly done: number
  /**
   * Item records at the base tip that do not read. Their items are in no
   * count, so while this is not empty the account is incomplete.
   */
  readonly unread: readonly Problem[]
  readonly delivered: readonly Delivery[]
  readonly unattributed: readonly Unattributed[]
  /** Across delivered items with known rounds: how many needed more than one. */
  readonly baseline: { readonly known: number; readonly repeated: number }
  readonly paths: readonly Row[]
  readonly components: readonly Row[]
}

export interface PatternsOptions {
  /** Rows of each table to keep (default 10). Components are few and all kept. */
  readonly top?: number
}

export const ATTRIBUTION_RULE =
  "An item's changes are what the one merge of its own branch on the base's first-parent history brought in (that merge against its first parent), records left out. A done item with no such merge, with more than one, or whose merge also made another item done or changed an item record that does not read there, is unattributed and counts nowhere. An item record that does not read at the base tip is listed as unread and is in no count. Review rounds are those recorded at that merge. Components are the directories of the `atelier-component.toml` descriptors at the base tip."

interface Merge {
  readonly commit: string
  readonly parent: string
  readonly time: string
}

/** The branch a merge commit's subject names: `Merge <branch>[: <title>]`, or the forge's `Merge pull request #N from <owner>/<branch>`. */
export function mergedBranch(subject: string): string | undefined {
  const pr = /^Merge pull request #\d+ from [^/\s]+\/(\S+)$/.exec(subject)
  if (pr) return pr[1]
  const plain = /^Merge (?:branch )?'?([^\s':]+)'?(?:: .*)?$/.exec(subject)
  return plain?.[1]
}

/** Each record's first-parent merges on the base, oldest first. */
function mergesByRecord(git: Git, view: RepositoryView): Effect.Effect<Map<string, Merge[]>, GitError> {
  return git.text(["log", "--first-parent", "--merges", "--reverse", "--format=%H%x02%P%x02%cI%x02%s", view.baseTip]).pipe(
    Effect.map((out) => {
      const by = new Map<string, Merge[]>()
      for (const line of out.split("\n")) {
        if (!line) continue
        const [commit = "", parents = "", time = "", subject = ""] = line.split("\x02")
        const branch = mergedBranch(subject)
        const n = branch ? named(view.config, branch) : undefined
        if (n?.kind !== "record") continue
        by.set(n.id, [...(by.get(n.id) ?? []), { commit, parent: parents.split(" ")[0]!, time }])
      }
      return by
    }),
  )
}

/** Each component's directory and name, from the descriptors at `commit`. */
function componentsAt(git: Git, commit: string): Effect.Effect<{ dir: string; name: string }[], GitError> {
  return git.blobs(commit, [], (p) => p === DESCRIPTOR || p.endsWith("/" + DESCRIPTOR)).pipe(
    Effect.map((blobs) =>
      blobs
        .map((b) => {
          const dir = b.path.slice(0, b.path.length - DESCRIPTOR.length)
          let name: unknown
          try {
            name = (Bun.TOML.parse(b.text) as { name?: unknown }).name
          } catch {
            name = undefined
          }
          return { dir, name: typeof name === "string" && name ? name : dir.replace(/\/$/, "") || "(root)" }
        })
        // The deepest directory owns a path.
        .sort((a, b) => b.dir.length - a.dir.length),
    ),
  )
}

/** An item's status as the record reader reads it: absent, unreadable, or its status. */
function statusAt(git: Git, commit: string, path: string): Effect.Effect<{ status: ItemStatus } | "absent" | "unreadable", GitError> {
  return git.file(commit, path).pipe(
    Effect.map((text) => {
      if (text === undefined) return "absent" as const
      try {
        return { status: parseItem(path, text).status }
      } catch {
        return "unreadable" as const
      }
    }),
  )
}

/**
 * Other items this merge brought to done, read by the record reader: done at
 * the merge and not done (or not readable) at its first parent. Such a merge
 * carried another item's delivery (or closed one), so its changes are not its
 * own item's alone. A changed record that does not read at the merge leaves
 * that unknown, so it is listed apart.
 */
function carriedBy(git: Git, id: string, m: Merge): Effect.Effect<{ carries: string[]; unreadable: string[] }, GitError> {
  return Effect.gen(function* () {
    const changed = (yield* git.text(["diff", "--name-only", "-z", "--no-renames", m.parent, m.commit, "--", ".atelier/items/"])).split("\0")
    const others = [...new Set(changed.flatMap((p) => /^\.atelier\/items\/([^/]+)\/item\.md$/.exec(p)?.[1] ?? []))].filter((o) => o !== id)
    const carries: string[] = []
    const unreadable: string[] = []
    for (const o of others) {
      const path = `.atelier/items/${o}/item.md`
      const now = yield* statusAt(git, m.commit, path)
      if (now === "unreadable") {
        unreadable.push(path)
        continue
      }
      if (now === "absent" || statusOnBase(now.status) !== "done") continue
      const before = yield* statusAt(git, m.parent, path)
      if (typeof before !== "object" || statusOnBase(before.status) !== "done") carries.push(o)
    }
    return { carries: carries.sort(), unreadable: unreadable.sort() }
  })
}

function deliver(
  git: Git,
  id: string,
  title: string,
  m: Merge,
  components: readonly { dir: string; name: string }[],
): Effect.Effect<{ result: Delivery | Unattributed; carries: string[] }, GitError> {
  return Effect.gen(function* () {
    const { carries, unreadable } = yield* carriedBy(git, id, m)
    if (carries.length)
      return { carries, result: { id, title, reason: `its merge also made ${carries.join(", ")} done, so its changes are not its alone`, merges: [m.commit] } }
    if (unreadable.length)
      return { carries, result: { id, title, reason: `its merge changed ${unreadable.join(", ")}, which does not read there, so whether it carried other work is unknown`, merges: [m.commit] } }
    return { carries, result: yield* own(git, id, title, m, components) }
  })
}

function own(git: Git, id: string, title: string, m: Merge, components: readonly { dir: string; name: string }[]): Effect.Effect<Delivery | Unattributed, GitError> {
  return Effect.gen(function* () {
    const snap: Snapshot = yield* readAt(git, m.commit, { kind: "items", id })
    const dir = snap.items.get(id)
    if (!dir) return { id, title, reason: `its record does not read at its merge ${m.commit.slice(0, 12)}`, merges: [m.commit] }
    const rounds = dir.reviews.length ? new Set(dir.reviews.map((r) => r.name.round)).size : null
    const out = yield* git.text([
      "diff",
      "--name-only",
      "-z",
      "--no-renames",
      m.parent,
      m.commit,
      "--",
      ".",
      ...RECORD_PATHS.map((p) => `:(exclude)${p}`),
    ])
    const paths = out.split("\0").filter(Boolean).sort()
    const owners = new Set(paths.map((p) => components.find((c) => p.startsWith(c.dir))?.name ?? NO_COMPONENT))
    return {
      id,
      title,
      merge: m.commit,
      parent: m.parent,
      time: m.time,
      rounds,
      reviews: dir.reviews.map((r) => `${r.name.round}-${r.name.suffix}: ${r.review.verdict ?? "no verdict"}`),
      paths,
      components: [...owners].sort(),
    }
  })
}

const isDelivery = (d: Delivery | Unattributed): d is Delivery => "merge" in d

/** Whether `a of b` is a larger share than `c of d`. */
const above = (a: number, b: number, c: number, d: number) => (d === 0 ? a > 0 : a * d > c * b)

function example(d: Delivery, shared: number): Example {
  return { id: d.id, rounds: d.rounds ?? 0, merge: d.merge, parent: d.parent, shared }
}

function rows(
  keyed: Map<string, Delivery[]>,
  baseline: Patterns["baseline"],
  mentions: (key: string) => BearsOn[],
  rerun: string,
  limit: number,
): Row[] {
  const built = [...keyed].map(([key, ds]) => {
    const sorted = [...ds].sort((a, b) => b.time.localeCompare(a.time) || a.id.localeCompare(b.id))
    const known = sorted.filter((d) => d.rounds !== null)
    const repeated = known.filter((d) => d.rounds! > 1)
    const worst = [...repeated].sort((a, b) => b.rounds! - a.rounds!)[0]
    let compare: Example | null = null
    if (worst) {
      const paths = new Set(worst.paths)
      const shared = (d: Delivery) => d.paths.filter((p) => paths.has(p)).length
      const gap = (d: Delivery) => Math.abs(Date.parse(d.time) - Date.parse(worst.time))
      const smooth = known.filter((d) => d.rounds === 1).sort((a, b) => shared(b) - shared(a) || gap(a) - gap(b) || a.id.localeCompare(b.id))[0]
      if (smooth) compare = example(smooth, shared(smooth))
    }
    const inspect = worst ? example(worst, worst.paths.length) : null
    const aboveBaseline = known.length >= 2 && above(repeated.length, known.length, baseline.repeated, baseline.known)
    const evidence = [
      `\`${key}\` changed in ${sorted.length} merged item${sorted.length === 1 ? "" : "s"}`,
      `; ${repeated.length} of the ${known.length} with recorded reviews needed more than one review round (across all attributed items: ${baseline.repeated} of ${baseline.known})`,
      inspect ? `. Inspect ${inspect.id} (${inspect.rounds} rounds, merged in ${inspect.merge.slice(0, 12)} onto ${inspect.parent.slice(0, 12)})` : ". None needed more than one round",
      compare ? `; compare ${compare.id} (1 round, merged in ${compare.merge.slice(0, 12)} onto ${compare.parent.slice(0, 12)}, ${compare.shared} changed path${compare.shared === 1 ? "" : "s"} in common)` : inspect ? "; no one-round item changed it to compare with" : "",
      `. Items: ${sorted.map((d) => d.id).join(", ")}. Re-run: \`${rerun}\`.`,
    ].join("")
    return { key, items: sorted.map((d) => d.id), known: known.length, repeated: repeated.length, aboveBaseline, inspect, compare, bearsOn: mentions(key), evidence }
  })
  return built.sort((a, b) => b.items.length - a.items.length || b.repeated - a.repeated || a.key.localeCompare(b.key)).slice(0, limit)
}

/**
 * The patterns in the work merged into `view`'s base. `view` may be read
 * with branches (open items on them can be named) or at one revision.
 */
export function patterns(git: Git, view: RepositoryView, options: PatternsOptions = {}): Effect.Effect<Patterns, GitError> {
  return Effect.gen(function* () {
    const limit = options.top ?? 10
    const done = view.items.filter((l) => l.base && statusOnBase(l.base.item.status) === "done").map((l) => l.base!.item)
    const merges = yield* mergesByRecord(git, view)
    // One map of components for every merge: the descriptors at the base tip, which name today's owners of old paths too.
    const components = yield* componentsAt(git, view.baseTip)
    const once = yield* Effect.forEach(
      done.filter((item) => merges.get(item.id)?.length === 1),
      (item) => deliver(git, item.id, item.title, merges.get(item.id)![0]!, components),
      { concurrency: 4 },
    )
    const carrier = new Map(once.flatMap(({ result, carries }) => carries.map((c) => [c, result.id] as const)))
    const results: (Delivery | Unattributed)[] = [
      ...once.map((o) => o.result),
      ...done.flatMap((item): Unattributed[] => {
        const ms = merges.get(item.id) ?? []
        if (ms.length === 1) return []
        const reason =
          ms.length > 1
            ? `${ms.length} merges of its branch on the base's first-parent history`
            : carrier.has(item.id)
              ? `no merge of its own branch: ${carrier.get(item.id)}'s merge made it done`
              : "no merge of its branch on the base's first-parent history"
        return [{ id: item.id, title: item.title, reason, merges: ms.map((m) => m.commit) }]
      }),
    ]
    const delivered = results.filter(isDelivery).sort((a, b) => b.time.localeCompare(a.time) || a.id.localeCompare(b.id))
    const unattributed = results.filter((r): r is Unattributed => !isDelivery(r)).sort((a, b) => a.id.localeCompare(b.id))
    const known = delivered.filter((d) => d.rounds !== null)
    const baseline = { known: known.length, repeated: known.filter((d) => d.rounds! > 1).length }

    const byPath = new Map<string, Delivery[]>()
    const byComponent = new Map<string, Delivery[]>()
    for (const d of delivered) {
      for (const p of d.paths) byPath.set(p, [...(byPath.get(p) ?? []), d])
      for (const c of d.components) byComponent.set(c, [...(byComponent.get(c) ?? []), d])
    }

    // Open items that name a path or component, as a gardener's first place to add evidence.
    // A record that does not read is in no count: say which, so an incomplete account never looks complete.
    const unread = (yield* readAt(git, view.baseTip)).problems.filter((p) => p.file.startsWith(".atelier/items/"))
    const work = new Work(view)
    const open = work.items.filter((i) => !["done", "dropped"].includes(i.dir.item.status))
    const mentions = (path: boolean) => (key: string) => {
      if (key === NO_COMPONENT) return []
      // The key as a whole name: `desk` is not named by `desktop`, nor `a.md` by `data.md`.
      // A path is whole from the root, so `README.md` is not named by `ts/README.md`;
      // a component's name may follow a directory, as in `crates/atelier-desk`.
      const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      const pattern = new RegExp(`(?<![\\w.${path ? "/" : ""}-])${escaped}(?![\\w-]|\\.\\w)`)
      return open
        .filter((i) => pattern.test(i.dir.item.title) || pattern.test(i.dir.item.body))
        .map((i): BearsOn => {
          const copy = [i.located.branch, ...i.located.elsewhere].find((b) => b?.name === i.source)
          return { id: i.dir.item.id, title: i.dir.item.title, from: copy ? i.source : "base", commit: copy?.tip ?? view.baseTip }
        })
        .sort((a, b) => a.id.localeCompare(b.id))
        .slice(0, 5)
    }
    const rerun = `atelier-next patterns --at ${view.baseTip}${options.top !== undefined ? ` --top ${options.top}` : ""}`
    return {
      schema: PATTERNS_SCHEMA,
      version: PATTERNS_VERSION,
      base: { branch: view.config.baseBranch, tip: view.baseTip },
      rerun,
      rule: ATTRIBUTION_RULE,
      done: done.length,
      unread,
      delivered,
      unattributed,
      baseline,
      paths: rows(byPath, baseline, mentions(true), rerun, limit),
      components: rows(byComponent, baseline, mentions(false), rerun, Number.MAX_SAFE_INTEGER),
    }
  })
}
