// Compares the TypeScript reader with a Rust `atelier` binary on one checkout.
// It compares, item by item: status, whether it is proposed, whether an open
// item can start, waits on a human or is blocked, its holder, its labels, each
// blocker that is not done with that blocker's status, and whether it waits on
// a human wherever Rust's output says (an open item's line, a started item's
// label heading); then, for
// every thread that holds an item or leads a mission, what `status` says it
// holds and leads. It also checks next actions: where the reader recommends
// `start` with nothing unmet the baseline must say the item can start, and no
// item is recommended with nothing unmet in a case its operation refuses (an
// item proposed on another branch, one whose mission is not agreed, one that
// waits on a person, a submit with no checklist line). A difference the
// TypeScript reader makes on purpose is listed under `intended`, with why.
// The Rust binary reads the checkout's files where the checkout is on a
// record's branch, so run this on a checkout of the base.
import { Effect } from "effect"
import { Work, openRepository, type Entry, waitsOnHuman } from "../packages/core/src/index.ts"

const IDENTITY = ["T3CODE_THREAD_ID", "CLAUDE_CODE_SESSION_ID", "CODEX_SESSION_ID", "CODEX_THREAD_ID", "GROK_SESSION_ID"]
const STARTED = ["building", "in_review", "changes_requested", "approved"]

function env(thread?: string) {
  const e: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !IDENTITY.includes(k)) e[k] = v
  if (thread) e.T3CODE_THREAD_ID = thread
  return e
}

export function sh(cmd: string[], cwd: string, thread?: string): string {
  const p = Bun.spawnSync(cmd, { cwd, env: env(thread), stdout: "pipe", stderr: "pipe" })
  if (!p.success) throw new Error(`${cmd.join(" ")}: ${p.stderr.toString()}`)
  return p.stdout.toString()
}

const ID = "[a-z0-9]+(?:-[a-z0-9]+)+"
const STATUS = "open|building|in review|changes requested|approved|done|dropped"
const LISTED = new RegExp(`^\\s+(${ID}) \\((${STATUS})(,[^)]*)?\\): `)
const HEADING = /^ {2}(?:No label|Labelled (.+)):$/
const BLOCKER = new RegExp(`(${ID}), which is (${STATUS}|not found)`, "g")

export interface Listed {
  readonly status: string
  readonly flags: string
  /** The labels of the heading it is listed under. */
  readonly labels: readonly string[]
  /** Its blockers that are not done, each with its status, or null where not found: Rust's `blocked by` names no done blocker. */
  readonly blockers: readonly { readonly id: string; readonly status: string | null }[]
}

/** The items of `list` output, each with the facts its line and its label heading carry. */
export function listed(text: string): Map<string, Listed> {
  const rows = new Map<string, Listed>()
  let labels: readonly string[] = []
  for (const line of text.split("\n")) {
    const h = HEADING.exec(line)
    if (h) {
      labels = h[1] ? h[1].split(", ") : []
      continue
    }
    if (!line.startsWith("  ")) labels = []
    const m = LISTED.exec(line)
    if (!m) continue
    const flags = m[3] ?? ""
    const blockers = [...flags.matchAll(BLOCKER)].map((b) => ({ id: b[1]!, status: b[2] === "not found" ? null : b[2]!.replace(" ", "_") }))
    rows.set(m[1]!, { status: m[2]!.replace(" ", "_"), flags, labels, blockers })
  }
  return rows
}

/** IDs under a heading of `status` output, up to the next unindented line. */
function block(text: string, heading: RegExp): string[] {
  const lines = text.split("\n")
  const at = lines.findIndex((l) => heading.test(l))
  if (at === -1) return []
  const out: string[] = []
  for (const l of lines.slice(at + 1)) {
    if (!l.startsWith("  ")) break
    const m = new RegExp(`^  (${ID}) \\(`).exec(l)
    if (m) out.push(m[1]!)
  }
  return out
}

export interface ParityReport {
  readonly baseline: string
  readonly baseTip: string
  readonly items: number
  readonly proposed: number
  readonly started: number
  readonly open: number
  readonly missions: number
  readonly reviews: number
  readonly problems: number
  readonly statusesCompared: number
  /** Blockers that are not done compared by identity and status, summed over every item. */
  readonly blockersCompared: number
  /** Items whose waiting on a human was compared: open ones by their line, started ones by their label heading. */
  readonly waitsCompared: number
  /** Next actions checked: one per item for a reader holding nothing, and one per started item for its holder. */
  readonly nextChecked: number
  readonly differences: readonly string[]
  /** Differences from the baseline the TypeScript reader makes on purpose, each with why. */
  readonly intended: readonly { readonly id: string; readonly what: string; readonly why: string }[]
}

/** The condition of an open item whose mission reads open but is not agreed on the base (a draft there), if it has one. */
function unagreedOpen(e: Entry) {
  const c = e.next?.unmet.find((x) => x.kind === "mission not open" && !x.agreed && x.status === "open")
  return c?.kind === "mission not open" ? c : undefined
}

/**
 * The record-dependent cases each operation refuses, read from the record
 * itself and not from `unmet`: where the model recommends an action with
 * nothing unmet in one of them, for a reader holding nothing (`e`) or for a
 * started item's holder, it contradicts the operation.
 */
export function contradictions(work: Work, id: string, e: Entry): { checked: number; found: string[] } {
  const i = work.item(id)!
  const holder = e.holder && STARTED.includes(e.status) ? work.entry(id, e.holder)! : undefined
  const found: string[] = []
  let checked = 0
  for (const x of [e, ...(holder ? [holder] : [])]) {
    checked++
    if (x.next === null || x.next.unmet.length) continue
    const mission = i.dir.item.mission ? work.missionFact(i.dir.item.mission) : null
    const action = x.next.action
    const refusedBecause =
      action === "start" && x.proposed
        ? `it is proposed on ${x.source}`
        : (action === "start" || action === "take over") && waitsOnHuman(i.dir.item)
          ? "it waits on a person's decision (needs-human)"
          : action === "start" && mission && (!mission.agreed || mission.status !== "open")
            ? `its mission ${mission.id} is not agreed and open`
            : action === "submit" && !i.facts.checklist().length
              ? "its checklist has no line"
              : null
    if (refusedBecause) found.push(`${id} next for ${x === e ? "a reader" : "its holder"}: ${x.next.command} with nothing unmet, but ${refusedBecause}`)
  }
  return { checked, found }
}

export async function parity(dir: string, baseline: string): Promise<ParityReport> {
  const view = await Effect.runPromise(openRepository(dir))
  const work = new Work(view)
  const entries = new Map<string, Entry>(work.items.map((i) => [i.dir.item.id, work.entry(i.dir.item.id, "comparison")!]))

  const rust = new Map<string, Listed & { proposed: boolean }>()
  for (const args of [["list"], ["list", "--done"]])
    for (const [id, row] of listed(sh([baseline, ...args], dir))) rust.set(id, { ...row, proposed: false })
  for (const [id, row] of listed(sh([baseline, "list", "--proposed"], dir))) rust.set(id, { ...row, proposed: true })

  const differences: string[] = []
  let blockersCompared = 0
  let waitsCompared = 0
  const say = (id: string, what: string, ts: unknown, rs: unknown) =>
    differences.push(`${id} ${what}: next ${JSON.stringify(ts)}, baseline ${JSON.stringify(rs)}`)
  for (const [id, e] of entries) {
    const r = rust.get(id)
    if (!r) {
      differences.push(`${id}: only the TypeScript reader lists it (${e.status}${e.proposed ? ", proposed" : ""})`)
      continue
    }
    if (r.status !== e.status) say(id, "status", e.status, r.status)
    if (r.proposed !== e.proposed) say(id, "proposed", e.proposed, r.proposed)
    if (e.status === "open" && !e.proposed) {
      const rr = r.flags.includes("can start now")
        ? "startable"
        : r.flags.includes("waits on a human")
          ? "needs human"
          : r.flags.includes("blocked by")
            ? "blocked"
            : "other"
      const known = ["startable", "needs human", "blocked"]
      const tr = known.includes(e.readiness ?? "") ? e.readiness : "other"
      // An item of a mission agreed only on its branch: the next check below lists it as intended.
      if (rr !== tr && !(rr === "startable" && unagreedOpen(e))) say(id, "readiness", e.readiness, r.flags.trim())
    }
    const held = /held by ([^,)]+)/.exec(r.flags)?.[1]
    if (held && held !== e.holder) say(id, "holder", e.holder, held)
    // Every listed line names the blockers that are not done, with each one's status.
    const tsBlockers = e.blockers.filter((b) => b.status !== "done").map((b) => `${b.id} ${b.status ?? "not found"}`).sort()
    const rsBlockers = r.blockers.map((b) => `${b.id} ${b.status ?? "not found"}`).sort()
    blockersCompared += Math.max(tsBlockers.length, rsBlockers.length)
    if (tsBlockers.join() !== rsBlockers.join()) say(id, "blockers", tsBlockers, rsBlockers)
    // Whether it waits on a human: Rust says so on an open item's line, and
    // for a started item its label heading carries the label it reads. A
    // finished item waits on nobody in the reader, and Rust says nothing of it.
    if (e.status === "open") {
      const rsWaits = r.flags.includes("waits on a human")
      waitsCompared++
      if (rsWaits !== e.waitsOnHuman) say(id, "waits on a human", e.waitsOnHuman, rsWaits)
    } else if (STARTED.includes(e.status)) {
      const rsWaits = r.labels.includes("needs-human")
      waitsCompared++
      if (rsWaits !== e.waitsOnHuman) say(id, "waits on a human (label)", e.waitsOnHuman, rsWaits)
    }
    const tsLabels = [...e.labels].sort()
    if (tsLabels.join() !== [...r.labels].join()) say(id, "labels", tsLabels, r.labels)
  }
  for (const [id, r] of rust) if (!entries.has(id)) differences.push(`${id}: only the baseline lists it (${r.status})`)

  // Next actions, for a reader holding nothing and for each started item's holder.
  const intended: { id: string; what: string; why: string }[] = []
  let nextChecked = 0
  for (const i of work.items) {
    const id = i.dir.item.id
    const e = entries.get(id)!
    const checked = contradictions(work, id, e)
    nextChecked += checked.checked
    differences.push(...checked.found)
    const r = rust.get(id)
    if (!r || e.status !== "open") continue
    const tsStarts = e.next?.action === "start" && e.next.unmet.length === 0
    const rsStarts = r.flags.includes("can start now")
    if (tsStarts === rsStarts) continue
    const unagreed = unagreedOpen(e)
    if (!tsStarts && rsStarts && unagreed)
      intended.push({
        id,
        what: `next: start once its mission ${unagreed.id} is agreed; baseline: can start now`,
        why: `${unagreed.id} is a draft on the base and open only on its unmerged branch: Rust lists the item as startable while its own start refuses it; the reader reads agreement from the base, as start does (atelier-uct9)`,
      })
    else say(id, "next", e.next ? `${e.next.action}${e.next.unmet.length ? ` once ${e.next.unmet.length} condition(s) hold` : ""}` : null, r.flags.trim())
  }

  const threads = new Set<string>()
  for (const e of entries.values()) if (e.holder && STARTED.includes(e.status) && !e.proposed) threads.add(e.holder)
  for (const m of work.missions) if (m.dir.mission.lead && m.dir.mission.status === "open") threads.add(m.dir.mission.lead)
  let statuses = 0
  for (const thread of threads) {
    if (thread.includes(": ") || /[\r\n]/.test(thread)) continue
    const text = sh([baseline, "status"], dir, thread)
    statuses++
    const o = work.orient(thread)
    const rsHeld = block(text, /^You hold:/).sort()
    const tsHeld = o.held.map((e) => e.id).sort()
    if (rsHeld.join() !== tsHeld.join()) differences.push(`status for ${thread}: holds ${JSON.stringify(tsHeld)}, baseline ${JSON.stringify(rsHeld)}`)
    const rsLed = [...text.matchAll(/^You lead mission ([a-z0-9-]+):/gm)].map((m) => m[1]!).sort()
    const tsLed = o.led.map((v) => v.mission.id).sort()
    if (rsLed.join() !== tsLed.join()) differences.push(`status for ${thread}: leads ${JSON.stringify(tsLed)}, baseline ${JSON.stringify(rsLed)}`)
  }

  const count = (f: (e: Entry) => boolean) => [...entries.values()].filter(f).length
  return {
    baseline: sh([baseline, "--version"], dir).trim(),
    baseTip: view.baseTip,
    items: entries.size,
    proposed: count((e) => e.proposed),
    started: count((e) => STARTED.includes(e.status)),
    open: count((e) => e.status === "open" && !e.proposed),
    missions: work.missions.length,
    reviews: work.items.reduce((n, i) => n + i.dir.reviews.length, 0),
    problems: work.problems.length,
    statusesCompared: statuses,
    blockersCompared,
    waitsCompared,
    nextChecked,
    differences,
    intended,
  }
}
