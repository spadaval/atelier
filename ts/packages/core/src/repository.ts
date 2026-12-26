// Where each record is read from: the base's tip, the branch named for the
// record, and other unmerged branches that add or change it. Ported from
// crates/atelier-core/src/repo.rs and view.rs (`Located`). Everything is read
// from commits, never from the checkout's files, as the Desk reads it.
import { Effect } from "effect"
import { type ItemDir, type MissionDir, type ReviewFile } from "./findings.ts"
import { Git, GitError } from "./git.ts"
import {
  type Config,
  type ItemStatus,
  type Problem,
  RecordProblem,
  parseConfig,
  parseItem,
  parseMission,
  parseReview,
  parseReviewName,
  type ReviewName,
} from "./records.ts"

const RECORD = /^\.atelier\/(items|missions)\/([^/]+)\/(item\.md|mission\.md|reviews\/([^/]+)\.md)$/

/** Every record a commit holds, and those that do not read. */
export interface Snapshot {
  readonly commit: string
  readonly items: ReadonlyMap<string, ItemDir>
  readonly missions: ReadonlyMap<string, MissionDir>
  readonly problems: readonly Problem[]
  /** Read leniently only: by the path of each item or mission record, the names of its reviews that do not read. */
  readonly unreadReviews?: ReadonlyMap<string, readonly ReviewName[]>
}

type Kind = "items" | "missions"

function problemOf(e: unknown, file: string): Problem {
  if (e instanceof RecordProblem) return e.problem
  return { file, field: "record", message: e instanceof Error ? e.message : String(e) }
}

/** Builds the records of `blobs`, keeping each one that reads and a problem for each that does not. */
function assemble(commit: string, blobs: readonly { path: string; text: string }[], lenient = false): Snapshot {
  const groups = new Map<string, { kind: Kind; id: string; main?: { path: string; text: string }; reviews: { path: string; stem: string; text: string }[] }>()
  for (const blob of blobs) {
    const m = RECORD.exec(blob.path)
    if (!m) continue
    const kind = m[1] as Kind
    const id = m[2]!
    const key = `${kind}/${id}`
    const group = groups.get(key) ?? { kind, id, reviews: [] }
    groups.set(key, group)
    if (m[4] !== undefined) group.reviews.push({ path: blob.path, stem: m[4], text: blob.text })
    else if ((kind === "items") === (m[3] === "item.md")) group.main = blob
  }
  const items = new Map<string, ItemDir>()
  const missions = new Map<string, MissionDir>()
  const problems: Problem[] = []
  const unreadReviews = new Map<string, ReviewName[]>()
  for (const group of groups.values()) {
    if (!group.main) continue
    const { path, text } = group.main
    try {
      const reviews: ReviewFile[] = group.reviews
        .flatMap((r) => {
          let name: ReviewName | undefined
          try {
            name = parseReviewName(r.stem)
            return [{ path: r.path, name, review: parseReview(r.path, r.text) }]
          } catch (e) {
            const problem = name ? problemOf(e, r.path) : { file: r.path, field: "file name", message: (e as Error).message }
            if (!lenient) throw name ? e : new RecordProblem(problem)
            // Read leniently, a review that does not read is dropped alone, and its record kept.
            problems.push(problem)
            if (name) unreadReviews.set(path, [...(unreadReviews.get(path) ?? []), name])
            return []
          }
        })
        .sort((a, b) => a.name.round - b.name.round || (a.name.suffix < b.name.suffix ? -1 : a.name.suffix > b.name.suffix ? 1 : 0))
      if (group.kind === "items") {
        const item = parseItem(path, text)
        if (item.id !== group.id)
          throw new RecordProblem({ file: path, field: "id", message: `\`${item.id}\` is not its directory's name, ${group.id}` })
        items.set(group.id, { path, item, reviews })
      } else {
        const mission = parseMission(path, text)
        if (mission.id !== group.id)
          throw new RecordProblem({ file: path, field: "id", message: `\`${mission.id}\` is not its directory's name, ${group.id}` })
        // As Rust's validate.rs: only an item's review is conditional.
        const conditional = !lenient && reviews.find((r) => r.review.verdict === "conditional")
        if (conditional)
          throw new RecordProblem({ file: conditional.path, field: "verdict", message: "conditional, which only an item's review gives: a plan review approves or asks for changes" })
        missions.set(group.id, { path, mission, reviews })
      }
    } catch (e) {
      problems.push(problemOf(e, path))
    }
  }
  return { commit, items, missions, problems, ...(lenient ? { unreadReviews } : {}) }
}

/** The records at `commit`, optionally only those of the given kind and ID. */
export function readAt(git: Git, commit: string, only?: { kind: Kind; id: string }): Effect.Effect<Snapshot, GitError> {
  const paths = only ? [`.atelier/${only.kind}/${only.id}`] : [".atelier/items", ".atelier/missions"]
  return git.blobs(commit, paths, (p) => RECORD.test(p)).pipe(Effect.map((blobs) => assemble(commit, blobs)))
}

/**
 * The records at `commit` as `validate` judges them, as the Rust tool
 * reads them for it: every record that reads is kept. Where `readAt` drops
 * a whole item or mission when one of its reviews does not read, this
 * drops only that review, names it in `unreadReviews`, and reports it in
 * `problems`; and a mission with a conditional plan review is kept, so
 * that `validate` reports the review and still judges the mission.
 */
export function readForValidation(git: Git, commit: string): Effect.Effect<Snapshot, GitError> {
  return git.blobs(commit, [".atelier/items", ".atelier/missions"], (p) => RECORD.test(p)).pipe(Effect.map((blobs) => assemble(commit, blobs, true)))
}

// ------------------------------------------------------------ branches

export type Named = { readonly kind: "record"; readonly id: string } | { readonly kind: "backlog"; readonly slug: string }

/** What the convention names a branch for, as `Config::named` reads it. */
export function named(config: Config, branch: string): Named | undefined {
  if (!branch.startsWith(config.branchPrefix)) return undefined
  const rest = branch.slice(config.branchPrefix.length)
  if (rest.startsWith("backlog/")) {
    const slug = rest.slice("backlog/".length)
    return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) ? { kind: "backlog", slug } : undefined
  }
  if (!rest.startsWith(config.slug + "-")) return undefined
  const suffix = rest.slice(config.slug.length + 1)
  return /^[a-z0-9]+$/.test(suffix) ? { kind: "record", id: rest } : undefined
}

export const recordBranch = (config: Config, id: string) => config.branchPrefix + id

interface Pair {
  readonly name: string
  readonly named: Named | undefined
  local?: { tip: string; merged: boolean }
  remote?: { tip: string; merged: boolean }
}

interface Tip {
  readonly tip: string
  readonly remote: boolean
  readonly merged: boolean
  readonly diverged: boolean
  /** Where the branch diverged: the tip of its other copy, local or remote-tracking, which was not chosen. */
  readonly other?: string
}

/** A copy of a record on a branch. */
export interface BranchCopy<R> {
  /** As shown: the branch name, or `<remote>/<name>` for a remote-tracking one. */
  readonly name: string
  readonly tip: string
  readonly merged: boolean
  readonly remote: boolean
  readonly diverged: boolean
  /** Where the branch diverged: the tip of its other copy, which `record` was not read from. */
  readonly other?: string
  /** Undefined where the branch removes it, or the copy did not read. */
  readonly record: R | undefined
  readonly problem?: Problem
}

export interface Located<R> {
  readonly id: string
  readonly base: R | undefined
  /** The branch named for the record. */
  readonly branch: BranchCopy<R> | undefined
  /** Other unmerged named branches that change the record. */
  readonly elsewhere: readonly BranchCopy<R>[]
}

export type ReadFrom = "base" | "branch"

const itemFinished = (d: ItemDir) => d.item.status === "done" || d.item.status === "dropped"
const missionFinished = (d: MissionDir) => d.mission.status === "done" || d.mission.status === "dropped"

function picked<R>(l: Located<R>, finished: (r: R) => boolean): { record: R; from: BranchCopy<R> | undefined } | undefined {
  if (l.base && finished(l.base)) return { record: l.base, from: undefined }
  const own = l.branch && !l.branch.merged && l.branch.record ? { record: l.branch.record, from: l.branch } : undefined
  if (l.base) return own ?? { record: l.base, from: undefined }
  if (own) return own
  const adding = l.elsewhere.find((b) => b.record)
  return adding ? { record: adding.record!, from: adding } : undefined
}

/**
 * The copy that counts: the base's when it is final, else the copy on its own
 * unmerged branch, else the base's, else the first unmerged branch by name
 * that adds it.
 */
export function counted(l: Located<ItemDir>): { record: ItemDir; from: BranchCopy<ItemDir> | undefined } | undefined {
  return picked(l, itemFinished)
}

export function countedMission(l: Located<MissionDir>): { record: MissionDir; from: BranchCopy<MissionDir> | undefined } | undefined {
  return picked(l, missionFinished)
}

/** Open, not on the base, and read from a branch that adds it; a mission also from its own. */
export function isProposed<R>(l: Located<R>, finished: (r: R) => boolean, ownBranchProposes: boolean): boolean {
  const p = picked(l, finished)
  if (!p?.from) return false
  const own = p.from === l.branch
  return !l.base && !finished(p.record) && (!own || ownBranchProposes)
}

export const itemProposed = (l: Located<ItemDir>) => isProposed(l, itemFinished, false)
export const missionProposed = (l: Located<MissionDir>) => isProposed(l, missionFinished, true)

/**
 * Whether a mission's plan is not yet agreed: proposed on a branch, or an
 * old `draft` on the base, which the Rust reader also counts as unagreed.
 * Its changes belong on its own branch, and its review is a plan review.
 */
export function unagreed(m: { readonly proposed: boolean; readonly dir: MissionDir; readonly located: { readonly base: MissionDir | undefined } }): boolean {
  if (m.proposed) return true
  // Agreement is the base's to say: an old draft there stays unagreed while
  // its own branch already reads open, as the Rust `submit` writes it.
  const base = m.located.base?.mission.status
  if (base === "done" || base === "dropped") return false
  return base === "draft" || (base === undefined && m.dir.mission.status === "draft")
}

/** A started item reached the base only through its own merge, so on the base it reads as done. */
export function onBase(dir: ItemDir): ItemDir {
  const status = statusOnBase(dir.item.status)
  return status === dir.item.status ? dir : { ...dir, item: { ...dir.item, status } }
}

/** An item status as the base reads it: a started status reads as done. */
export function statusOnBase(status: ItemStatus): ItemStatus {
  return ["building", "in_review", "changes_requested", "approved"].includes(status) ? "done" : status
}

// --------------------------------------------------------- repository

export class ConfigError extends Error {}

export interface RepositoryView {
  readonly root: string
  readonly config: Config
  /** The commit whose config was read: the base's tip, or the revision read alone. */
  readonly configCommit: string
  readonly baseTip: string
  /** The base as `resolveBase` resolved it; absent when reading one revision alone. */
  readonly base?: Base
  /** Whether branches were read; false when reading one revision alone. */
  readonly branches: boolean
  readonly items: readonly Located<ItemDir>[]
  readonly missions: readonly Located<MissionDir>[]
  /** Records that did not read, on the base and on branches. */
  readonly problems: readonly Problem[]
}

export interface OpenOptions {
  /** Read only this revision, as the base, with no branches. */
  readonly at?: string
}

/** How the base's branch was named: from outside every branch, or, with nothing else, by the checkout. */
export type BaseNamedBy = "clone config" | "forge" | "checkout"

/** The local Git setting that names this clone's base branch. */
export const BASE_KEY = "atelier.base"

/**
 * The base every reader of a repository uses: its branch, its tip, and the
 * configuration read at that tip. Nothing about it comes from the branch the
 * checkout has out, except, when nothing else names the base, the branch's
 * name (`namedBy: "checkout"`, `anchored: false`): then trusted policy must
 * not be taken from it.
 */
export interface Base {
  readonly branch: string
  readonly tip: string
  /** The base's own configuration, at `tip`: its slug, branch prefix and forge. */
  readonly config: Config
  readonly namedBy: BaseNamedBy
  /** Whether something outside the branches named the base: the clone's config or its remotes' default branch. */
  readonly anchored: boolean
  /** The forge remote whose copy of the base counts, if any. */
  readonly forge: string | null
}

const lines = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean)

/** The configuration at `commit`: absent is not an Atelier repository, and unreadable is an error. */
export function readConfig(git: Git, commit: string): Effect.Effect<Config, GitError | ConfigError> {
  return Effect.gen(function* () {
    const text = yield* git.file(commit, ".atelier/config.toml")
    if (text === undefined) return yield* Effect.fail(new ConfigError(`${commit} has no .atelier/config.toml: this is not an Atelier repository`))
    try {
      return parseConfig(`${commit}:.atelier/config.toml`, text)
    } catch (e) {
      return yield* Effect.fail(new ConfigError(e instanceof Error ? e.message : String(e)))
    }
  })
}

/** The forge remote assumed until the base's configuration names one. */
export const DEFAULT_FORGE_REMOTE = "origin"

/**
 * Resolves the base once, for every reader. The branch is `atelier.base` in
 * the clone's local config, else the default branch the clone's remotes
 * agree on (`refs/remotes/<remote>/HEAD`), else the one the checkout's
 * configuration names. Its copies are read directly from their refs: the
 * local branch and the tracking refs of the named remotes, which are those
 * `git remote` lists and the forge remote the local copy names (`origin` when
 * it names none), saved or not. Remotes are never guessed from ref names:
 * any other namespace under `refs/remotes/` is ignored. The forge is the remote
 * whose copy names that remote as its forge, or the one the local copy
 * names; the tip is the forge's copy unless the local one is strictly
 * ahead. The configuration is read at that tip and must name the same
 * branch. A ref or configuration Git cannot read, or copies that disagree on
 * the forge, fail with a `ConfigError`; nothing falls back to the checkout.
 */
export function resolveBase(git: Git): Effect.Effect<Base, GitError | ConfigError> {
  return Effect.gen(function* () {
    const fail = (m: string) => Effect.fail(new ConfigError(m))
    // The remotes that count are named, never guessed from ref names: those `git remote` lists, and the forge remote, read directly even when it is not saved.
    // Until the base's configuration names its forge, that is the default, origin. Any other namespace under refs/remotes/ is not a remote.
    const saved = lines(new TextDecoder().decode((yield* git.exec(["remote"])).stdout))
    let branch = lines(new TextDecoder().decode((yield* git.exec(["config", "--local", "--get", BASE_KEY])).stdout))[0]
    let namedBy: BaseNamedBy = "clone config"
    if (!branch) {
      const heads = new Set<string>()
      for (const remote of new Set([...saved, DEFAULT_FORGE_REMOTE])) {
        const r = yield* git.exec(["symbolic-ref", "-q", `refs/remotes/${remote}/HEAD`])
        const target = new TextDecoder().decode(r.stdout).trim()
        const prefix = `refs/remotes/${remote}/`
        if (r.code === 0 && target.startsWith(prefix)) heads.add(target.slice(prefix.length))
      }
      if (heads.size > 1) return yield* fail(`this clone's remotes name different default branches (${[...heads].join(", ")}); name the base with \`git config --local ${BASE_KEY} <branch>\``)
      if (heads.size === 1) {
        branch = [...heads][0]!
        namedBy = "forge"
      } else {
        const head = yield* git.commit("HEAD")
        if (!head) return yield* fail("this checkout has no commit")
        branch = (yield* readConfig(git, head)).baseBranch
        namedBy = "checkout"
      }
    }
    const local = yield* git.ref(`refs/heads/${branch}`)
    const localConfig = local ? yield* readConfig(git, local) : undefined
    const remotes = new Set([...saved, localConfig?.forgeRemote ?? DEFAULT_FORGE_REMOTE])
    const copies: { remote: string; tip: string }[] = []
    for (const remote of [...remotes].filter(Boolean).sort()) {
      const tip = yield* git.ref(`refs/remotes/${remote}/${branch}`)
      if (tip) copies.push({ remote, tip })
    }
    if (!local && !copies.length) return yield* fail(`the base branch ${branch} (named by the ${namedBy}) does not exist in this clone`)
    const forges = new Set<string>()
    if (localConfig?.forgeRemote && copies.some((x) => x.remote === localConfig.forgeRemote)) forges.add(localConfig.forgeRemote)
    for (const copy of copies) {
      const text = yield* git.file(copy.tip, ".atelier/config.toml")
      if (text === undefined) continue
      let c: Config
      try {
        c = parseConfig(`${copy.tip}:.atelier/config.toml`, text)
      } catch (e) {
        return yield* fail(`refs/remotes/${copy.remote}/${branch}: ${e instanceof Error ? e.message : String(e)}`)
      }
      if (c.forgeRemote === copy.remote) forges.add(copy.remote)
    }
    if (forges.size > 1) return yield* fail(`the copies of ${branch} name different forges (${[...forges].join(", ")})`)
    const forge = [...forges][0] ?? null
    const tracking = forge ? copies.find((x) => x.remote === forge)!.tip : undefined
    if (!local && !tracking) return yield* fail(`the base branch ${branch} exists only on remotes that are not its forge`)
    const tip = !local ? tracking! : tracking && tracking !== local && !(yield* git.isAncestor(tracking, local)) ? tracking : local
    const config = yield* readConfig(git, tip)
    if (config.baseBranch !== branch) return yield* fail(`the base ${branch}'s own .atelier/config.toml names ${config.baseBranch} as the base`)
    return { branch, tip, config, namedBy, anchored: namedBy !== "checkout", forge }
  })
}

/** Opens the repository at `dir` and reads every record that counts. */
export function openRepository(dir: string, options: OpenOptions = {}): Effect.Effect<RepositoryView, GitError | ConfigError> {
  return Effect.gen(function* () {
    const probe = new Git(dir)
    const root = (yield* probe.text(["rev-parse", "--show-toplevel"])).trim()
    const git = new Git(root)
    if (options.at !== undefined) {
      const commit = yield* git.commit(options.at)
      if (!commit) return yield* Effect.fail(new ConfigError(`${options.at} names no commit`))
      const config = yield* readConfig(git, commit)
      const snap = yield* readAt(git, commit)
      return {
        root,
        config,
        configCommit: commit,
        baseTip: commit,
        branches: false,
        items: [...snap.items.values()].map((d) => ({ id: d.item.id, base: onBase(d), branch: undefined, elsewhere: [] })),
        missions: [...snap.missions.values()].map((d) => ({ id: d.mission.id, base: d, branch: undefined, elsewhere: [] })),
        problems: snap.problems,
      }
    }
    const base = yield* resolveBase(git)
    return yield* readBranches(git, root, base)
  })
}

function readBranches(git: Git, root: string, resolved: Base) {
  const config = resolved.config
  const base = resolved.tip
  return Effect.gen(function* () {
    const problems: Problem[] = []
    const snap = yield* readAt(git, base)
    problems.push(...snap.problems)

    // Every branch the convention names, local and the forge's.
    const refs = yield* git.refs(config.forgeRemote, base)
    const tracking = config.forgeRemote ? `refs/remotes/${config.forgeRemote}/` : undefined
    const pairs = new Map<string, Pair>()
    for (const ref of refs) {
      let name: string
      let remote: boolean
      if (ref.name.startsWith("refs/heads/")) {
        name = ref.name.slice("refs/heads/".length)
        remote = false
      } else if (tracking && ref.name.startsWith(tracking)) {
        name = ref.name.slice(tracking.length)
        remote = true
      } else continue
      if (name === config.baseBranch) continue
      const n = named(config, name)
      // A remote branch the convention does not name is never read; a local
      // one is kept for a lookup by a record's own branch name.
      if (!n && remote) continue
      const pair = pairs.get(name) ?? { name, named: n }
      pairs.set(name, pair)
      if (remote) pair.remote = { tip: ref.tip, merged: ref.merged }
      else pair.local = { tip: ref.tip, merged: ref.merged }
    }

    const tipOf = (pair: Pair) =>
      Effect.gen(function* () {
        const { local, remote } = pair
        const t = (x: { tip: string; merged: boolean }, isRemote: boolean, diverged: boolean): Tip => ({
          tip: x.tip,
          merged: x.merged,
          remote: isRemote,
          diverged,
          ...(diverged ? { other: (isRemote ? local : remote)!.tip } : {}),
        })
        if (local && !remote) return t(local, false, false)
        if (!local && remote) return t(remote, true, false)
        if (local!.tip === remote!.tip) return t(local!, false, false)
        if (yield* git.isAncestor(local!.tip, remote!.tip)) return t(remote!, true, false)
        if (yield* git.isAncestor(remote!.tip, local!.tip)) return t(local!, false, false)
        return t(local!, false, true)
      })
    const shown = (name: string, remote: boolean) => (remote && config.forgeRemote ? `${config.forgeRemote}/${name}` : name)

    // The unmerged named branches and the records each changes, less its own.
    const touching: { branch: string; tip: Tip; ids: Set<string> }[] = []
    for (const pair of [...pairs.values()].sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (!pair.named) continue
      let tip = yield* tipOf(pair)
      // Diverged, with the chosen copy merged: the other copy, unmerged, still counts.
      if (tip.merged && tip.diverged) {
        const o = (tip.remote ? pair.local : pair.remote)!
        if (!o.merged) tip = { tip: o.tip, merged: false, remote: !tip.remote, diverged: true, other: tip.tip }
      }
      if (tip.merged) continue
      const paths = yield* git.changedSince(base, tip.tip, [".atelier/items", ".atelier/missions"])
      // A diverged branch changes what either of its copies changes.
      if (tip.other) paths.push(...(yield* git.changedSince(base, tip.other, [".atelier/items", ".atelier/missions"])))
      const own = pair.named.kind === "record" ? pair.named.id : undefined
      const ids = new Set<string>()
      for (const path of paths) {
        const m = /^\.atelier\/(items|missions)\/([^/]+)\//.exec(path)
        if (m && m[2] !== own) ids.add(`${m[1]}/${m[2]}`)
      }
      if (ids.size) touching.push({ branch: pair.name, tip, ids })
    }

    // One read of each record directory at each tip.
    const cache = new Map<string, Snapshot>()
    const readOne = (tip: string, kind: Kind, id: string) =>
      Effect.gen(function* () {
        const key = `${tip}:${kind}/${id}`
        let s = cache.get(key)
        if (!s) {
          s = yield* readAt(git, tip, { kind, id })
          cache.set(key, s)
        }
        return s
      })

    function locate<R>(kind: Kind, id: string, baseCopy: R | undefined, finished: (r: R) => boolean, pick: (s: Snapshot) => R | undefined) {
      return Effect.gen(function* () {
        const terminal = baseCopy !== undefined && finished(baseCopy)
        let branch: BranchCopy<R> | undefined
        const pair = pairs.get(recordBranch(config, id))
        if (pair) {
          let tip = yield* tipOf(pair)
          if (tip.diverged && !terminal && pair.remote) {
            // Diverged: a drop on either wins, else the local tip.
            const droppedAt = (at: string) =>
              readOne(at, kind, id).pipe(
                Effect.map((s) => {
                  const r = pick(s) as { item?: { status: string }; mission?: { status: string } } | undefined
                  return (r?.item ?? r?.mission)?.status === "dropped"
                }),
              )
            if ((yield* droppedAt(pair.remote.tip)) && !(yield* droppedAt(tip.tip)))
              tip = { tip: pair.remote.tip, remote: true, merged: pair.remote.merged, diverged: true, other: tip.tip }
          }
          let record: R | undefined
          let problem: Problem | undefined
          if (!terminal) {
            const s = yield* readOne(tip.tip, kind, id)
            record = pick(s)
            problem = s.problems[0]
            if (problem) problems.push(problem)
          }
          branch = { name: shown(pair.name, tip.remote), tip: tip.tip, merged: tip.merged, remote: tip.remote, diverged: tip.diverged, ...(tip.other ? { other: tip.other } : {}), record, problem }
        }
        const elsewhere: BranchCopy<R>[] = []
        for (const on of touching) {
          if (!on.ids.has(`${kind}/${id}`)) continue
          const s = yield* readOne(on.tip.tip, kind, id)
          const problem = s.problems[0]
          if (problem) problems.push(problem)
          elsewhere.push({
            name: shown(on.branch, on.tip.remote),
            tip: on.tip.tip,
            merged: false,
            remote: on.tip.remote,
            diverged: on.tip.diverged,
            ...(on.tip.other ? { other: on.tip.other } : {}),
            record: pick(s),
            problem,
          })
        }
        return { id, base: baseCopy, branch, elsewhere } satisfies Located<R>
      })
    }

    const recordBranchIds = [...pairs.values()].flatMap((p) => (p.named?.kind === "record" ? [p.named.id] : []))
    const touched = (kind: Kind) => touching.flatMap((t) => [...t.ids].filter((k) => k.startsWith(kind + "/")).map((k) => k.slice(kind.length + 1)))

    const items: Located<ItemDir>[] = []
    // Items whose base copy did not read are not invented from a branch either.
    const unreadable = new Set(snap.problems.map((p) => /\.atelier\/items\/([^/]+)\//.exec(p.file)?.[1]).filter(Boolean))
    for (const id of [...new Set([...snap.items.keys(), ...recordBranchIds, ...touched("items")])].sort()) {
      if (unreadable.has(id)) continue
      const b = snap.items.get(id)
      items.push(yield* locate<ItemDir>("items", id, b && onBase(b), itemFinished, (s) => s.items.get(id)))
    }
    const missions: Located<MissionDir>[] = []
    for (const id of [...new Set([...snap.missions.keys(), ...recordBranchIds, ...touched("missions")])].sort()) {
      const l = yield* locate<MissionDir>("missions", id, snap.missions.get(id), missionFinished, (s) => s.missions.get(id))
      if (l.base || countedMission(l)) missions.push(l)
    }

    // A stop published on the forge's base counts, as `published_stops` reads it.
    if (config.forgeRemote) {
      const forge = yield* git.commit(`refs/remotes/${config.forgeRemote}/${config.baseBranch}`)
      if (forge && forge !== base) {
        for (const [i, l] of missions.entries()) {
          const c = countedMission(l)
          if (!l.base || !c || c.record.mission.status === "dropped") continue
          const s = yield* readOne(forge, "missions", l.id)
          if (s.missions.get(l.id)?.mission.status === "dropped") {
            const stopped = { ...l.base, mission: { ...l.base.mission, status: "dropped" as const } }
            missions[i] = { ...l, base: stopped, branch: undefined }
          }
        }
      }
    }

    // Every record that did not read, on the base or on any branch, once each.
    const seen = new Set<string>()
    const unique = problems.filter((p) => {
      const k = `${p.file}\0${p.field}\0${p.message}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    return { root, config, configCommit: base, baseTip: base, base: resolved, branches: true, items, missions, problems: unique } satisfies RepositoryView
  })
}
