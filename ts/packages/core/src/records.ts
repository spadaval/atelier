// Atelier's v3 records: front matter checked as strictly as the Rust reader
// (unknown fields refused), and the parts of the Markdown body that carry
// workflow facts: findings, responses, legacy decisions and the checklist.
import { Result, Schema as S } from "effect"
import { isScalar, parseDocument, visit } from "yaml"
import * as md from "./markdown.ts"

/** A record or rule that does not read, with where and why. */
export interface Problem {
  readonly file: string
  readonly field: string
  readonly message: string
}

export class RecordProblem extends Error {
  constructor(readonly problem: Problem) {
    super(`${problem.file}: ${problem.field}: ${problem.message}`)
  }
}

const Id = S.String.check(S.isPattern(/^[a-z0-9]+(-[a-z0-9]+)*$/))
const SchemaVersion = S.Literal(3)
/** A record time, kept as written. YAML may hand it over as a Date. */
const Time = S.String

export const ItemStatus = S.Literals([
  "open",
  "building",
  "in_review",
  "changes_requested",
  "approved",
  "done",
  "dropped",
])
export type ItemStatus = typeof ItemStatus.Type
export const Priority = S.Literals(["critical", "high", "medium", "low"])
export type Priority = typeof Priority.Type
export const PRIORITY_ORDER: readonly Priority[] = ["critical", "high", "medium", "low"]

const Ready = S.Struct({ by: S.String, at: Time })

const ItemFront = S.Struct({
  schema: S.Literal("atelier.item"),
  schema_version: SchemaVersion,
  id: Id,
  title: S.String,
  // `draft` and `ready` are how records from before 2026-11-22 spell `open`.
  status: S.Literals(["open", "draft", "ready", "building", "in_review", "changes_requested", "approved", "done", "dropped"]),
  // Optional in Rust's model: an omitted key reads as no mission.
  mission: S.optionalKey(S.NullOr(Id)),
  labels: S.Array(S.String),
  priority: Priority,
  blocked_by: S.Array(Id),
  implementers: S.Array(S.String),
  ready: S.optionalKey(S.NullOr(Ready)),
  trivial: S.optionalKey(S.NullOr(S.String)),
  caused_by: S.optionalKey(S.NullOr(S.String)),
  created_at: Time,
})

export const MissionStatus = S.Literals(["open", "done", "dropped", "draft"])
export type MissionStatus = typeof MissionStatus.Type

const MissionFront = S.Struct({
  schema: S.Literal("atelier.mission"),
  schema_version: SchemaVersion,
  id: Id,
  title: S.String,
  // `ready` reads as `open`; the old `draft` stays proposed wherever it is read.
  status: S.Literals(["open", "ready", "done", "dropped", "draft"]),
  labels: S.Array(S.String),
  lead: S.optionalKey(S.NullOr(S.String)),
  planners: S.optionalKey(S.Array(S.String)),
  ready: S.optionalKey(S.NullOr(Ready)),
  created_at: Time,
})

export const Verdict = S.Literals(["approve", "conditional", "changes"])
export type Verdict = typeof Verdict.Type

const ReviewFront = S.Struct({
  schema: S.Literal("atelier.review"),
  schema_version: SchemaVersion,
  round: S.Int.check(S.isGreaterThan(0)),
  commit: S.String,
  reviewers: S.Array(S.String),
  model: S.optionalKey(S.NullOr(S.String)),
  verdict: S.optionalKey(S.NullOr(Verdict)),
  created_at: Time,
})

const Config = S.Struct({
  schema_version: S.Literal(3),
  slug: S.String,
  base_branch: S.String,
  branch_prefix: S.optionalKey(S.String),
  components: S.optionalKey(S.Boolean),
  merge_check: S.optionalKey(S.Array(S.Unknown)),
  forge: S.optionalKey(
    S.Struct({
      provider: S.String,
      remote: S.String,
      ci_workflow: S.optionalKey(S.String),
    }),
  ),
})

export interface Item {
  readonly id: string
  readonly title: string
  readonly status: ItemStatus
  /** The status as the file spells it, before `draft`/`ready` read as `open`. */
  readonly writtenStatus: string
  readonly mission: string | null
  readonly labels: readonly string[]
  readonly priority: Priority
  readonly blockedBy: readonly string[]
  /** Every thread that has held the item, oldest first. The last holds it. */
  readonly implementers: readonly string[]
  /** Who readied it to start, and when: written by the Rust tool's `ready`, read and never written here. */
  readonly ready: { readonly by: string; readonly at: string } | null
  readonly trivial: string | null
  readonly causedBy: string | null
  readonly createdAt: string
  readonly body: string
}

export interface Mission {
  readonly id: string
  readonly title: string
  readonly status: MissionStatus
  readonly labels: readonly string[]
  readonly lead: string | null
  readonly planners: readonly string[]
  readonly createdAt: string
  readonly body: string
}

export interface Review {
  readonly round: number
  readonly commit: string
  readonly reviewers: readonly string[]
  readonly model: string | null
  readonly verdict: Verdict | null
  readonly createdAt: string
  readonly body: string
}

export interface ReviewName {
  readonly round: number
  readonly suffix: string
}
export interface FindingName {
  readonly review: ReviewName
  readonly number: number
}

export interface Config {
  readonly slug: string
  readonly baseBranch: string
  readonly branchPrefix: string
  readonly forgeRemote: string | null
  /** The forge's provider, `github` the only one known, when a forge is named. */
  readonly forgeProvider: string | null
  /** The CI workflow an item's merge waits for on the forge, if any. */
  readonly ciWorkflow: string | null
}

// ---------------------------------------------------------------- parsing

function split(text: string): { front: string; body: string } | undefined {
  if (!text.startsWith("---\n")) return undefined
  const rest = text.slice(4)
  const end = rest.indexOf("\n---\n")
  if (end === -1) return undefined
  return { front: rest.slice(0, end), body: rest.slice(end + 5) }
}

/** YAML values as serde reads them: a timestamp stays the text it was. */
function plain(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.map(plain)
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]))
  return value
}

/** The front matter's fields that serde reads as numbers; every other plain scalar it reads as the text written. */
const NUMBERS = new Set(["schema_version", "round"])

/**
 * Front matter as serde_yaml reads it into a record: a plain scalar YAML
 * would resolve to a number or a boolean, such as `commit: 0000…` or a
 * commit ID of digits and one `e`, stays the text written, except in a
 * numeric field.
 */
function parseFront(front: string): unknown {
  const doc = parseDocument(front, { uniqueKeys: true, prettyErrors: false })
  if (doc.errors.length) throw doc.errors[0]
  visit(doc, {
    Pair(_, pair) {
      const key = isScalar(pair.key) ? pair.key.value : undefined
      if (typeof key === "string" && NUMBERS.has(key)) {
        // serde reads these as unsigned integers, so `3.0` or `3e0` is not one: keep the text, which the schema refuses.
        const v = pair.value
        if (isScalar(v) && typeof v.value === "number" && !(v.type === "PLAIN" && v.source !== undefined && /^[0-9]+$/.test(v.source))) v.value = v.source ?? String(v.value)
        return visit.SKIP
      }
      return undefined
    },
    Scalar(_, node) {
      if (node.type === "PLAIN" && (typeof node.value === "number" || typeof node.value === "boolean") && node.source !== undefined) node.value = node.source
    },
  })
  return doc.toJS()
}

const strict = { onExcessProperty: "error" } as const

function decode<A>(schema: S.Decoder<A>, path: string, front: string): A {
  let raw: unknown
  try {
    // YAML 1.2, refusing a duplicate key as serde_yaml does: a parser that
    // keeps the last of two `status:` lines would report work that the
    // Rust reader refuses.
    raw = plain(parseFront(front))
  } catch (e) {
    throw new RecordProblem({ file: path, field: "front matter", message: errorText(e) })
  }
  const result = S.decodeUnknownResult(schema, strict)(raw)
  if (Result.isFailure(result)) {
    throw new RecordProblem({ file: path, field: "front matter", message: result.failure.message })
  }
  return result.success
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function document(path: string, text: string) {
  const parts = split(text)
  if (!parts)
    throw new RecordProblem({
      file: path,
      field: "front matter",
      message: "the file does not start with front matter between `---` lines",
    })
  return parts
}

export function parseItem(path: string, text: string): Item {
  const { front, body } = document(path, text)
  const f = decode(ItemFront, path, front)
  const status: ItemStatus = f.status === "draft" || f.status === "ready" ? "open" : f.status
  return {
    id: f.id,
    title: f.title,
    status,
    writtenStatus: f.status,
    mission: f.mission ?? null,
    labels: f.labels,
    priority: f.priority,
    blockedBy: f.blocked_by,
    implementers: f.implementers,
    ready: f.ready ? { by: f.ready.by, at: f.ready.at } : null,
    trivial: f.trivial ?? null,
    causedBy: f.caused_by ?? null,
    createdAt: f.created_at,
    body,
  }
}

export function parseMission(path: string, text: string): Mission {
  const { front, body } = document(path, text)
  const f = decode(MissionFront, path, front)
  return {
    id: f.id,
    title: f.title,
    status: f.status === "ready" ? "open" : f.status,
    labels: f.labels,
    lead: f.lead ?? null,
    planners: f.planners ?? [],
    createdAt: f.created_at,
    body,
  }
}

export function parseReview(path: string, text: string): Review {
  const { front, body } = document(path, text)
  const f = decode(ReviewFront, path, front)
  return {
    round: f.round,
    commit: f.commit,
    reviewers: f.reviewers,
    model: f.model ?? null,
    verdict: f.verdict ?? null,
    createdAt: f.created_at,
    body,
  }
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

/**
 * The source text of the value of the top-level TOML key `key`, as
 * written. Bun's TOML reader does not say whether a number was written as
 * an integer, which the Rust tool's reader requires. Each top-level pair is
 * found by stepping over comments, strings of every kind, and arrays and
 * inline tables that span lines, up to the first table header; its key, in
 * whatever spelling (bare, quoted, escaped), is decoded by Bun's reader
 * itself. Called only on text Bun's reader has already accepted.
 */
function topLevelSource(text: string, key: string): string | undefined {
  let i = 0
  const n = text.length
  // Steps over the string opening at `i`, of any of TOML's four kinds.
  const string = () => {
    const q = text[i]!
    const triple = text.startsWith(q.repeat(3), i)
    i += triple ? 3 : 1
    while (i < n) {
      if (q === '"' && text[i] === "\\") i += 2
      else if (triple ? text.startsWith(q.repeat(3), i) : text[i] === q) {
        i += triple ? 3 : 1
        // A multi-line string may end in up to two more quotes of its own.
        while (triple && text[i] === q) i++
        return
      } else i++
    }
  }
  while (i < n) {
    while (i < n && /[ \t\r\n]/.test(text[i]!)) i++
    if (i >= n || text[i] === "[") return undefined
    if (text[i] === "#") {
      while (i < n && text[i] !== "\n") i++
      continue
    }
    const keyStart = i
    while (i < n && text[i] !== "=") text[i] === '"' || text[i] === "'" ? string() : i++
    const keyText = text.slice(keyStart, i)
    i++
    while (i < n && (text[i] === " " || text[i] === "\t")) i++
    const valueStart = i
    let depth = 0
    let valueEnd = -1
    while (i < n) {
      const c = text[i]!
      if (c === '"' || c === "'") string()
      else if (c === "#") {
        if (depth === 0 && valueEnd < 0) valueEnd = i
        while (i < n && text[i] !== "\n") i++
      } else if (c === "\n" && depth === 0) break
      else {
        if (c === "[" || c === "{") depth++
        else if (c === "]" || c === "}") depth--
        i++
      }
    }
    const decoded = Bun.TOML.parse(`${keyText} = 0`) as Record<string, unknown>
    if (Object.keys(decoded).length === 1 && decoded[key] === 0) return text.slice(valueStart, valueEnd < 0 ? i : valueEnd).trim()
  }
  return undefined
}

export function parseConfig(path: string, text: string): Config {
  let raw: unknown
  try {
    raw = Bun.TOML.parse(text)
  } catch (e) {
    throw new RecordProblem({ file: path, field: "toml", message: errorText(e) })
  }
  // Bun's TOML reads `3.0` as the number 3; the Rust tool reads the version as an integer and refuses a float.
  const version = topLevelSource(text, "schema_version")
  if (version !== undefined && !/^\+?[0-9_]+$/.test(version))
    throw new RecordProblem({ file: path, field: "schema_version", message: `schema version ${version} is not 3, the only one this tool reads: write schema_version = 3` })
  const result = S.decodeUnknownResult(Config, strict)(raw)
  if (Result.isFailure(result)) throw new RecordProblem({ file: path, field: "config", message: result.failure.message })
  const c = result.success
  if (!SLUG.test(c.slug)) throw new RecordProblem({ file: path, field: "slug", message: `\`${c.slug}\` is not a slug` })
  return {
    slug: c.slug,
    baseBranch: c.base_branch,
    branchPrefix: c.branch_prefix ?? "",
    forgeRemote: c.forge?.remote ?? null,
    forgeProvider: c.forge?.provider ?? null,
    ciWorkflow: c.forge?.ci_workflow ?? null,
  }
}

// ------------------------------------------------------------- names

function positive(text: string): number | undefined {
  if (!/^[1-9][0-9]*$/.test(text)) return undefined
  return Number(text)
}

export function parseReviewName(text: string): ReviewName {
  const at = text.indexOf("-")
  const round = at > 0 ? positive(text.slice(0, at)) : undefined
  const suffix = text.slice(at + 1)
  if (at <= 0 || round === undefined || !/^[a-z0-9]+$/.test(suffix))
    throw new Error(`\`${text}\` is not a review name, <round>-<suffix> as in 2-m2bn`)
  return { round, suffix }
}

export function parseFindingName(text: string): FindingName {
  const at = text.lastIndexOf(".")
  const error = () => new Error(`\`${text}\` is not a finding name, <review>.<number> as in 2-m2bn.1`)
  if (at === -1) throw error()
  const number = positive(text.slice(at + 1))
  if (number === undefined) throw error()
  try {
    return { review: parseReviewName(text.slice(0, at)), number }
  } catch {
    throw error()
  }
}

export const reviewKey = (r: ReviewName) => `${r.round}-${r.suffix}`
export const findingKey = (f: FindingName) => `${reviewKey(f.review)}.${f.number}`
export const sameReview = (a: ReviewName, b: ReviewName) => a.round === b.round && a.suffix === b.suffix
export const sameFinding = (a: FindingName | null, b: FindingName | null) =>
  !!a && !!b && a.number === b.number && sameReview(a.review, b.review)

// ---------------------------------------------------------- findings

export type Recommendation = "fix now" | "defer" | "no action"
export type Now = "fixed" | "withdrawn" | "kept"
export type Outcome = "defer" | "no action"
export type Settlement = { readonly kind: "taken"; readonly item: string; readonly by: string } | { readonly kind: "dropped"; readonly by: string; readonly reason: string }

export interface Finding {
  readonly name: FindingName
  readonly title: string
  readonly recommendation: Recommendation
  /** On a finding carried from an earlier round, the finding it carries. */
  readonly was: FindingName | null
  readonly now: Now | null
  /** Written by the removed `decide`; read only. */
  readonly decided: Outcome | null
  readonly settlement: Settlement | null
}

const FIELD_PREFIXES = ["Recommendation: ", "Was: ", "Now: ", "Decided: ", "Response: ", "Taken: ", "Dropped by "]

function once<T>(slot: T | null, key: string, value: T): T {
  if (slot !== null) throw new Error(`it has two ${key} lines`)
  return value
}

function outcome(key: string, value: string): Outcome {
  if (value === "defer" || value === "no action") return value
  throw new Error(`\`${key}: ${value}\` is not defer or no action`)
}

function reasoned(content: string): boolean {
  const prose = content.replace(/<!--[\s\S]*?(-->|$)/g, "")
  return md.fields(prose).some((line) => {
    const t = line.trim()
    return t !== "" && !FIELD_PREFIXES.some((p) => t.startsWith(p))
  })
}

function finding(name: FindingName, title: string, content: string): Finding {
  const lines = md.fields(content)
  const first = lines[0]
  if (!first?.startsWith("Recommendation: "))
    throw new Error("its first line is not `Recommendation: fix now | defer | no action`")
  const rec = first.slice("Recommendation: ".length)
  if (rec !== "fix now" && rec !== "defer" && rec !== "no action")
    throw new Error(`\`Recommendation: ${rec}\` is not fix now, defer or no action`)
  let was: FindingName | null = null
  let now: Now | null = null
  let decided: Outcome | null = null
  let settlement: Settlement | null = null
  for (const line of lines.slice(1)) {
    if (line.startsWith("Was: ")) was = once(was, "Was", parseFindingName(line.slice(5)))
    else if (line.startsWith("Now: ")) {
      const v = line.slice(5)
      if (v !== "fixed" && v !== "withdrawn" && v !== "kept") throw new Error(`\`Now: ${v}\` is not fixed, withdrawn or kept`)
      now = once(now, "Now", v)
    } else if (line.startsWith("Decided: ")) decided = once(decided, "Decided", outcome("Decided", line.slice(9)))
    else if (line.startsWith("Taken: ")) {
      const v = line.slice(7)
      const at = v.indexOf(" by ")
      if (at === -1) throw new Error(`\`${line}\` is not \`Taken: <item> by <thread>\``)
      const item = v.slice(0, at)
      if (!SLUG.test(item)) throw new Error(`\`${item}\` is not an item ID`)
      settlement = once(settlement, "Taken or Dropped", { kind: "taken" as const, item, by: v.slice(at + 4) })
    } else if (line.startsWith("Dropped by ")) {
      const v = line.slice(11)
      const at = v.indexOf(": ")
      if (at === -1) throw new Error(`\`${line}\` is not \`Dropped by <thread>: <reason>\``)
      settlement = once(settlement, "Taken or Dropped", {
        kind: "dropped" as const,
        by: v.slice(0, at),
        reason: v.slice(at + 2),
      })
    } else if (line.startsWith("Recommendation: ")) throw new Error("it has two Recommendation lines")
  }
  if ((was !== null) !== (now !== null || decided !== null) || (now !== null && decided !== null))
    throw new Error("a carried finding has a `Was:` line and one `Now:` or `Decided:` line")
  if (now === "kept" && rec !== "fix now" && !reasoned(content))
    throw new Error("a finding carried as `Now: kept` at defer or no action says why, in a line of its own")
  return { name, title, recommendation: rec, was, now, decided, settlement }
}

/** The `## Finding <k>: <title>` sections of a review body. */
export function parseFindings(file: string, review: ReviewName, body: string): Finding[] {
  const found: Finding[] = []
  for (const { heading, content } of md.sections(body, 2)) {
    if (!heading.startsWith("Finding ")) continue
    const problem = (message: string) => new RecordProblem({ file, field: `## ${heading}`, message })
    const rest = heading.slice("Finding ".length)
    const at = rest.indexOf(": ")
    const number = at > 0 ? positive(rest.slice(0, at)) : undefined
    if (number === undefined) throw problem("a finding heading is `## Finding <k>: <title>`")
    const name = { review, number }
    if (found.some((f) => sameFinding(f.name, name))) throw problem(`finding ${number} appears twice`)
    try {
      found.push(finding(name, rest.slice(at + 2), content))
    } catch (e) {
      throw problem(errorText(e))
    }
  }
  return found
}

/** The full text of finding `number` of a review body. */
export function findingText(body: string, number: number): string | undefined {
  return md.sections(body, 2).find((s) => s.heading.startsWith(`Finding ${number}: `))?.content
}

// ---------------------------------------------------------- responses

export type Response =
  | { readonly kind: "fixed"; readonly finding: FindingName; readonly commit: string }
  | { readonly kind: "rebutted"; readonly finding: FindingName; readonly fact: string }
  | { readonly kind: "not built"; readonly finding: FindingName; readonly reason: string }

export type PlanResponse =
  | { readonly kind: "fixed"; readonly finding: FindingName; readonly commit: string }
  | { readonly kind: "declined"; readonly finding: FindingName; readonly reason: string }

const ITEM_FORMS = "`<finding>: fixed in <commit>`, `<finding>: rebutted: <fact>` or `<finding>: not built: <reason>`"
const PLAN_FORMS = "`<finding>: fixed in <commit>` or `<finding>: declined: <reason>`"

export type Read<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string }

function named(line: string, forms: string): { finding: FindingName; reply: string } {
  const form = `\`${line}\` is not ${forms}`
  const text = line.startsWith("- ") ? line.slice(2) : line
  const at = text.indexOf(": ")
  if (at === -1) throw new Error(form)
  try {
    return { finding: parseFindingName(text.slice(0, at)), reply: text.slice(at + 2) }
  } catch (e) {
    throw new Error(`${form}: ${errorText(e)}`)
  }
}

function readLine<T>(line: string, parse: (line: string) => T): Read<T> {
  try {
    return { ok: true, value: parse(line) }
  } catch (e) {
    return { ok: false, message: errorText(e) }
  }
}

function response(line: string): Response {
  const { finding, reply } = named(line, ITEM_FORMS)
  if (reply.startsWith("fixed in ")) return { kind: "fixed", finding, commit: reply.slice(9) }
  if (reply.startsWith("rebutted: ")) return { kind: "rebutted", finding, fact: reply.slice(10) }
  if (reply.startsWith("not built: ")) return { kind: "not built", finding, reason: reply.slice(11) }
  throw new Error(`\`${line}\` is not ${ITEM_FORMS}`)
}

function planResponse(line: string): PlanResponse {
  const { finding, reply } = named(line, PLAN_FORMS)
  if (reply.startsWith("fixed in ")) return { kind: "fixed", finding, commit: reply.slice(9) }
  if (reply.startsWith("declined: ")) return { kind: "declined", finding, reason: reply.slice(10) }
  throw new Error(`\`${line}\` is not ${PLAN_FORMS}`)
}

/** Each line of the item Report's `### Responses`. */
export function parseResponses(body: string): Read<Response>[] {
  const report = md.section(body, 2, "Report")
  const lines = report === undefined ? undefined : md.section(report, 3, "Responses")
  return md.fields(lines ?? "").map((l) => readLine(l, response))
}

/** Each line of a mission's `## Plan responses`. */
export function parsePlanResponses(body: string): Read<PlanResponse>[] {
  return md.fields(md.section(body, 2, "Plan responses") ?? "").map((l) => readLine(l, planResponse))
}

// ------------------------------------------------- legacy decisions

/** One entry of the Decisions section the removed `escalate` wrote. Read only. */
export interface Decision {
  readonly question: string
  readonly finding: FindingName | null
  readonly answer: { readonly by: string; readonly text: string } | null
  readonly outcome: Outcome | null
}

export function parseDecisions(file: string, body: string): Decision[] {
  const entries = md.section(body, 2, "Decisions")
  if (entries === undefined) return []
  return md.sections(entries, 3).map(({ heading, content }) => {
    try {
      let finding: FindingName | null = null
      let answer: Decision["answer"] = null
      let out: Outcome | null = null
      for (const line of md.fields(content)) {
        if (line.startsWith("Finding: ")) finding = once(finding, "Finding", parseFindingName(line.slice(9)))
        else if (line.startsWith("Answer by ")) {
          const v = line.slice(10)
          const at = v.indexOf(": ")
          if (at === -1) throw new Error(`\`${line}\` is not \`Answer by <thread>: <answer>\``)
          answer = once(answer, "Answer", { by: v.slice(0, at), text: v.slice(at + 2) })
        } else if (line.startsWith("Outcome: ")) out = once(out, "Outcome", outcome("Outcome", line.slice(9)))
      }
      if (out !== null && (finding === null || answer === null))
        throw new Error("an `Outcome:` needs a `Finding:` and an `Answer by`")
      return { question: heading, finding, answer, outcome: out }
    } catch (e) {
      throw new RecordProblem({ file, field: `Decisions: ${heading}`, message: errorText(e) })
    }
  })
}
