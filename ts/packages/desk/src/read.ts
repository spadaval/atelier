// Each response, built from `@atelier/core`'s session of a repository read
// from commits, local branches and the forge's remote-tracking branches.
// Nothing here decides an item's status, holder, conditions or which copy of
// a record counts: that is core's (`Work`, `Entry`, `PlanStanding`). This
// module only shapes core's values into the responses the Desk app and the
// T3 extension read (desk/src/api/), as the Rust service's read.rs did.
import {
  type BranchCopy,
  type Condition,
  type Entry,
  type Facts,
  type Finding,
  type ItemDir,
  type Located,
  type MissionDir,
  type PlanStanding as CorePlanStanding,
  type ReviewFile,
  type Session,
  allFindings,
  amendment,
  checkGoAhead,
  counted,
  countedMission,
  findingKey,
  findingText,
  history,
  isDeferred,
  isStarted,
  isOpen,
  itemProposed,
  dropped as droppedLine,
  section as sectionOf,
  missionProposed,
  named,
  planDiff,
  proposalStanding,
  readAt,
  reviewKey,
  unmet,
  waitsOnHuman,
} from "@atelier/core"
import { Effect } from "effect"
import type * as Api from "./api.ts"
import type { Seen } from "./news.ts"

const run = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e as Effect.Effect<A, never>)

export const LIFECYCLE: readonly Api.Status[] = ["open", "building", "in_review", "changes_requested", "approved", "done", "dropped"]
const STARTED: readonly Api.Status[] = ["building", "in_review", "changes_requested", "approved"]
const SECTIONS = ["Why", "Outcome", "Success criteria", "Scope", "Authority", "Result"]
const PRIORITY: readonly Api.Priority[] = ["critical", "high", "medium", "low"]

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const finished = (s: string) => s === "done" || s === "dropped"
const NEEDS_HUMAN = "needs-human"

/** The repository opened for one read: core's session, and the name it is served under. */
export interface Repo {
  readonly s: Session
  readonly name: string
  /** The remote this Desk fetches: the forge's, else `origin`. */
  readonly remote: string | null
}

// ------------------------------------------------------------- entries

const entries = (r: Repo): Entry[] => r.s.work.items.map((i) => r.s.work.entry(i.dir.item.id, r.s.caller)!).filter(Boolean)

function located(r: Repo, id: string) {
  return r.s.work.item(id)
}

/** The branch copy an item's record was read from, else its own branch. */
function itemBranch(l: Located<ItemDir>): BranchCopy<ItemDir> | undefined {
  return counted(l)?.from ?? l.branch
}

const fixNote = (e: Entry): string | undefined => {
  const waiting = e.fixes.filter((c) => c.kind === "waits on lead").length
  const toMake = e.fixes.length - waiting
  const parts = [
    toMake === 1 ? "1 fix to make" : toMake > 1 ? `${toMake} fixes to make` : "",
    waiting === 1 ? "1 condition waits on the lead" : waiting > 1 ? `${waiting} conditions wait on the lead` : "",
  ].filter(Boolean)
  return parts.length ? parts.join(", ") : undefined
}

/** When the approving verdict of an approved item was written, read from its branch's history. */
async function approvedAt(r: Repo, e: Entry): Promise<string | null> {
  if (e.status !== "approved") return null
  const i = located(r, e.id)
  if (!i) return null
  const file = i.facts.approval()
  const tip = itemBranch(i.located)?.tip ?? r.s.view.baseTip
  if (!file) return null
  const out = await run(r.s.git.exec(["log", "-1", "--format=%cI", "-E", "-G^verdict: (approve|conditional)$", tip, "--", file.path]))
  const t = new TextDecoder().decode(out.stdout).trim()
  return out.code === 0 && t ? t : null
}

/** An item's row, from its entry and its record. */
export async function itemRow(r: Repo, e: Entry): Promise<Api.ItemRow> {
  const i = located(r, e.id)
  const facts = r.s.work.facts(e.id, r.s.caller)
  const branch = i ? itemBranch(i.located) : undefined
  const cannot = e.status === "open" && facts ? [...e.decisions.filter((d) => d.by === "human").map((d) => d.message), ...unmet("start", facts).map((c) => c.message)] : []
  const note = fixNote(e)
  return {
    id: e.id,
    title: e.title,
    status: e.status,
    ...(note ? { approval_note: note } : {}),
    priority: e.priority,
    labels: [...e.labels],
    needs_human: e.labels.includes(NEEDS_HUMAN),
    startable: e.readiness === "startable",
    blockers: e.blockers.map((b) => ({ id: b.id, status: b.status })),
    waiting_on: e.blockers.filter((b) => b.status !== "done").map((b) => b.id),
    holder: e.holder,
    reviewer: e.reviewer,
    cannot_start: cannot,
    needs: e.needs.map((c) => c.message),
    branch: branch ? { merged: branch.merged, name: branch.name } : null,
    report_written: i ? i.facts.reportWritten() : false,
    dropped: i?.facts.dropped() ?? null,
    approved_at: await approvedAt(r, e),
    ...served(r, e, facts),
  }
}

/**
 * The fields this service adds to an item's row from core's entry
 * (desk/src/api/ItemRow.ts), so the clients read them instead of deriving them.
 */
function served(r: Repo, e: Entry, facts: Facts | undefined): Pick<Api.ItemRow, "started" | "waits_on_human" | "ended" | "next" | "decisions" | "proposal"> {
  const condition = (c: Condition): Api.Condition => ({ kind: c.kind, resolver: c.resolver, decision: c.decision, message: c.message, ...(c.kind === "refused" ? { reason: c.reason } : {}) })
  const proposedOn = e.proposed ? facts?.proposed?.on : undefined
  const reason = facts && e.status === "open" ? unmet("start", facts).find((c) => c.kind === "refused" && c.reason === "proposed")?.message : undefined
  return {
    started: isStarted(e.status),
    waits_on_human: e.waitsOnHuman,
    ended: e.ended ? { ...e.ended } : null,
    next: e.next ? { action: e.next.action, command: e.next.command, unmet: e.next.unmet.map(condition) } : null,
    decisions: e.decisions.map((d) => ({ ...d })),
    proposal: proposedOn && reason ? { branch: proposedOn, reason } : null,
  }
}

async function itemRows(r: Repo, es: readonly Entry[]): Promise<Api.ItemRow[]> {
  return Promise.all(es.map((e) => itemRow(r, e)))
}

// ------------------------------------------------------------ missions

/** The unmerged branch that drops an agreed mission whose base copy is not dropped: a stop written and not merged. */
export function stopOn(l: Located<MissionDir>): string | null {
  if (!l.base || l.base.mission.status === "dropped") return null
  const on = [...l.elsewhere, ...(l.branch && !l.branch.merged ? [l.branch] : [])]
  return on.find((b) => b.record?.mission.status === "dropped")?.name ?? null
}

function rawState(dir: MissionDir, stop: string | null): Api.MissionState {
  switch (dir.mission.status) {
    case "done":
      return "done"
    case "dropped":
      return "stopped"
    case "draft":
      return "proposed"
    default:
      return stop ? "stop_pending" : "open"
  }
}

/**
 * Where a mission stands. An agreed mission's stop counts once it merges.
 * A plan stopped on its own branch is stopped once the forge's copy of the
 * branch holds the stop; `settleState` keeps it pending while its pull
 * request is open or not known.
 */
export async function missionState(r: Repo, l: Located<MissionDir>, dir: MissionDir): Promise<Api.MissionState> {
  const c = countedMission(l)
  const baseOpen = l.base !== undefined && l.base.mission.status !== "dropped"
  const readDropped = c?.record.mission.status === "dropped"
  if (dir.mission.status === "dropped" && baseOpen && readDropped) return "stop_pending"
  if (dir.mission.status === "dropped" && !l.base && c?.from) {
    const branch = c.from
    const forge = r.s.view.config.forgeRemote
    let published = true
    if (!branch.remote && forge) {
      const tip = await run(r.s.git.ref(`refs/remotes/${forge}/${r.s.view.config.branchPrefix}${l.id}`))
      published = tip === branch.tip
    }
    if (!published) return "stop_pending"
  }
  if (missionProposed(l)) return "proposed"
  return rawState(dir, stopOn(l))
}

/** A row's state once its pull request is known: a plan stopped on its branch is pending while its pull request is open or not known. */
export function settleState(row: Api.MissionRow, pr: { known: true; pr: Api.PrMark | null } | { known: false }) {
  const unconfirmed = pr.known ? pr.pr?.state === "OPEN" : true
  if (row.state === "stopped" && row.branch !== null && unconfirmed) row.state = "stop_pending"
}

function counts(items: readonly Entry[]): Api.StatusCount[] {
  return LIFECYCLE.flatMap((status) => {
    const count = items.filter((e) => e.status === status).length
    return count ? [{ status, count }] : []
  })
}

export async function missionRow(r: Repo, id: string, override?: { dir: MissionDir; branch: string | null }): Promise<Api.MissionRow | undefined> {
  const m = r.s.work.mission(id)
  if (!m) return undefined
  const dir = override?.dir ?? m.dir
  const items = r.s.work.items.filter((i) => i.dir.item.mission === id).map((i) => r.s.work.entry(i.dir.item.id, r.s.caller)!)
  const summary = r.s.work.summary(id)!
  return {
    id,
    title: dir.mission.title,
    status: dir.mission.status,
    state: await missionState(r, m.located, m.dir),
    labels: [...dir.mission.labels],
    lead: dir.mission.lead,
    created_at: dir.mission.createdAt,
    in_progress: summary.state === "in progress",
    counts: counts(items),
    waiting: items.filter((e) => !finished(e.status) && e.labels.includes(NEEDS_HUMAN)).map((e) => e.id),
    branch: override ? override.branch : (countedMission(m.located)?.from?.name ?? null),
    begun: summary.begun,
  }
}

async function missionRows(r: Repo): Promise<Api.MissionRow[]> {
  const rows = await Promise.all(r.s.work.missions.map((m) => missionRow(r, m.dir.mission.id)))
  return rows.filter((x): x is Api.MissionRow => !!x).sort((a, b) => cmp(a.id, b.id))
}

// ---------------------------------------------------------- the routes

export async function summary(r: Repo): Promise<Api.RepoSummary> {
  const rows = await missionRows(r)
  return {
    name: r.name,
    path: r.s.view.root,
    identity: null,
    base: r.s.view.config.baseBranch,
    base_tip: r.s.view.baseTip,
    in_progress: r.s.work.missions.filter((m) => r.s.work.summary(m.dir.mission.id)?.state === "in progress").length,
    proposed: rows.filter((x) => x.state === "proposed").length,
    waiting: needingHuman(r).reduce((n, g) => n + g.entries.length, 0),
    error: null,
    fetched: { remote: null, at: null, error: null, every_seconds: 0 },
  }
}

/** Every mission's row, for the server to settle and keep the finished or unfinished; and how many items are in no mission. */
export async function missions(r: Repo, done: boolean): Promise<Api.MissionsResponse> {
  const loose = entries(r).filter((e) => e.mission === null && !e.proposed && finished(e.status) === done).length
  return { commit: r.s.view.baseTip, missions: await missionRows(r), loose, fetched: { remote: null, at: null, error: null, every_seconds: 0 } }
}

/** The open items labelled needs-human, as `list --needs-human` groups them: by mission, then those in none. */
function needingHuman(r: Repo): { mission: string | null; title: string | null; entries: Entry[] }[] {
  const waiting = entries(r).filter((e) => !e.proposed && waitsOnHuman(e) && e.status === "open")
  const groups = new Map<string | null, Entry[]>()
  for (const e of waiting) groups.set(e.mission, [...(groups.get(e.mission) ?? []), e])
  const keys = [...groups.keys()].sort((a, b) => (a === null ? 1 : b === null ? -1 : cmp(a, b)))
  return keys.map((k) => ({
    mission: k,
    title: k ? (r.s.work.mission(k)?.dir.mission.title ?? null) : null,
    entries: groups.get(k)!.sort((a, b) => labelOrder(a.labels, b.labels) || PRIORITY.indexOf(a.priority) - PRIORITY.indexOf(b.priority) || cmp(a.id, b.id)),
  }))
}

/** Two label lists, each sorted, compared element by element and then by length, as `list` orders a group. */
function labelOrder(a: readonly string[], b: readonly string[]): number {
  const x = [...a].sort(cmp)
  const y = [...b].sort(cmp)
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const c = cmp(x[i]!, y[i]!)
    if (c) return c
  }
  return x.length - y.length
}

// ---------------------------------------------------------- reviews

const recommendation = (x: Finding["recommendation"]): Api.Recommendation => (x === "fix now" ? "fix_now" : x === "no action" ? "no_action" : "defer")
const outcome = (x: "defer" | "no action"): Api.Outcome => (x === "no action" ? "no_action" : "defer")

/**
 * A review, its findings judged against every finding of its record and the
 * record's decisions. A finding is closed too by the fix its merge accepted
 * (`discharged`), and in a plan review by the planner's answer (`answers`).
 */
export function reviewRow(
  file: ReviewFile,
  all: readonly Finding[],
  decisions: Parameters<typeof isOpen>[2],
  discharged: readonly { name: string; commit: string }[],
  answers: readonly { name: string; answer: Api.PlanAnswer }[],
  changedSince: string[] | null,
): Api.Review {
  const own = all.filter((f) => f.name.review.round === file.name.round && f.name.review.suffix === file.name.suffix)
  return {
    name: reviewKey(file.name),
    round: file.name.round,
    commit: file.review.commit,
    reviewers: [...file.review.reviewers],
    model: file.review.model,
    verdict: file.review.verdict,
    created_at: file.review.createdAt,
    findings: own.map((f) => {
      const name = findingKey(f.name)
      const d = discharged.find((x) => x.name === name)
      const a = answers.find((x) => x.name === name)
      return {
        name,
        title: f.title,
        recommendation: recommendation(f.recommendation),
        was: f.was ? findingKey(f.was) : null,
        now: f.now,
        decided: f.decided ? outcome(f.decided) : null,
        settlement: f.settlement,
        text: findingText(file.review.body, f.name.number)?.trim() ?? null,
        open: !d && !a && isOpen(f, all, decisions),
        ...(d ? { discharged_in: d.commit } : {}),
        ...(a ? { answer: a.answer } : {}),
        deferred: isDeferred(f, all, decisions),
      }
    }),
    changed_since: changedSince,
  }
}

function round(dir: MissionDir): Api.RoundMark | null {
  if (!dir.reviews.length) return null
  const last = Math.max(...dir.reviews.map((x) => x.name.round))
  return {
    round: last,
    reviews: dir.reviews
      .filter((x) => x.name.round === last)
      .map((x) => ({ name: reviewKey(x.name), reviewer: x.review.reviewers.at(-1) ?? null, model: x.review.model, verdict: x.review.verdict })),
  }
}

// ----------------------------------------------------- who is named

type Named = [string, Api.Role]

function onceEach(pairs: Named[]): Named[] {
  const seen: Named[] = []
  for (const p of pairs) if (!seen.some((s) => s[0] === p[0] && s[1] === p[1])) seen.push(p)
  return seen
}

/** Each identity a mission names, once per role: its planners, its lead and its plan reviewers. */
export function namedInMission(dir: MissionDir): Named[] {
  return onceEach([
    ...dir.mission.planners.map((t): Named => [t, "planner"]),
    ...(dir.mission.lead ? [[dir.mission.lead, "lead"] as Named] : []),
    ...dir.reviews.flatMap((f) => f.review.reviewers.map((t): Named => [t, "reviewer"])),
  ])
}

/** Each identity an item names, once per role: its implementers, its reviewers and the deciders of its answers. */
export function namedInItem(r: Repo, dir: ItemDir): Named[] {
  const facts = r.s.work.item(dir.item.id)?.facts
  return onceEach([
    ...dir.item.implementers.map((t): Named => [t, "implementer"]),
    ...dir.reviews.flatMap((f) => f.review.reviewers.map((t): Named => [t, "reviewer"])),
    ...(facts?.decisions ?? []).flatMap((d) => (d.answer ? [[d.answer.by, "decider"] as Named] : [])),
  ])
}

const agent = (identity: string, role: Api.Role, item: string | null): Api.Agent => ({ identity, role, item, thread: null })

// ------------------------------------------------------- plan changes

/** The record of mission `id` at `commit`, if it reads there. */
async function missionAt(r: Repo, commit: string, id: string): Promise<MissionDir | undefined> {
  const snap = await run(readAt(r.s.git, commit, { kind: "missions", id }))
  return snap.missions.get(id)
}

/** The branch name `shown` has on the remote: `<remote>/<branch>` loses its remote. */
export function localName(r: Repo, shown: string): string {
  const forge = r.s.view.config.forgeRemote
  return forge && shown.startsWith(`${forge}/`) ? shown.slice(forge.length + 1) : shown
}

function unmergedCopies<R>(l: Located<R>): BranchCopy<R>[] {
  return [...(l.branch && !l.branch.merged ? [l.branch] : []), ...l.elsewhere]
}

interface PlanChanged {
  /** The mission as the branch that makes the change holds it. */
  readonly dir: MissionDir
  readonly standing: Api.PlanStanding
}

/** The paths that differ between the commits `from` and `to`. */
function changedPaths(r: Repo, from: string, to: string): string[] {
  const out = Bun.spawnSync(["git", "-C", r.s.view.root, "diff", "--no-renames", "--name-only", "-z", from, to, "--"], { stdout: "pipe", stderr: "ignore" })
  return out.exitCode === 0 ? out.stdout.toString().split("\0").filter(Boolean) : []
}

/** Whether item `item` is of mission `id` at either commit, as Rust's `of_mission` judges it. */
async function ofMission(r: Repo, id: string, item: string, commits: readonly string[]): Promise<boolean> {
  for (const at of commits) {
    const snap = await run(readAt(r.s.git, at, { kind: "items", id: item })).catch(() => undefined)
    if (snap?.items.get(item)?.item.mission === id) return true
  }
  return false
}

/** The item of the path `path` in `.atelier/items`, if it is in one. */
const itemOf = (path: string) => (path.startsWith(".atelier/items/") ? (path.split("/")[2] ?? null) : null)

/**
 * What of mission `id`'s plan differs between `from` and `to`, as Rust's
 * `plan_diff` names it for a plan's standing: "its <section>" for each plan
 * section of mission.md, each other plan file, and, with `items`, each path
 * in the directory of an item of the mission at either commit.
 */
async function standingChanged(r: Repo, id: string, from: string, to: string, items: boolean): Promise<string[]> {
  const d = await run(planDiff(r.s, id, from, to))
  const found = [...d.sections.map((h) => `its ${h}`), ...d.files]
  if (items) for (const path of changedPaths(r, from, to)) {
    const item = itemOf(path)
    if (item && (await ofMission(r, id, item, [from, to]))) found.push(path)
  }
  return found
}

/**
 * The paths of mission `id`'s plan that differ between `from` and `to`, as
 * Rust's `plan_changed_at` gives them for a plan review: its directory less
 * its reviews, and the directory of each item of the mission at either
 * commit.
 */
async function planPathsChanged(r: Repo, id: string, from: string, to: string): Promise<string[]> {
  const dir = `.atelier/missions/${id}/`
  const found: string[] = []
  for (const path of changedPaths(r, from, to)) {
    if (path.startsWith(dir) && !path.startsWith(`${dir}reviews/`)) found.push(path)
    else {
      const item = itemOf(path)
      if (item && (await ofMission(r, id, item, [to, from]))) found.push(path)
    }
  }
  return found
}

async function desk(r: Repo, id: string, branch: string, head: string, st: CorePlanStanding, refused: string | null): Promise<Api.PlanStanding> {
  // What of the plan changed since the first review that counts.
  let changed: string[] = []
  const first = st.reviews.find((x) => x.notCounted === null)
  if (first && (await run(r.s.git.commit(first.commit)))) {
    changed = await standingChanged(r, id, first.commit, head, st.kind !== "amendment")
  }
  return {
    branch,
    amendment: st.kind === "amendment",
    round: st.round,
    reviews: st.reviews.map((x) => ({ name: x.review, reviewer: x.reviewer, verdict: x.verdict, not_counted: x.notCounted })),
    counted: st.independent,
    required: st.required,
    fixed: st.findings.filter((f) => f.answer?.startsWith("fixed in ")).length,
    declined: st.findings.flatMap((f) => (f.answer?.startsWith("declined: ") ? [{ name: f.finding, title: f.title, reason: f.answer.slice("declined: ".length) }] : [])),
    unanswered: st.findings.filter((f) => f.answer === null).map((f) => ({ name: f.finding, title: f.title })),
    changed,
    ready: st.ready && refused === null,
    ...(refused !== null ? { refused } : {}),
    head,
    go_ahead: {
      state: st.goAhead.state,
      covers: [...st.goAhead.covers],
      covering: st.goAhead.covering && { from: st.goAhead.covering.from, commit: st.goAhead.covering.commit, relayed_by: st.goAhead.covering.relayedBy, at: st.goAhead.covering.at, direction: st.goAhead.covering.direction },
    },
    requirements: st.requirements.map((c) => ({ kind: c.kind, resolver: c.resolver, decision: c.decision, message: c.message, ...(c.kind === "refused" ? { reason: c.reason } : {}) })),
  }
}

/**
 * Each unmerged change to a mission's plan, with core's standing of it; with
 * `only`, that mission's alone. A mission the branch's fork holds agreed is
 * amended (`amendment`), else proposed (`proposalStanding`). A branch that
 * removes or drops the mission is no plan change here. A change on an item's
 * branch, or a branch named for no record, is refused whatever its reviews.
 */
export async function planChanges(r: Repo, only?: string): Promise<PlanChanged[]> {
  const branches = new Map<string, string>()
  for (const l of [...r.s.view.items, ...r.s.view.missions] as Located<unknown>[]) for (const b of unmergedCopies(l)) branches.set(b.name, b.tip)
  const found: PlanChanged[] = []
  for (const [name, head] of [...branches].sort((a, b) => cmp(a[0], b[0]))) {
    const fork = (await run(r.s.git.text(["merge-base", r.s.view.baseTip, head]))).trim()
    const changed = await run(r.s.git.changedSince(r.s.view.baseTip, head, [".atelier/missions", ".atelier/items"]))
    const ids = new Set<string>()
    for (const path of changed) {
      const m = /^\.atelier\/missions\/([^/]+)\//.exec(path)
      if (m) ids.add(m[1]!)
      const it = /^\.atelier\/items\/([^/]+)\//.exec(path)?.[1]
      if (it)
        for (const at of [fork, head]) {
          const snap = await run(readAt(r.s.git, at, { kind: "items", id: it }))
          const mission = snap.items.get(it)?.item.mission
          if (mission) ids.add(mission)
        }
    }
    for (const id of [...ids].sort()) {
      if (only !== undefined && id !== only) continue
      const base = await missionAt(r, fork, id)
      const onBase = base !== undefined && base.mission.status !== "draft"
      const record = await missionAt(r, head, id)
      // While the plan is not agreed its items are part of it, as Rust's plan_diff counts them.
      const changed = await standingChanged(r, id, fork, head, !onBase)
      const agrees = !onBase && base !== undefined && record !== undefined && record.mission.status !== "draft"
      if (!changed.length && !agrees) continue
      if (!record || record.mission.status === "dropped") continue
      const refused = refusal(r, name, id, onBase)
      let st: CorePlanStanding
      if (onBase) {
        const a = await run(amendment(r.s, id, { branch: name, tip: head }))
        if (!a) continue
        st = a.standing
      } else st = proposalStanding(record, name, await run(checkGoAhead(r.s.git, record.path, record.mission.body)))
      found.push({ dir: record, standing: await desk(r, id, name, head, st, refused) })
    }
  }
  return found
}

/** Why a plan change on branch `shown` is refused wherever its reviews stand, or null. */
function refusal(r: Repo, shown: string, mission: string, agreed: boolean): string | null {
  const n = named(r.s.view.config, localName(r, shown))
  if (!n || n.kind !== "record") return null
  const instead = agreed ? "An amendment goes on a backlog branch." : "A mission is planned on its own branch or a backlog branch."
  const item = r.s.view.items.find((l) => l.id === n.id)
  if (item && (item.base || (item.branch && !item.branch.merged && item.branch.record)))
    return `It is on the branch of item ${n.id}, and an item's branch changes no plan: the merge refuses it there, whatever its reviews. ${instead}`
  if (r.s.view.missions.some((l) => l.id === n.id)) return null
  return `It is on a branch named for ${n.id}, which is no item or mission here: the merge refuses it there, whatever its reviews. ${instead}`
}

// ------------------------------------------------------------- pages

/** The documents of mission `id` at `commit`: every file in its directory but mission.md and its reviews, titled by its first `# ` heading. */
async function documents(r: Repo, commit: string, id: string): Promise<Api.Document[]> {
  const dir = `.atelier/missions/${id}`
  const out = await run(r.s.git.exec(["ls-tree", "-r", "-z", "--name-only", commit, "--", `${dir}/`]))
  if (out.code !== 0) return []
  const paths = new TextDecoder()
    .decode(out.stdout)
    .split("\0")
    .filter((p) => p && p !== `${dir}/mission.md` && !p.startsWith(`${dir}/reviews/`))
    .sort()
  const docs: Api.Document[] = []
  for (const path of paths) {
    let title = path.split("/").at(-1)!
    if (path.endsWith(".md")) {
      const text = await run(r.s.git.file(commit, path)).catch(() => undefined)
      const heading = text?.split("\n").find((l) => l.startsWith("# "))
      if (heading) title = heading.slice(2).trim()
    }
    docs.push({ path, title })
  }
  return docs
}

/** The commands that stop agreed mission `id` with the installed tracker, run in a checkout. */
function stopCommands(id: string): string[] {
  return [`atelier start --backlog stop-${id}`, `atelier drop ${id} --reason "<why>"`, `git commit -m "Drop ${id}" .atelier/missions/${id}/mission.md`, "atelier submit", "atelier merge"]
}

const planAnswers = (dir: MissionDir) =>
  (r: Repo) =>
    r.s.work.mission(dir.mission.id)?.facts.responses.map((x) => ({
      name: findingKey(x.finding),
      answer: (x.kind === "fixed" ? { kind: "fixed", commit: x.commit } : { kind: "declined", reason: x.reason }) as Api.PlanAnswer,
    })) ?? []

/** Mission `id`'s page, wherever it is read from; undefined when no record has it. */
export async function missionPage(r: Repo, id: string): Promise<Api.MissionPage | undefined> {
  const view = r.s.work.missionView(id, r.s.caller)
  const m = r.s.work.mission(id)
  if (!view || !m) return undefined
  const dir = m.dir
  const source = countedMission(m.located)?.from
  const readAtCommit = source?.tip ?? r.s.view.baseTip
  const findings = allFindings(dir.reviews)
  const answers = planAnswers(dir)(r)
  const planReviews: Api.Review[] = []
  for (const file of dir.reviews) {
    let changed: string[] | null = null
    if (await run(r.s.git.commit(file.review.commit))) {
      changed = await planPathsChanged(r, id, file.review.commit, readAtCommit)
    }
    planReviews.push(reviewRow(file, findings, [], [], answers, changed))
  }
  const changes = await planChanges(r, id)
  // A finding the planner owes an answer for the plan read here is open until it is answered by name.
  const owed = new Set(changes.filter((c) => c.standing.branch === source?.name).flatMap((c) => c.standing.unanswered.map((u) => u.name)))
  for (const f of planReviews.flatMap((x) => x.findings)) if (owed.has(f.name)) f.open = true
  const threads = namedInMission(dir).map(([t, role]) => agent(t, role, null))
  for (const e of view.items) {
    const i = r.s.work.item(e.id)
    if (i) threads.push(...namedInItem(r, i.dir).map(([t, role]) => agent(t, role, e.id)))
  }
  const row = (await missionRow(r, id))!
  const state = row.state
  return {
    commit: r.s.view.baseTip,
    mission: row,
    sections: SECTIONS.flatMap((heading) => {
      const markdown = sectionOf(dir.mission.body, 2, heading)?.trim()
      return markdown ? [{ heading, markdown }] : []
    }),
    dropped: droppedLine(dir.mission.body, "Result") ?? null,
    read_at: readAtCommit,
    pull_request: null,
    round: round(dir),
    stop_on: state === "stop_pending" ? stopOn(m.located) : null,
    // Set by the server, which knows whether it can publish a stop (server.ts, `canPublish`).
    can_stop: false,
    stop_commands: state === "open" ? stopCommands(id) : [],
    documents: await documents(r, readAtCommit, id),
    items: await itemRows(r, view.items),
    plan_reviews: planReviews,
    plan_changes: changes.map((c) => c.standing),
    threads,
    t3: T3_OFF,
    fetched: NO_FETCH,
    // Set by the server, which knows whether it can publish a go-ahead.
    can_authorize: false,
  }
}

/** Item `id`'s page; undefined when no record has it. */
export async function itemPage(r: Repo, id: string): Promise<Api.ItemPage | undefined> {
  const i = r.s.work.item(id)
  const e = r.s.work.entry(id, r.s.caller)
  if (!i || !e) return undefined
  const item = i.dir.item
  const facts = i.facts
  const terms = facts.terms()
  const discharged = facts.discharged().map((name) => {
    const t = terms.find((x) => findingKey(x.finding.name) === findingKey(name))
    return { name: findingKey(name), commit: t?.answer.kind === "fixed" ? t.answer.commit : "" }
  })
  const section = (h: string) => facts.section(h)?.trim() ?? null
  return {
    commit: r.s.view.baseTip,
    row: await itemRow(r, e),
    mission: item.mission,
    blocked_by: [...item.blockedBy],
    implementers: [...item.implementers],
    ready: item.ready && { by: item.ready.by, at: item.ready.at },
    trivial: item.trivial,
    caused_by: item.causedBy,
    created_at: item.createdAt,
    read_from: i.source === "base" ? "base" : "branch",
    body: item.body,
    goal: section("Goal"),
    scope: section("Scope"),
    report: section("Report"),
    done_when: facts.checklist().map((c) => ({ ticked: c.ticked, text: c.text })),
    decisions: facts.decisions.map((d) => ({
      item: id,
      question: d.question,
      finding: d.finding ? findingKey(d.finding) : null,
      answer: d.answer,
      outcome: d.outcome ? outcome(d.outcome) : null,
    })),
    responses: facts.responses.map((x): Api.ResponseLine =>
      x.kind === "fixed"
        ? { kind: "fixed", finding: findingKey(x.finding), commit: x.commit }
        : x.kind === "rebutted"
          ? { kind: "rebutted", finding: findingKey(x.finding), fact: x.fact }
          : { kind: "not_built", finding: findingKey(x.finding), reason: x.reason },
    ),
    reviews: i.dir.reviews.map((f) => reviewRow(f, facts.findings, facts.decisions, discharged, [], null)),
    unsettled: facts.unsettled().map((f) => findingKey(f.name)),
    threads: namedInItem(r, i.dir).map(([t, role]) => agent(t, role, null)),
    t3: T3_OFF,
    fetched: NO_FETCH,
    pull_request: null,
    // Set by the server, which knows whether it can publish an answer.
    can_answer: false,
  }
}

/** The Markdown file at `path` at `at`, a full commit ID, or at the base's tip; undefined when it is not there. */
export async function doc(r: Repo, path: string, at: string | null): Promise<Api.DocResponse | undefined> {
  const commit = at ?? r.s.view.baseTip
  if (!(await run(r.s.git.commit(commit)))) return undefined
  const kind = await run(r.s.git.exec(["cat-file", "-t", `${commit}:${path}`]))
  if (kind.code !== 0 || new TextDecoder().decode(kind.stdout).trim() !== "blob") return undefined
  const markdown = await run(r.s.git.file(commit, path))
  return markdown === undefined ? undefined : { commit, path, markdown }
}

/** What waits on the human in one repository. */
export async function inbox(r: Repo): Promise<Api.InboxRepo> {
  const needs_human: Api.NeedsHuman[] = []
  for (const g of needingHuman(r)) needs_human.push({ mission: g.mission, mission_title: g.title, items: await itemRows(r, g.entries) })
  return {
    repo: r.name,
    commit: r.s.view.baseTip,
    error: null,
    needs_human,
    proposed: (await missionRows(r)).filter((x) => x.state === "proposed"),
    fetched: NO_FETCH,
    threads: [],
  }
}

/** What is proposed in one repository: each plan proposed and each amendment, and the record changes on every other unmerged branch but a started item's own. */
export async function proposed(r: Repo): Promise<Api.ProposedRepo> {
  const changes = await planChanges(r)
  const plans: Api.ProposedPlan[] = []
  const planBranches: string[] = []
  const beside: [string, Api.ChangedRecord][] = []
  for (const m of r.s.work.missions) {
    const id = m.dir.mission.id
    const row = (await missionRow(r, id))!
    const l = m.located
    const source = countedMission(l)?.from?.name ?? null
    const agreed = l.base
    if (!agreed && source) planBranches.push(source)
    const mine = changes.filter((c) => c.dir.mission.id === id)
    const own = l.branch && !l.branch.merged && agreed ? l.branch : undefined
    if (agreed && own?.record) {
      const dropped = (d: MissionDir) => d.mission.status === "dropped"
      const amends = mine.some((c) => c.standing.branch === own.name)
      let change: Api.Change | null = null
      if (dropped(own.record) && !dropped(agreed)) change = "dropped"
      else if (!amends && !dropped(own.record)) {
        const paths = await run(r.s.git.changedSince(r.s.view.baseTip, own.tip, [`.atelier/missions/${id}`]))
        if (paths.length) change = "changed"
      }
      if (change) beside.push([own.name, { kind: "mission", id, title: own.record.mission.title, change }])
    }
    if (!mine.length && row.state === "proposed") plans.push({ mission: row, amends: false, pull_request: null, round: round(m.dir), standing: null })
    for (const c of mine)
      plans.push({ mission: (await missionRow(r, id, { dir: c.dir, branch: c.standing.branch }))!, amends: c.standing.amendment, pull_request: null, round: round(c.dir), standing: c.standing })
  }
  plans.sort((a, b) => cmp(a.mission.id, b.mission.id) || cmp(a.standing?.branch ?? "", b.standing?.branch ?? ""))
  const ownItem = (shown: string) => {
    const n = named(r.s.view.config, localName(r, shown))
    return n?.kind === "record" && r.s.view.items.some((l) => l.id === n.id && counted(l) !== undefined)
  }
  const byBranch = new Map<string, Api.ChangedRecord[]>()
  const note = (branch: string, record: Api.ChangedRecord) => {
    if (planBranches.includes(branch) || ownItem(branch)) return
    byBranch.set(branch, [...(byBranch.get(branch) ?? []), record])
  }
  const changesOf = <R>(l: Located<R>, kind: Api.HoldKind, title: (x: R) => string, isDropped: (x: R) => boolean, isProposed: boolean, from: BranchCopy<R> | undefined) => {
    if (!l.base) {
      if (!isProposed) return
      for (const b of [...(from ? [from] : []), ...l.elsewhere.filter((x) => x !== from)]) if (b.record) note(b.name, { kind, id: l.id, title: title(b.record), change: "added" })
      return
    }
    for (const b of l.elsewhere) {
      const change: Api.Change = !b.record ? "removed" : isDropped(b.record) && !isDropped(l.base) ? "dropped" : "changed"
      note(b.name, { kind, id: l.id, title: b.record ? title(b.record) : title(l.base), change })
    }
  }
  for (const l of r.s.view.items) changesOf(l, "item", (d) => d.item.title, (d) => d.item.status === "dropped", itemProposed(l), counted(l)?.from)
  for (const l of r.s.view.missions) changesOf(l, "mission", (d) => d.mission.title, (d) => d.mission.status === "dropped", missionProposed(l), countedMission(l)?.from)
  for (const [b, rec] of beside) note(b, rec)
  return {
    repo: r.name,
    commit: r.s.view.baseTip,
    error: null,
    fetched: NO_FETCH,
    plans,
    changes: [...byBranch].sort((a, b) => cmp(a[0], b[0])).map(([branch, records]) => ({ branch, pull_request: null, records })),
  }
}

/** Work in motion in one repository: each started item with its holder and reviewer, each agreed mission with a started item, and up to five items that can start. */
export async function motion(r: Repo): Promise<Api.MotionRepo> {
  const all = entries(r)
  const items: Api.MotionItem[] = []
  for (const e of all.filter((x) => STARTED.includes(x.status))) {
    const i = located(r, e.id)
    const note = fixNote(e)
    items.push({
      id: e.id,
      title: e.title,
      status: e.status,
      ...(note ? { approval_note: note } : {}),
      mission: e.mission,
      branch: (i && itemBranch(i.located)?.name) ?? null,
      holder: e.holder ? agent(e.holder, "implementer", e.id) : null,
      reviewer: e.reviewer ? agent(e.reviewer, "reviewer", e.id) : null,
      changed_at: null,
    })
  }
  items.sort((a, b) => cmp(a.mission ?? "", b.mission ?? "") || cmp(a.id, b.id))
  const missions: Api.MotionMission[] = []
  for (const m of r.s.work.missions) {
    if (r.s.work.summary(m.dir.mission.id)?.state !== "in progress") continue
    missions.push({ mission: (await missionRow(r, m.dir.mission.id))!, lead: m.dir.mission.lead ? agent(m.dir.mission.lead, "lead", null) : null })
  }
  missions.sort((a, b) => cmp(a.mission.id, b.mission.id))
  const startable = all.filter((e) => e.readiness === "startable").sort((a, b) => PRIORITY.indexOf(a.priority) - PRIORITY.indexOf(b.priority) || cmp(a.id, b.id))
  return { repo: r.name, commit: r.s.view.baseTip, error: null, fetched: NO_FETCH, items, missions, ready: await itemRows(r, startable.slice(0, 5)) }
}

const side = (identity: string, model: string | null): Api.Side => ({ identity, model, provider: null, link: null })

/** What `list --disputed` gives in one repository, with the thread on each side and the model its review records. */
export async function disputed(r: Repo): Promise<Api.DisputedRepo> {
  const d = r.s.work.disputes()
  const reviewerOf = (dir: ItemDir | MissionDir, review: string) => {
    const file = dir.reviews.find((f) => reviewKey(f.name) === review)
    const holder = file?.review.reviewers.at(-1)
    return holder ? side(holder, file!.review.model) : null
  }
  const reviewOf = (finding: string) => finding.slice(0, finding.lastIndexOf("."))
  const rebuttals: Api.RebuttalRow[] = d.rebuttals.flatMap((x) => {
    const i = r.s.work.item(x.item)
    if (!i) return []
    const holder = i.dir.item.implementers.at(-1)
    return [
      {
        item: x.item,
        mission: i.dir.item.mission,
        finding: x.finding,
        title: x.title,
        fact: x.fact,
        implementer: holder ? side(holder, null) : null,
        raised_by: reviewerOf(i.dir, reviewOf(x.finding)),
        judged: x.judged.map((j) => ({ finding: j.by, judged: j.judged.startsWith("decided ") ? `decided: ${j.judged.slice(8)}` : j.judged, reviewer: reviewerOf(i.dir, reviewOf(j.by)) })),
      },
    ]
  })
  const plans: Api.SplitRoundRow[] = d.splitPlanRounds.map((s) => ({
    mission: s.mission,
    round: s.round,
    reviews: s.reviews.map((x) => ({ name: x.review, reviewer: x.reviewer ? side(x.reviewer, x.model) : null, verdict: x.verdict as Api.Verdict })),
  }))
  const declined: Api.DeclinedRow[] = d.declined.map((x) => {
    const m = r.s.work.mission(x.mission)!
    const title = m.facts.findings.find((f) => findingKey(f.name) === x.finding)?.title ?? ""
    const planner = m.dir.mission.planners.at(-1)
    return { mission: x.mission, finding: x.finding, title, reason: x.reason, raised_by: reviewerOf(m.dir, reviewOf(x.finding)), planner: planner ? side(planner, null) : null }
  })
  return { repo: r.name, commit: r.s.view.baseTip, error: null, fetched: NO_FETCH, rebuttals, plans, declined }
}

/** Every item in no mission that is not done or dropped. */
export async function loose(r: Repo): Promise<Api.ItemRow[]> {
  return itemRows(r, entries(r).filter((e) => e.mission === null && !finished(e.status)))
}

// ------------------------------------------------- records and ties

export interface Index {
  readonly records: Api.RecordName[]
  /** By identity. */
  readonly ties: [string, Api.Tie][]
}

/** The holders of the latest round's reviews while that round is open: while none has a verdict (`anyEnds`, an item's), else while one has none (a plan's). */
function openRound(reviews: readonly ReviewFile[], anyEnds: boolean): string[] {
  if (!reviews.length) return []
  const latest = Math.max(...reviews.map((x) => x.name.round))
  const roundFiles = reviews.filter((x) => x.name.round === latest)
  const judged = (x: ReviewFile) => x.review.verdict !== null
  const open = anyEnds ? !roundFiles.some(judged) : !roundFiles.every(judged)
  return open ? roundFiles.flatMap((x) => (x.review.reviewers.at(-1) ? [x.review.reviewers.at(-1)!] : [])) : []
}

/** Every record of one repository, by the copy that counts, and each identity's ties to them. */
export function index(r: Repo): Index {
  const records: Api.RecordName[] = []
  const ties: [string, Api.Tie][] = []
  const add = (kind: Api.HoldKind, id: string, title: string, status: Api.RecordStatus, named: [string, Api.Role, boolean][]) => {
    records.push({ repo: r.name, kind, id, title, status })
    for (const [identity, role, current] of named) ties.push([identity, { repo: r.name, kind, id, title, status, role, current }])
  }
  for (const i of r.s.work.items) {
    const item = i.dir.item
    const reviewing = item.status === "in_review" ? openRound(i.dir.reviews, true) : []
    const holder = item.implementers.at(-1)
    add(
      "item",
      item.id,
      item.title,
      item.status,
      namedInItem(r, i.dir).map(([t, role]) => [t, role, role === "implementer" ? STARTED.includes(item.status) && holder === t : role === "reviewer" ? reviewing.includes(t) : false]),
    )
  }
  for (const m of r.s.work.missions) {
    const mission = m.dir.mission
    const done = finished(mission.status)
    const reviewing = openRound(m.dir.reviews, false)
    add(
      "mission",
      mission.id,
      mission.title,
      mission.status,
      namedInMission(m.dir).map(([t, role]) => [t, role, done ? false : role === "lead" || role === "planner" ? true : role === "reviewer" ? reviewing.includes(t) : false]),
    )
  }
  return { records, ties }
}

/** Every mission of one repository as the news observes it: proposed on a branch that has not merged, and agreed when the base holds it. */
export function plans(r: Repo): Seen[] {
  return r.s.work.missions.map((m) => ({ id: m.dir.mission.id, title: m.dir.mission.title, proposed: missionProposed(m.located), agreed: m.located.base !== undefined }))
}

/** What each identity holds in one repository's records. */
export function holds(r: Repo): [string, Api.Hold][] {
  return index(r).ties.map(([identity, t]) => [identity, { repo: t.repo, kind: t.kind, id: t.id, role: t.role }])
}

// ------------------------------------------------------- the sidebar

/** One repository's unfinished missions, each with the threads on it and on its items. */
export async function sideRepo(r: Repo, rows: readonly Api.MissionRow[]): Promise<Api.SideRepo> {
  const missionsOut: Api.SideMission[] = []
  for (const row of rows) {
    const state: Api.SideState | null = row.state === "proposed" ? "proposed" : row.state === "open" ? (row.in_progress ? "in_progress" : "agreed") : null
    if (!state) continue
    const m = r.s.work.mission(row.id)
    if (!m) continue
    const items = r.s.work.items.filter((i) => i.dir.item.mission === row.id).map((i) => r.s.work.entry(i.dir.item.id, r.s.caller)!)
    items.sort((a, b) => LIFECYCLE.indexOf(a.status) - LIFECYCLE.indexOf(b.status) || PRIORITY.indexOf(a.priority) - PRIORITY.indexOf(b.priority) || cmp(a.id, b.id))
    const total = row.counts.reduce((n, c) => n + c.count, 0)
    missionsOut.push({
      id: row.id,
      title: row.title,
      state,
      done: row.counts.filter((c) => c.status === "done").reduce((n, c) => n + c.count, 0),
      total,
      waiting: row.waiting.length,
      threads: namedInMission(m.dir).map(([identity, role]) => ({ identity, role })),
      items: items.map((e) => ({
        id: e.id,
        title: e.title,
        status: e.status,
        threads: namedInItem(r, r.s.work.item(e.id)!.dir)
          .filter(([, role]) => role === "implementer" || role === "reviewer")
          .map(([identity, role]) => ({ identity, role })),
      })),
    })
  }
  return { repo: r.name, missions: missionsOut }
}

// -------------------------------------------------- a mission's log

/**
 * The commits that changed mission `id`'s records and its items', oldest
 * first, as core's `history` reads them. Core reads commits, not the Rust
 * log's derived actions: an action is named by its subject's first word.
 */
export async function missionHistory(r: Repo, id: string): Promise<Api.MissionHistoryResponse | undefined> {
  if (!r.s.work.mission(id)) return undefined
  const ids = [id, ...r.s.work.items.filter((i) => i.dir.item.mission === id).map((i) => i.dir.item.id)]
  const seen = new Set<string>()
  const actions: (Api.MissionAction & { at: number })[] = []
  for (const of of ids) {
    for (const l of await run(history(r.s, of))) {
      const key = `${l.commit}\0${of}`
      if (seen.has(key)) continue
      seen.add(key)
      const word = l.subject.split(/\s+/)[0]?.toLowerCase() ?? ""
      actions.push({
        timestamp: new Date(l.time).toISOString().replace(/\.\d{3}Z$/, "Z"),
        commit: l.commit.slice(0, 12),
        id: of,
        action: word,
        thread: null,
        detail: [l.subject],
        skips: [...l.skips],
        skipped_by: l.by,
        at: Date.parse(l.time),
      })
    }
  }
  actions.sort((a, b) => a.at - b.at || cmp(a.id, b.id))
  return { commit: r.s.view.baseTip, actions: actions.map(({ at: _, ...a }) => a), passed_over: [], fetched: NO_FETCH }
}

// --------------------------------------------------------- constants

export const NO_FETCH: Api.FetchMark = { remote: null, at: null, error: null, every_seconds: 0 }

/** T3 Code's state in a response before the server joins the last poll to it. */
export const T3_OFF: Api.T3State = { reachable: false, age_seconds: null, error: null }

/**
 * The records of the repository that do not read, as one line, or null when
 * every one reads; with `id`, only that record's. Core's problems hold
 * front matter and bodies (findings, responses, decisions) that do not
 * read. Core leaves such a record
 * out of every view, so the Desk says so where the Rust service did: as the
 * repository's error in each list, and as the error of the record's page.
 */
export function problems(r: Repo, id?: string): string | null {
  const found = r.s.work.problems.filter((p) => id === undefined || p.file.includes(`/${id}/`))
  if (!found.length) return null
  return `${found.length === 1 ? "A record does not read" : `${found.length} records do not read`}: ${found.map((p) => `${p.file}: ${p.field}: ${p.message}`).join("; ")}`
}
