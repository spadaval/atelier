// What a Markdown document says: its headings, the paths in its code spans,
// where its links lead, and the date its front matter says it was verified.
// What a code block holds is an example, so nothing in one is read.
import type { fromMarkdown } from "mdast-util-from-markdown"
import { parse } from "yaml"

/** Something a document names: its text, its one-based line, and whether it stands under a heading that marks history. */
export interface Mention {
  readonly text: string
  readonly line: number
  readonly history: boolean
}

export interface Document {
  /** The plain text of each heading, however it is written and wherever it stands. */
  readonly headings: readonly Mention[]
  /** The text of each code span. */
  readonly spans: readonly Mention[]
  /** The destination of each link, image, reference definition and autolink, as CommonMark reads it. */
  readonly links: readonly Mention[]
  /**
   * The block between the `---` lines it opens with, where that is a YAML
   * mapping: only then is it front matter, and not read as Markdown. One that
   * is not valid YAML is kept as it is written, to say so of a `verified_at`.
   */
  readonly frontMatter: { readonly fields: Readonly<Record<string, unknown>> } | { readonly invalid: string } | undefined
}

/** The words by which a heading says that what is under it is no longer so. */
const HISTORY = /\b(history|historical|changelog|removed|retired|dropped|superseded)\b/i

type Tree = ReturnType<typeof fromMarkdown>
type Node = Tree | Tree["children"][number]

/** What a heading says outside code: a `removed` flag it names marks nothing. */
const prose = (node: Node): string => (node.type === "text" ? node.value : "children" in node ? node.children.map(prose).join("") : " ")

/** A heading as a reader sees it: without its markup, its images or its HTML. */
const plain = (node: Node): string => ("children" in node ? node.children.map(plain).join("") : node.type === "text" || node.type === "inlineCode" ? node.value : node.type === "break" ? " " : "")

/** The block from a first line `---` to the next line that is `---` or `...`. */
const BLOCK = /^---[ \t]*\n([\s\S]*?)(?<=\n)(?:---|\.\.\.)[ \t]*(?:\n|$)/

/** What the block a document opens with says as YAML: a mapping's fields, or that it is not valid. Undefined for any other value. */
function frontMatterOf(yaml: string): Document["frontMatter"] {
  try {
    // At this level a warning, as for an unknown tag, is not printed, and an error still throws.
    const fields: unknown = parse(yaml, { logLevel: "error" })
    return fields && typeof fields === "object" && !Array.isArray(fields) ? { fields: fields as Record<string, unknown> } : undefined
  } catch {
    return { invalid: yaml }
  }
}

/** Reads `raw` as CommonMark. The parser loads here, so that only a command that reads a document pays for it. */
export async function readDocumentText(raw: string): Promise<Document> {
  const { fromMarkdown } = await import("mdast-util-from-markdown")
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n")
  const block = BLOCK.exec(text)
  const frontMatter = block ? frontMatterOf(block[1]!) : undefined
  // Its lines stay, empty, so a line's number is the file's.
  const body = block && frontMatter && "fields" in frontMatter ? block[0].replace(/[^\n]/g, "") + text.slice(block[0].length) : text
  const headings: Mention[] = []
  const spans: Mention[] = []
  const links: Mention[] = []
  const visit = (node: Node, history: boolean) => {
    const mention = (text: string, line = node.position!.start.line): Mention => ({ text, line, history })
    if (node.type === "heading") headings.push(mention(plain(node)))
    else if (node.type === "inlineCode") spans.push(mention(node.value.replaceAll("\n", " ")))
    else if (node.type === "definition" || node.type === "image") links.push(mention(node.url))
    // A link whose text wraps has its destination where the text ends.
    else if (node.type === "link") links.push(mention(node.url, node.children.at(-1)?.position?.end.line))
    if (!("children" in node)) return
    // The level of the heading that marks history here. One in a quote or a list item says nothing of what follows that.
    let under: number | undefined
    for (const child of node.children) {
      if (child.type === "heading") {
        if (under !== undefined && child.depth <= under) under = undefined
        if (under === undefined && HISTORY.test(prose(child))) under = child.depth
      }
      visit(child, history || under !== undefined)
    }
  }
  // CommonMark has no footnotes and reads `[^1]: See` as a definition that leads to `See`. Without its colon it is prose.
  // Only where a line starts with it: the same characters inside a link's destination are part of a file's name.
  visit(fromMarkdown(body.replace(/^([ >]*\[\^[^\]\n]+\]):/gm, "$1 ")), false)
  return { headings, spans, links, frontMatter }
}

/** The day a document says it was verified, or why what it says counts for nothing. */
export type Verified = { readonly on: string } | { readonly ignored: string }

/**
 * `verified_at` in `frontMatter`: a string written `YYYY-MM-DD`, in UTC, no
 * later than `now`'s. Any other value is ignored, with the reason, since a
 * mistyped date must not make a document look verified.
 */
export function verifiedAt(frontMatter: Document["frontMatter"], now: Date): Verified | undefined {
  if (!frontMatter) return undefined
  if ("invalid" in frontMatter) return /verified_at/.test(frontMatter.invalid) ? { ignored: "its front matter is not valid YAML, so `verified_at` is ignored" } : undefined
  if (!("verified_at" in frontMatter.fields)) return undefined
  const value = frontMatter.fields.verified_at
  const time = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : undefined
  // A day no month has is an invalid date, or another day.
  if (typeof value !== "string" || !time || Number.isNaN(time.getTime()) || time.toISOString().slice(0, 10) !== value)
    return { ignored: `its \`verified_at\`${typeof value === "string" ? `, \`${value}\`,` : ""} is not a date written YYYY-MM-DD, so it is ignored` }
  if (time > now) return { ignored: `its \`verified_at\`, ${value}, is in the future, so it is ignored` }
  return { on: value }
}
