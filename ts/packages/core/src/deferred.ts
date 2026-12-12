// Settling a deferred finding of a done item: `new --from <item>/<finding>`
// takes it into a new open item, and `drop <item>/<finding>` drops it, each
// once, on any branch that will merge. The settlement is a line under the
// finding in its review file, `Taken: <item> by <thread>` or
// `Dropped by <thread>: <reason>`, right after its Recommendation line, as
// Rust writes it. Ported from `settle` in crates/atelier-cli/src/plan.rs
// and `settle_refusals` in crates/atelier-core/src/actions.rs.
import { Effect } from "effect"
import type { Claim } from "./commit.ts"
import { refusal } from "./actions.ts"
import * as edit from "./edit.ts"
import { isDeferred } from "./findings.ts"
import { type Done, type NewItem, type OnBranch, type OperationError, type Session, Refused, itemPath, merging, newId, refuse, write } from "./lifecycle.ts"
import * as md from "./markdown.ts"
import { readAt } from "./repository.ts"
import { type Finding, type FindingName, type Settlement, findingKey, findingText, parseFindingName, parseFindings, parseReview, reviewKey, sameFinding } from "./records.ts"

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

const settledWords = (x: Settlement) => (x.kind === "taken" ? `taken into ${x.item} by ${x.by}` : `dropped by ${x.by}: ${x.reason}`)

/**
 * The deferred finding `name` (`<item>/<finding>`) of a done item, as the
 * branch `branch` would settle it: refused unless the item is done, the
 * finding is one of its reviews', deferred, and settled nowhere yet, on the
 * base, on that branch or on any other unmerged branch.
 */
function locate(s: Session, action: string, name: string, branch: string) {
  return Effect.gen(function* () {
    const at = name.indexOf("/")
    const id = at > 0 ? name.slice(0, at) : ""
    const parsed = at > 0 && SLUG.test(id) ? yield* Effect.try({ try: () => parseFindingName(name.slice(at + 1)), catch: () => undefined }).pipe(Effect.orElseSucceed(() => undefined)) : undefined
    if (!parsed) return yield* refuse(action, refusal("invalid input", "planner", `\`${name}\` is not a finding's name, <item>/<round>-<review>.<number>, as status lists a done item's deferred findings`))
    const i = s.work.item(id)
    if (!i) return yield* refuse(action, refusal("not found", "planner", `no item ${id} on the base or any branch this clone has`))
    if (i.dir.item.status !== "done") return yield* refuse(action, refusal("wrong status", "planner", `${id} is ${i.dir.item.status.replace("_", " ")}: a deferred finding is settled once its item is done`))
    const finding = i.facts.findings.find((f) => sameFinding(f.name, parsed))
    if (!finding) return yield* refuse(action, refusal("not found", "planner", `${id} has no finding ${findingKey(parsed)}`))
    if (finding.settlement) return yield* refuse(action, refusal("settled", "planner", `${name} is already ${settledWords(finding.settlement)}`))
    if (!isDeferred(finding, i.facts.findings, i.facts.decisions))
      return yield* refuse(action, refusal("not deferred", "planner", `${name} is not deferred, by its recommendation or a later decision, so there is nothing to settle`))
    // Once: a settlement on any unmerged branch, the one written on included, counts too.
    // A diverged branch counts with both copies, local and remote-tracking.
    for (const c of i.located.elsewhere) {
      const copies = [c.record, ...(c.other ? [(yield* readAt(s.git, c.other, { kind: "items", id })).items.get(id)] : [])]
      for (const copy of copies) {
        const other = settledIn(copy?.reviews.flatMap((r) => safeFindings(r.path, r.name, r.review.body)) ?? [], parsed)
        if (other) return yield* refuse(action, refusal("settled", "planner", `${name} is already ${settledWords(other)} on ${c.name}${copy === c.record ? "" : "'s other copy"}, which has not merged`))
      }
    }
    const claim = yield* settlementClaim(s, action, id, parsed)
    const on = yield* merging(s, action, branch)
    const path = `.atelier/items/${id}/reviews/${reviewKey(parsed.review)}.md`
    const text = yield* s.git.show(on.tip, path)
    if (text === undefined)
      return yield* refuse(action, refusal("branch", "planner", `${on.branch} does not have ${path}: it left the base before ${id}'s review landed, so merge the base into it first`))
    return { id, finding, name: parsed, on, path, text, claim }
  })
}

/**
 * The claim a settlement of finding `name` of item `id` makes: the ref
 * `refs/atelier/settlements/<item>/<finding>`, moved to the settling commit
 * in the same update as its branch. Two threads that read the finding
 * unsettled and settle it on different branches cannot both win, since
 * the second finds the ref moved. A claim whose commit no branch holds any
 * more, as when its branch was deleted unmerged, is stale and is replaced.
 */
function settlementClaim(s: Session, action: string, id: string, name: FindingName) {
  return Effect.gen(function* () {
    const key = `${id}/${findingKey(name)}`
    const ref = `refs/atelier/settlements/${key}`
    const at = (yield* s.git.commit(ref)) ?? null
    const taken = `another thread settled ${key} at the same time, on another branch: run status again to see where`
    if (at && (yield* s.git.text(["for-each-ref", "--count=1", `--contains=${at}`, "refs/heads/", "refs/remotes/"])).trim())
      return yield* refuse(action, refusal("settled", "planner", `${key} is already settled by commit ${at.slice(0, 12)}, which a branch holds: run status again to see where`))
    return { ref, expected: at, taken } satisfies Claim
  })
}

function safeFindings(path: string, review: { round: number; suffix: string }, body: string): Finding[] {
  try {
    return parseFindings(path, review, body)
  } catch {
    return []
  }
}

const settledIn = (findings: readonly Finding[], name: FindingName) => findings.find((f) => sameFinding(f.name, name))?.settlement ?? null

/** `body`, a review's, with `line` right after finding `number`'s Recommendation line, which is outside any fence. */
export function settleLine(body: string, number: number, line: string): string | undefined {
  const sec = md.sections(body, 2).find((x) => x.heading.startsWith(`Finding ${number}: `))
  if (!sec) return undefined
  const first = md.unfencedLines(sec.content).find((l) => l.text.trim() !== "")
  if (!first) return undefined
  const at = sec.start + first.start + first.text.length
  return `${body.slice(0, at)}\n${line}${body.slice(at)}`
}

function settled(action: string, l: { name: FindingName; path: string; text: string }, line: string) {
  return Effect.gen(function* () {
    const updated = settleLine(edit.bodyOf(l.text), l.name.number, line)
    if (updated === undefined) return yield* refuse(action, refusal("not found", "planner", `${l.path} has no finding ${l.name.number}`))
    const text = edit.editBody(l.text, () => updated)
    // Read back as the reader reads a review, before anything is written.
    yield* Effect.try({ try: () => parseFindings(l.path, l.name.review, parseReview(l.path, text).body), catch: (e) => new Refused(action, [refusal("invalid input", "planner", (e as Error).message)]) })
    return text
  })
}

/**
 * The finding an item was taken from, as `takeFinding` writes it: the
 * first line of its Goal. Null for any other item, including one that
 * quotes that line later, in a code example or in another section.
 */
export function takenFrom(itemText: string): { readonly finding: string; readonly review: string } | null {
  const goal = md.sections(edit.bodyOf(itemText), 2).find((x) => x.heading === "Goal")
  const first = goal?.content.split("\n").find((l) => l.trim() !== "")
  const m = first ? /^Taken from deferred finding ([^\s,]+), in (\S+):$/.exec(first) : null
  return m ? { finding: m[1]!, review: m[2]! } : null
}

/**
 * `new --from <item>/<finding>`: a new open item made from a deferred
 * finding of a done item, and the finding marked taken into it, in one
 * commit on a branch that will merge. Its Goal names the finding and its
 * review file and quotes the finding as written.
 */
export function takeFinding(s: Session, name: string, o: NewItem): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "new --from"
    if (!o.title.trim() || /[\n\r]/.test(o.title)) return yield* refuse(action, refusal("invalid input", "planner", "an item's title is one line of text"))
    const branch = o.branch ?? s.checkout.branch
    // `merging` refuses the base and every branch that will not merge.
    if (!branch) return yield* refuse(action, refusal("branch", "planner", "this checkout has no branch: name a branch that will merge with --branch (a mission's, an item's or a backlog branch)"))
    const mission = o.mission ?? null
    if (mission && !s.work.mission(mission)) return yield* refuse(action, refusal("not found", "planner", `no mission ${mission} on the base or any branch this clone has`))
    for (const b of o.blockedBy ?? []) if (!s.work.item(b)) return yield* refuse(action, refusal("not found", "planner", `no item ${b}, which it would be blocked by`))
    const l = yield* locate(s, action, name, branch)
    const id = yield* newId(s)
    const review = yield* settled(action, l, `Taken: ${id} by ${s.caller}`)
    const quoted = `Finding ${l.name.number}: ${l.finding.title}\n${(findingText(edit.bodyOf(l.text), l.name.number) ?? "").trim()}`
      .trimEnd()
      .split("\n")
      .map((x) => (x.trim() ? `> ${x}` : ">"))
      .join("\n")
    const body = edit.ITEM_BODY.replace("## Goal\n", `## Goal\n\nTaken from deferred finding ${name}, in ${l.path}:\n\n${quoted}\n`)
    const text = edit.newItemText({ id, title: o.title.trim(), mission, status: "open", implementers: [], blockedBy: o.blockedBy, priority: o.priority, createdAt: s.now(), body })
    const written = yield* write(s, l.on as OnBranch, [{ path: itemPath(id), text }, { path: l.path, text: review }], `Take finding ${name} into ${id}`, [l.claim])
    return { action, id, written, said: `Filed ${id} from ${name} on ${l.on.branch}, and marked the finding taken. Both reach the base with that branch's merge.` }
  })
}

/** `drop <item>/<finding>`: marks a deferred finding of a done item dropped, with the reason, on a branch that will merge. */
export function dropFinding(s: Session, name: string, reason: string, branch: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "drop"
    const l = yield* locate(s, action, name, branch)
    const review = yield* settled(action, l, `Dropped by ${s.caller}: ${reason.trim()}`)
    const written = yield* write(s, l.on as OnBranch, [{ path: l.path, text: review }], `Drop finding ${name}`, [l.claim])
    return { action, id: name, written, said: `Dropped finding ${name} on ${l.on.branch}: ${reason.trim()}. It counts once that branch lands.` }
  })
}
