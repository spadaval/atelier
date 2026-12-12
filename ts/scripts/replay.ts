// Replays every recorded verdict on an item through the rule `verdict` uses
// (`judgeVerdict`), read-only. For each review with a verdict on the base, it
// reads the item as it stood just before the verdict's commit, gives the
// review back without its verdict, and checks that the rule accepts that
// verdict and sets the status the record then shows.
//
// That shows the rule accepts the historical decisions, nothing more: the
// verdict is an input, so agreement says nothing about whether the reviewer
// judged well. So each accepted replay also runs deliberate mutations,
// each of which must be refused for its own reason: the implementer as the
// reviewer, a thread that does not hold the review, the opposite verdict,
// code changed after the reviewed commit, and a review re-pointed at
// another commit.
//
//   bun scripts/replay.ts [--json] <repo>...
//
// Each repository is read from a temporary mirror (scripts/mirror.ts).
import { Effect } from "effect"
import { rmSync } from "node:fs"
import { basename } from "node:path"
import { parseArgs } from "node:util"
import { mirror } from "./mirror.ts"
import {
  type Condition,
  type ItemDir,
  type ReviewFile,
  type Verdict,
  Git,
  judgeVerdict,
  parseReview,
  readAt,
  readConfig,
  verdictCommit,
} from "../packages/core/src/index.ts"

export interface ReplayReport {
  readonly repository: string
  readonly base: string
  readonly tip: string
  readonly verdicts: number
  readonly accepted: Record<string, number>
  readonly refused: Record<string, number>
  readonly skipped: Record<string, number>
  readonly controls: Record<string, { readonly run: number; readonly refusedAsIntended: number }>
  readonly examples: readonly { readonly review: string; readonly why: string }[]
}

const reasonOf = (c: Condition) => (c.kind === "refused" ? c.reason : c.kind)

/** The controls, each a mutation and the reason it must be refused for. */
const CONTROLS: readonly { name: string; expect: string; mutate: (o: Parameters<typeof judgeVerdict>[0]) => Parameters<typeof judgeVerdict>[0] | undefined }[] = [
  {
    name: "implementer as reviewer",
    expect: "self review",
    mutate: (o) => {
      const impl = o.dir.item.implementers[0]
      if (!impl) return undefined
      const review = { ...o.drafted.review, reviewers: [impl] }
      const drafted = { ...o.drafted, review }
      return { ...o, caller: impl, drafted, committed: { ...o.committed, review: { ...o.committed.review, reviewers: [impl] } }, dir: swap(o.dir, drafted) }
    },
  },
  { name: "not the holder", expect: "not holder", mutate: (o) => ({ ...o, caller: "replay-control-thread" }) },
  // Approve where changes were asked, or a conditional approval made plain:
  // an open finding refuses it. Changes where an approval had none open.
  { name: "opposite verdict", expect: "open finding", mutate: (o) => (o.verdict === "approve" ? undefined : { ...o, verdict: "approve" }) },
  { name: "changes with nothing open", expect: "no open finding", mutate: (o) => (o.verdict === "approve" ? { ...o, verdict: "changes" } : undefined) },
  { name: "code changed after review", expect: "stale", mutate: (o) => ({ ...o, moved: ["replay-control/changed.txt"] }) },
  {
    name: "re-pointed review",
    expect: "invalid review",
    mutate: (o) => {
      const drafted = { ...o.drafted, review: { ...o.drafted.review, commit: "0".repeat(40) } }
      return { ...o, drafted, dir: swap(o.dir, drafted) }
    },
  },
]

function swap(dir: ItemDir, file: ReviewFile): ItemDir {
  return { ...dir, reviews: [...dir.reviews.filter((r) => r.path !== file.path), file].sort((a, b) => a.name.round - b.name.round || (a.name.suffix < b.name.suffix ? -1 : 1)) }
}

const bump = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1)

export function replay(repo: string, name = basename(repo)): Effect.Effect<ReplayReport, unknown> {
  return Effect.gen(function* () {
    const git = new Git(repo)
    const head = (yield* git.commit("HEAD"))!
    const config = yield* readConfig(git, head)
    const tip = (yield* git.commit(`refs/heads/${config.baseBranch}`)) ?? head
    const snapshot = yield* readAt(git, tip)
    const accepted: Record<string, number> = {}
    const refused: Record<string, number> = {}
    const skipped: Record<string, number> = {}
    const controls: Record<string, { run: number; refusedAsIntended: number }> = Object.fromEntries(CONTROLS.map((c) => [c.name, { run: 0, refusedAsIntended: 0 }]))
    const examples: { review: string; why: string }[] = []
    let verdicts = 0
    for (const dir of snapshot.items.values()) {
      for (const file of dir.reviews) {
        const v = file.review.verdict
        if (!v) continue
        verdicts++
        const at = yield* verdictCommit(git, tip, file.path)
        if (!at) {
          bump(skipped, "no verdict commit in the base's history")
          continue
        }
        const parent = (yield* git.commit(`${at}^1`)) ?? null
        const after = (yield* readAt(git, at, { kind: "items", id: dir.item.id })).items.get(dir.item.id)
        const before = parent ? (yield* readAt(git, parent, { kind: "items", id: dir.item.id })).items.get(dir.item.id) : undefined
        if (!before || !after) {
          bump(skipped, "the item does not read before or at the verdict")
          continue
        }
        const text = (yield* git.show(at, file.path))!
        const withoutVerdict = text.replace(/^verdict: (approve|conditional|changes)\s*$/m, "verdict: null")
        const drafted: ReviewFile = { path: file.path, name: file.name, review: parseReview(file.path, withoutVerdict) }
        // What `review` committed, where it did; else the file as drafted.
        const opened = before.reviews.find((r) => r.path === file.path)
        const committed: ReviewFile = opened && opened.review.verdict === null ? { ...opened, review: { ...opened.review, reviewers: drafted.review.reviewers } } : drafted
        const input = {
          dir: swap(before, drafted),
          drafted,
          committed,
          caller: drafted.review.reviewers.at(-1) ?? "",
          verdict: v as Verdict,
          moved: [] as string[],
        }
        let judged
        try {
          judged = judgeVerdict(input)
        } catch (e) {
          bump(skipped, `findings do not read: ${(e as Error).message.split("\n")[0]}`)
          continue
        }
        const name = `${dir.item.id}/${file.name.round}-${file.name.suffix}`
        if (!judged.status) {
          const why = [...new Set(judged.conditions.map(reasonOf))].join(", ")
          bump(refused, why)
          if (examples.length < 12) examples.push({ review: name, why: judged.conditions.map((c) => c.message).join("; ") })
          continue
        }
        if (judged.status !== after.item.status) {
          bump(refused, `status ${judged.status} where the record shows ${after.item.status}`)
          if (examples.length < 12) examples.push({ review: name, why: `the rule sets ${judged.status}; the record at ${at.slice(0, 12)} shows ${after.item.status}` })
          continue
        }
        bump(accepted, v)
        for (const c of CONTROLS) {
          const mutated = c.mutate(input)
          if (!mutated) continue
          controls[c.name]!.run++
          const r = judgeVerdict(mutated)
          const reasons: string[] = r.conditions.map(reasonOf)
          const intended = reasons.includes(c.expect)
          if (!r.status && intended) controls[c.name]!.refusedAsIntended++
          else if (examples.length < 12) examples.push({ review: name, why: `control "${c.name}" was ${r.status ? "accepted" : `refused for ${reasons.join(", ")}`}` })
        }
      }
    }
    return { repository: name, base: config.baseBranch, tip, verdicts, accepted, refused, skipped, controls, examples }
  })
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({ args: Bun.argv.slice(2), allowPositionals: true, options: { json: { type: "boolean", default: false } } })
  let failed = false
  for (const repo of positionals) {
    // Read from a temporary copy, never the source checkout.
    const copy = mirror(repo)
    const report = await Effect.runPromise(replay(copy.dir, basename(repo))).finally(() => rmSync(copy.dir, { recursive: true, force: true }))
    console.log(JSON.stringify(report, null, values.json ? 0 : 2))
    for (const c of Object.values(report.controls)) if (c.refusedAsIntended !== c.run) failed = true
  }
  process.exitCode = failed ? 1 : 0
}
