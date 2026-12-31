// Optional example, not an installed Atelier command. Reads only explicit files.
import { readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { fromMarkdown } from "mdast-util-from-markdown"
import { parseProjectAddress } from "../../packages/core/src/project-links.ts"

export interface Headings { evidence?: string; next?: string }
export interface Problem { line: number; message: string }
const defaults = { evidence: "Evidence", next: "Next check" }
type Node = ReturnType<typeof fromMarkdown>["children"][number]

// Preserve line numbers while keeping YAML out of section, content and
// citation detection. The opening newline is left for the closing marker of
// an empty header.
function body(text: string) {
  return text.replace(/^\uFEFF?---[ \t]*(?=\r?\n)[\s\S]*?\n(?:---|\.\.\.)[ \t]*\r?(?:\n|$)/,
    (front) => front.replace(/[^\n]/g, " "))
}

interface Citation { href: string; line: number }
/** CommonMark link nodes supply use-site positions. Images, definitions,
 * HTML and code are not citations. */
function markdownCitations(tree: ReturnType<typeof fromMarkdown>): Citation[] {
  const definitions = new Map<string, string>()
  const links: Citation[] = []
  const walk = (visit: (node: Node | typeof tree) => void) => {
    const pending: (Node | typeof tree)[] = [tree]
    while (pending.length) {
      const node = pending.pop()!
      visit(node)
      if ("children" in node) for (let i = node.children.length - 1; i >= 0; i--) pending.push(node.children[i]! as Node)
    }
  }
  walk((node) => { if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url) })
  walk((node) => {
    const href = node.type === "link" ? node.url : node.type === "linkReference" ? definitions.get(node.identifier) : undefined
    if (href !== undefined && node.position) links.push({ href, line: node.position.start.line })
  })
  return links
}

function prose(node: Node): string {
  if (node.type === "text") return node.value
  if (["code", "inlineCode", "html", "definition", "image", "imageReference"].includes(node.type)) return ""
  return "children" in node ? node.children.map((child) => prose(child as Node)).join("") : ""
}

/** Pure syntax/content check. No repository, binding, record or target reads. */
export function checkDecision(text: string, headings: Headings = {}): Problem[] {
  const names = { ...defaults, ...headings }
  const tree = fromMarkdown(body(text))
  const nodes = tree.children
  const citations = markdownCitations(tree)
  const problems: Problem[] = []
  for (const citation of citations) {
    if (/^atelier:/i.test(citation.href.trimStart()) && !parseProjectAddress(citation.href)) {
      problems.push({ line: citation.line, message: `Malformed Atelier address: ${citation.href}` })
    }
  }
  function section(name: string) {
    const matches = nodes.flatMap((node, index) => node.type === "heading" && prose(node).trim().toLowerCase() === name.trim().toLowerCase() ? [index] : [])
    if (matches.length !== 1) {
      problems.push({ line: matches.length ? nodes[matches[1]!]!.position!.start.line : 1,
        message: matches.length ? `Use one "${name}" heading.` : `Missing "${name}" heading.` })
      return undefined
    }
    const index = matches[0]!
    const heading = nodes[index]!
    if (heading.type !== "heading") return undefined
    const end = nodes.findIndex((node, i) => i > index && node.type === "heading" && node.depth <= heading.depth)
    return { line: heading.position!.start.line, end: end < 0 ? Infinity : nodes[end]!.position!.start.line,
      content: nodes.slice(index + 1, end < 0 ? undefined : end) }
  }
  const evidence = section(names.evidence)
  if (evidence && !citations.some((citation) => citation.href.trim() && citation.line > evidence.line && citation.line < evidence.end)) {
    problems.push({ line: evidence.line, message: `"${names.evidence}" needs a Markdown citation (inline or reference).` })
  }
  const next = section(names.next)
  if (next && !next.content.some((node) => node.type !== "heading" && prose(node).trim())) {
    problems.push({ line: next.line, message: `"${names.next}" needs a next action in prose.` })
  }
  return problems.sort((a, b) => a.line - b.line)
}

export function starter(kind: "overview" | "decision", headings: Headings = {}) {
  const text = readFileSync(new URL(`./${kind}.md`, import.meta.url), "utf8")
  if (kind === "overview") return text
  const names = { ...defaults, ...headings }
  return text.replace(/^## (Evidence|Next check)$/gm, (_, section) =>
    `## ${section === defaults.evidence ? names.evidence : names.next}`)
}

const usage = `Optional decision-note example (run with Bun):
  notes.ts print overview|decision [--template FILE]
  notes.ts print decision [--evidence-heading TEXT] [--next-heading TEXT]
  notes.ts check FILE [--evidence-heading TEXT] [--next-heading TEXT]
Print writes only stdout. Check reads only FILE and reports FILE:line.
Exit: 0 success, 1 failed check/read, 2 usage. No link targets are read.
`

function main() {
  let parsed: ReturnType<typeof parseArgs>
  try {
    parsed = parseArgs({ args: process.argv.slice(2), allowPositionals: true, strict: true, options: {
      template: { type: "string" }, "evidence-heading": { type: "string" }, "next-heading": { type: "string" }, help: { type: "boolean" },
    } })
  } catch { console.error(usage); return 2 }
  const { positionals, values } = parsed
  if (values.help) { console.log(usage); return 0 }
  const [command, file] = positionals
  const headings = { evidence: ((values["evidence-heading"] as string) ?? defaults.evidence).trim(), next: ((values["next-heading"] as string) ?? defaults.next).trim() }
  const customHeadings = values["evidence-heading"] !== undefined || values["next-heading"] !== undefined
  if (positionals.length !== 2 || !["print", "check"].includes(command!) ||
      (command === "print" && file !== "overview" && file !== "decision") ||
      (values.template !== undefined && (command !== "print" || customHeadings)) ||
      (customHeadings && command === "print" && file === "overview") ||
      Object.values(headings).some((name) => !name.trim() || /[\r\n]/.test(name)) ||
      headings.evidence!.toLowerCase() === headings.next!.toLowerCase()) {
    console.error(usage); return 2
  }
  try {
    if (command === "print") {
      process.stdout.write(values.template !== undefined ? readFileSync(values.template as string, "utf8") : starter(file as "overview" | "decision", headings))
      return 0
    }
    const problems = checkDecision(readFileSync(file!, "utf8"), headings)
    for (const problem of problems) console.error(`${file}:${problem.line}: ${problem.message}`)
    if (!problems.length) console.log(`${file}: OK (citation syntax and next check only; targets not read)`)
    return problems.length ? 1 : 0
  } catch { console.error("Cannot read the selected file or starter."); return 1 }
}

if (import.meta.main) process.exitCode = main()
