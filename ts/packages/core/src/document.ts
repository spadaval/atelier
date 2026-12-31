// What a Markdown document names: the paths in its code spans, where its
// links lead, and the date its front matter says it was verified. Prose in a
// code fence is an example, so nothing in one is read.
import { parse } from "yaml"
import { type Line, isHeading, unfencedLines } from "./markdown.ts"

/** Something a document names: its text, its one-based line, and whether it stands under a heading that marks history. */
export interface Mention {
  readonly text: string
  readonly line: number
  readonly history: boolean
}

export interface Document {
  /** The text of each code span. */
  readonly spans: readonly Mention[]
  /** The destination of each inline link, reference definition and autolink, outside code spans. */
  readonly links: readonly Mention[]
  /** The YAML between the `---` lines it starts with, or undefined. */
  readonly frontMatter: string | undefined
}

/** The words by which a heading says that what is under it is no longer so. */
const HISTORY = /\b(history|historical|changelog|removed|retired|dropped|superseded)\b/i

const blank = (s: string) => s.replace(/[^\n]/g, " ")
/** A code span as CommonMark reads it: as many backticks close it as opened it. */
const SPAN = /(?<!`)(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g
const LINKS = [/\]\(\s*<?([^\s<>()]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g, /^ {0,3}\[[^\]]+\]:\s*<?([^\s<>]+)>?/gm, /<([a-z][a-z0-9+.-]*:[^\s<>]+)>/gi]

export function readDocumentText(raw: string): Document {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n")
  const front = /^---[ \t]*\n([\s\S]*?)(?:^|\n)(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)
  // Its lines stay, empty, so a line's number is the file's.
  const body = front ? blank(front[0]) + text.slice(front[0].length) : text
  const spans: Mention[] = []
  const links: Mention[] = []
  let under: number | undefined
  let block: Line[] = []
  const lineAt = (offset: number) => body.slice(0, offset).split("\n").length
  // A code span may wrap, and ends with its paragraph at the latest.
  const flush = () => {
    if (!block.length) return
    const start = block[0]!.start
    const last = block.at(-1)!
    const source = body.slice(start, last.start + last.text.length)
    const mention = (m: string, at: number): Mention => ({ text: m, line: lineAt(start + at), history: under !== undefined })
    for (const m of source.matchAll(SPAN)) spans.push(mention(m[2]!.replace(/\s+/g, " ").trim(), m.index + m[1]!.length))
    const prose = source.replace(SPAN, blank)
    for (const link of LINKS) for (const m of prose.matchAll(link)) links.push(mention(m[1]!, m.index + m[0].indexOf(m[1]!)))
    block = []
  }
  let next = 0
  for (const line of unfencedLines(body)) {
    // A fence, whose lines are left out, ends a paragraph too.
    if (line.start !== next || !line.text.trim()) flush()
    next = line.start + line.text.length + 1
    if (!line.text.trim()) continue
    const title = line.text.replace(/^ {0,3}/, "")
    if (isHeading(title)) {
      flush()
      const level = /^#+/.exec(title)![0].length
      if (under !== undefined && level <= under) under = undefined
      if (under === undefined && HISTORY.test(title.replace(SPAN, blank))) under = level
      block.push(line)
      flush()
    } else block.push(line)
  }
  flush()
  return { spans, links, frontMatter: front?.[1] }
}

/** The day a document says it was verified, or why what it says counts for nothing. */
export type Verified = { readonly on: string } | { readonly ignored: string }

/**
 * `verified_at` in `frontMatter`: a date written `YYYY-MM-DD`, in UTC, no
 * later than `now`'s. Any other value is ignored, with the reason, since a
 * mistyped date must not make a document look verified.
 */
export function verifiedAt(frontMatter: string | undefined, now: Date): Verified | undefined {
  if (!frontMatter || !/verified_at/.test(frontMatter)) return undefined
  let fields: unknown
  try {
    fields = parse(frontMatter)
  } catch {
    return { ignored: "its front matter is not valid YAML, so `verified_at` is ignored" }
  }
  if (!fields || typeof fields !== "object" || !("verified_at" in fields)) return undefined
  const value = String(fields.verified_at ?? "")
  const time = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : undefined
  // A day no month has is an invalid date, or another day.
  if (!time || Number.isNaN(time.getTime()) || time.toISOString().slice(0, 10) !== value) return { ignored: `its \`verified_at\`, \`${value}\`, is not a date written YYYY-MM-DD, so it is ignored` }
  if (time > now) return { ignored: `its \`verified_at\`, ${value}, is in the future, so it is ignored` }
  return { on: value }
}
