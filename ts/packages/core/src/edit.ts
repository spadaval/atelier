// Writing records: new ones from templates, and changes to existing ones
// that keep every field and line the change does not touch. Front matter is
// edited as a YAML document, so a field this reader does not model, such as
// an old `ready:` go-ahead, survives a rewrite. Every text written here is
// read back by the strict reader before a commit takes it (`commit.ts`).
import { parseDocument, stringify } from "yaml"
import * as md from "./markdown.ts"
import { type FindingName, findingKey, sameFinding } from "./records.ts"

/** The body of a new item: its sections, empty, as the Rust `new` writes them. */
export const ITEM_BODY = "\n## Goal\n\n## Ready for review\n\n## Scope\n"
/** The body of a new mission's plan. */
export const MISSION_BODY = "\n## Why\n\n## Outcome\n\n## Success criteria\n\n## Scope\n\n## Authority\n\n## Result\n"

const YAML_OPTIONS = { lineWidth: 0, indentSeq: false, nullStr: "null" } as const

function splitFront(text: string): { front: string; body: string } {
  if (!text.startsWith("---\n")) throw new Error("the record does not start with front matter")
  const end = text.indexOf("\n---\n", 4)
  if (end === -1) throw new Error("the record's front matter is not closed")
  return { front: text.slice(4, end + 1), body: text.slice(end + 5) }
}

function join(front: string, body: string): string {
  return md.normalizeMarkdown(`---\n${front.endsWith("\n") ? front : front + "\n"}---\n${body}`)
}

/** `text` with each front-matter field of `fields` set, in place where it exists. */
export function setFront(text: string, fields: Readonly<Record<string, unknown>>): string {
  const { front, body } = splitFront(text)
  const doc = parseDocument(front, { uniqueKeys: true })
  for (const [key, value] of Object.entries(fields)) doc.set(key, value)
  return join(doc.toString(YAML_OPTIONS), body)
}

/** A front-matter field's value as written. */
export function getFront(text: string, key: string): unknown {
  const doc = parseDocument(splitFront(text).front, { uniqueKeys: true })
  return doc.toJS()[key]
}

/** `text` with its body replaced by what `edit` makes of it. */
export function editBody(text: string, edit: (body: string) => string): string {
  const { front, body } = splitFront(text)
  return join(front, edit(body))
}

export function bodyOf(text: string): string {
  return splitFront(text).body
}

function render(fields: Readonly<Record<string, unknown>>, body: string): string {
  return join(stringify(fields, YAML_OPTIONS), body)
}

export function newItemText(o: { id: string; title: string; mission: string | null; status: string; implementers: readonly string[]; blockedBy?: readonly string[]; priority?: string; labels?: readonly string[]; createdAt: string; body?: string }): string {
  return render(
    {
      schema: "atelier.item",
      schema_version: 3,
      id: o.id,
      title: o.title,
      status: o.status,
      mission: o.mission,
      labels: [...(o.labels ?? [])],
      priority: o.priority ?? "medium",
      blocked_by: [...(o.blockedBy ?? [])],
      implementers: [...o.implementers],
      ready: null,
      trivial: null,
      caused_by: null,
      created_at: o.createdAt,
    },
    o.body ?? ITEM_BODY,
  )
}

export function newMissionText(o: { id: string; title: string; planner: string; createdAt: string; body?: string }): string {
  return render(
    {
      schema: "atelier.mission",
      schema_version: 3,
      id: o.id,
      title: o.title,
      status: "open",
      labels: [],
      lead: null,
      planners: [o.planner],
      ready: null,
      created_at: o.createdAt,
    },
    o.body ?? MISSION_BODY,
  )
}

export function newReviewText(o: { round: number; commit: string; reviewer: string; createdAt: string; body: string }): string {
  return render(
    {
      schema: "atelier.review",
      schema_version: 3,
      round: o.round,
      commit: o.commit,
      reviewers: [o.reviewer],
      model: null,
      verdict: null,
      created_at: o.createdAt,
    },
    o.body,
  )
}

// ------------------------------------------------------------- sections

/** `body` with level-`level` section `heading` holding `content`, appended where missing. */
export function setSection(body: string, heading: string, content: string, level = 2): string {
  const found = md.sections(body, level).find((s) => s.heading === heading)
  const text = content.replace(/\n*$/, "\n")
  if (!found) return body.replace(/\n*$/, "\n") + `\n${"#".repeat(level)} ${heading}\n\n${text}`
  const end = found.start + found.content.length
  return body.slice(0, found.start) + "\n" + text + (end < body.length ? "\n" : "") + body.slice(end)
}

/** `body` with `line` first under level-2 section `heading`, made at the end where missing: a drop's `Dropped: <reason>`. */
export function putFirst(body: string, heading: string, line: string): string {
  const found = md.sections(body, 2).find((s) => s.heading === heading)
  if (!found) return body.replace(/\n*$/, "\n") + `\n## ${heading}\n\n${line.trim()}\n`
  const rest = found.content.replace(/^\n+/, "")
  const end = found.start + found.content.length
  return body.slice(0, found.start) + `\n${line.trim()}\n` + (rest ? `\n${rest}` : end < body.length ? "\n" : "") + body.slice(end)
}

/**
 * `body` with one answer line for `finding` in the item Report's
 * `### Responses`: a line already there for that finding is replaced, so an
 * answer can be changed, and the section is made where it is missing.
 */
export function withResponse(body: string, finding: FindingName, reply: string): string {
  const report = md.section(body, 2, "Report") ?? ""
  const responses = md.section(report, 3, "Responses")
  const line = `- ${findingKey(finding)}: ${reply}`
  const lines = replaceLine(responses ?? "", finding, line)
  const newReport = responses === undefined ? report.replace(/\n*$/, "\n") + `\n### Responses\n\n${lines}` : setSection(report, "Responses", lines, 3)
  return setSection(body, "Report", newReport.replace(/^\n+/, ""))
}

/** `body` with one answer line for `finding` under `## Plan responses`. */
export function withPlanResponse(body: string, finding: FindingName, reply: string): string {
  const responses = md.section(body, 2, "Plan responses")
  const line = `- ${findingKey(finding)}: ${reply}`
  return setSection(body, "Plan responses", replaceLine(responses ?? "", finding, line))
}

function replaceLine(section: string, finding: FindingName, line: string): string {
  const kept = section
    .split("\n")
    .filter((l) => l.trim() !== "")
    .filter((l) => {
      const text = l.trim().replace(/^- /, "")
      const at = text.indexOf(": ")
      const name = at === -1 ? undefined : parseName(text.slice(0, at))
      return !name || !sameFinding(name, finding)
    })
  return [...kept, line].join("\n") + "\n"
}

function parseName(text: string): FindingName | undefined {
  const m = /^([1-9][0-9]*)-([a-z0-9]+)\.([1-9][0-9]*)$/.exec(text)
  return m ? { review: { round: Number(m[1]), suffix: m[2]! }, number: Number(m[3]) } : undefined
}
