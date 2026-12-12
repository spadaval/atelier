// The Markdown a record body holds, read the way the Rust reader reads it
// (crates/atelier-core/src/records/document.rs and body.rs): headings and
// fields count only outside fenced code blocks, and a section runs to the
// next heading of the same or a higher level.

export interface Line {
  /** Offset of the line's first character in the text. */
  readonly start: number
  /** The line without its newline. */
  readonly text: string
}

/** A fence line's character, its length and what follows it. */
function fence(line: string): { char: string; length: number; rest: string } | undefined {
  const marks = line.replace(/^ +/, "")
  const char = marks[0]
  if (char !== "`" && char !== "~") return undefined
  let length = 0
  while (marks[length] === char) length++
  const rest = marks.slice(length)
  const indent = line.length - marks.length
  if (indent > 3 || length < 3 || (char === "`" && rest.includes("`"))) return undefined
  return { char, length, rest }
}

/**
 * The lines of `text` that are not in a fenced code block. Fence lines are
 * left out too. As in CommonMark, a fence closes only on a line of its own
 * character, at least as long, with nothing but spaces after it.
 */
export function unfencedLines(text: string): Line[] {
  const lines: Line[] = []
  let open: { char: string; length: number } | undefined
  let offset = 0
  for (const raw of splitInclusive(text)) {
    const start = offset
    offset += raw.length
    const line = raw.endsWith("\n") ? raw.slice(0, -1) : raw
    const found = fence(line)
    if (open) {
      if (found && found.char === open.char && found.length >= open.length && found.rest.trim() === "")
        open = undefined
    } else if (found) {
      open = { char: found.char, length: found.length }
    } else {
      lines.push({ start, text: line })
    }
  }
  return lines
}

function splitInclusive(text: string): string[] {
  const parts: string[] = []
  let at = 0
  while (at < text.length) {
    const end = text.indexOf("\n", at)
    if (end === -1) {
      parts.push(text.slice(at))
      break
    }
    parts.push(text.slice(at, end + 1))
    at = end + 1
  }
  return parts
}

function hashes(line: string): number {
  let n = 0
  while (line[n] === "#") n++
  return n
}

/** Whether a trimmed line is a Markdown heading: one to six `#`, then a space or nothing. */
export function isHeading(text: string, maxLevel = 6): boolean {
  const n = hashes(text)
  return n >= 1 && n <= maxLevel && (text.length === n || text[n] === " ")
}

export interface Section {
  readonly heading: string
  readonly content: string
  /** Offset of the content in the text it was read from. */
  readonly start: number
}

/** The sections of `text` under headings of one `level`, in order. */
export function sections(text: string, level: number): Section[] {
  const found: { heading: string; start: number }[] = []
  const ends: number[] = []
  for (const { start, text: line } of unfencedLines(text)) {
    const n = hashes(line)
    if (n >= 1 && n <= level && (line.length === n || line[n] === " ")) {
      if (ends.length < found.length) ends.push(start)
      if (n === level) {
        found.push({ heading: line.slice(n).trim(), start: Math.min(start + line.length + 1, text.length) })
      }
    }
  }
  if (ends.length < found.length) ends.push(text.length)
  return found.map((s, i) => ({ heading: s.heading, start: s.start, content: text.slice(s.start, ends[i]) }))
}

/** The content under the first `level` heading named `heading`. */
export function section(text: string, level: number, heading: string): string | undefined {
  return sections(text, level).find((s) => s.heading === heading)?.content
}

/** Non-blank unfenced lines, trimmed at the end: a section's fields. */
export function fields(text: string): string[] {
  return unfencedLines(text)
    .map((l) => l.text.trimEnd())
    .filter((l) => l !== "")
}

/** Markdown as it goes on disk: trailing blanks trimmed from each line and the end. */
export function normalizeMarkdown(text: string): string {
  const trimmed = text.replace(/[ \t\r\n]+$/, "")
  if (trimmed === "") return ""
  return (
    trimmed
      .split(/\r?\n/)
      .map((l) => l.replace(/[ \t]+$/, ""))
      .join("\n") + "\n"
  )
}

/**
 * Whether `## <heading>` holds a line that is neither blank nor a heading.
 * A line inside a fenced code block counts.
 */
export function written(body: string, heading: string): boolean {
  const content = section(body, 2, heading)
  if (content === undefined) return false
  const nonBlank = content.split("\n").filter((l) => l.trim() !== "").length
  const headings = unfencedLines(content).filter((l) => isHeading(l.text)).length
  return nonBlank > headings
}

/** The first line under `## <heading>` when it starts `Dropped: `. */
export function dropped(body: string, heading: string): string | undefined {
  const content = section(body, 2, heading)
  const first = content?.split("\n").find((l) => l.trim() !== "")
  return first?.startsWith("Dropped: ") ? first.slice("Dropped: ".length).trim() : undefined
}

export const CHECKLIST_HEADING = "Ready for review"
/** The checklist's earlier heading, which older records keep and are read with. */
export const LEGACY_CHECKLIST_HEADING = "Done when"

/** Each level-2 checklist section, current or legacy. A valid item has exactly one. */
export function checklistHeadings(body: string): Section[] {
  return sections(body, 2).filter((s) => s.heading === CHECKLIST_HEADING || s.heading === LEGACY_CHECKLIST_HEADING)
}

/** The checklist section: `## Ready for review`, else the legacy `## Done when`. */
export function checklistSection(body: string): Section | undefined {
  const found = checklistHeadings(body)
  return found.find((s) => s.heading === CHECKLIST_HEADING) ?? found.find((s) => s.heading === LEGACY_CHECKLIST_HEADING)
}

export interface Check {
  readonly ticked: boolean
  readonly text: string
}

function listed(text: string): boolean {
  const numbered = text.replace(/^[0-9]+/, "")
  const ordered = numbered.length < text.length && (numbered.startsWith(". ") || numbered.startsWith(") "))
  return ordered || ["- ", "* ", "+ "].some((m) => text.startsWith(m))
}

function check(line: string): Check | undefined {
  const item = line.trimStart()
  const marker = ["- ", "* ", "+ "].find((m) => item.startsWith(m))
  if (!marker) return undefined
  const rest = item.slice(marker.length)
  let ticked: boolean
  let text: string
  if (rest.startsWith("[ ]")) {
    ticked = false
    text = rest.slice(3)
  } else if (rest.startsWith("[x]") || rest.startsWith("[X]")) {
    ticked = true
    text = rest.slice(3)
  } else return undefined
  if (text !== "" && !text.startsWith(" ")) return undefined
  return { ticked, text: text.trim() }
}

/**
 * The checklist lines: each unfenced list line starting `[ ]` or `[x]`. A line
 * right under one that is not blank, a list line or a heading wraps it.
 */
export function checklist(body: string): Check[] {
  const found = checklistSection(body)
  if (!found) return []
  const checks: { ticked: boolean; text: string }[] = []
  let wrapping = false
  let under: number | undefined
  for (const { start, text: line } of unfencedLines(found.content)) {
    const follows = under === start
    under = start + line.length + 1
    const c = check(line)
    if (c) {
      checks.push({ ...c })
      wrapping = true
      continue
    }
    const text = line.trim()
    wrapping = wrapping && follows && text !== "" && !listed(text) && !isHeading(text)
    const last = checks[checks.length - 1]
    if (wrapping && last) last.text = last.text === "" ? text : last.text + " " + text
  }
  return checks
}
