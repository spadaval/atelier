// Compares the TypeScript reader with a Rust `atelier` binary on one checkout.
// It compares, item by item: status, whether it is proposed, whether an open
// item can start, waits on a human or is blocked, and its holder; then, for
// every thread that holds an item or leads a mission, what `status` says it
// holds and leads. The Rust binary reads the checkout's files where the
// checkout is on a record's branch, so run this on a checkout of the base.
import { Effect } from "effect"
import { Work, openRepository, type Entry } from "../packages/core/src/index.ts"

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
const LISTED = new RegExp(`^\\s+(${ID}) \\((open|building|in review|changes requested|approved|done|dropped)(,[^)]*)?\\): `, "gm")

function listed(text: string): Map<string, { status: string; flags: string }> {
  const rows = new Map<string, { status: string; flags: string }>()
  for (const m of text.matchAll(LISTED)) rows.set(m[1]!, { status: m[2]!.replace(" ", "_"), flags: m[3] ?? "" })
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
  readonly differences: readonly string[]
}

export async function parity(dir: string, baseline: string): Promise<ParityReport> {
  const view = await Effect.runPromise(openRepository(dir))
  const work = new Work(view)
  const entries = new Map<string, Entry>(work.items.map((i) => [i.dir.item.id, work.entry(i.dir.item.id, "comparison")!]))

  const rust = new Map<string, { status: string; flags: string; proposed: boolean }>()
  for (const args of [["list"], ["list", "--done"]])
    for (const [id, row] of listed(sh([baseline, ...args], dir))) rust.set(id, { ...row, proposed: false })
  for (const [id, row] of listed(sh([baseline, "list", "--proposed"], dir))) rust.set(id, { ...row, proposed: true })

  const differences: string[] = []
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
      if (rr !== tr) say(id, "readiness", e.readiness, r.flags.trim())
    }
    const held = /held by ([^,)]+)/.exec(r.flags)?.[1]
    if (held && held !== e.holder) say(id, "holder", e.holder, held)
  }
  for (const [id, r] of rust) if (!entries.has(id)) differences.push(`${id}: only the baseline lists it (${r.status})`)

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
    differences,
  }
}
