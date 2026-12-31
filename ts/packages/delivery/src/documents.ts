// The documents an `atelier.ts` declares, and what is wrong with them in one
// tree. `check`, the pre-commit hook and `merge` refuse on what
// `documentProblems` finds, and no other command asks it: a document is not
// part of whether the declaration is valid (`catalogOf`), so one that is
// missing or has a broken link stops nothing that does not judge documents.
// docs/product.md's "Checked documents" is the contract.
import { Effect } from "effect"
import { type Component, type Document, type DocumentSpec, GitError, type Mention, PROJECT_FILE, type SourceFiles, addressesProject, headingKey, oneLine, parseProjectAddress, readDocumentText } from "@atelier/core"
import type { Catalog, Declares } from "./components.ts"
import { resolve } from "./globs.ts"

/** The headings each kind of document has, unless its declaration lists its own. docs/product.md says why these. */
export const REQUIRED_HEADINGS: Readonly<Record<DocumentSpec["kind"], readonly string[]>> = {
  threatModel: ["What stands in the way", "Decisions", "Not defended"],
  design: ["Decisions"],
}

/** One component's declaration of a document. */
export interface Declaration {
  readonly component: Component
  /** Each place that names it: `review.docs`, or the kind of an entry of `docs`. */
  readonly as: readonly string[]
  /** Its path as the component writes it. */
  readonly written: string
  readonly headings: readonly string[]
}

/** Each document the components of `catalog` declare, in `docs` or in `review.docs`, by its path from the root. */
export function declaredDocuments(catalog: Catalog): Map<string, Declaration[]> {
  const found = new Map<string, { component: Component; as: string[]; written: string; headings: string[] }[]>()
  for (const component of catalog.components) {
    const kinded = component.docs.map((d) => ({ as: d.kind as string, path: d.path, headings: d.headings ?? REQUIRED_HEADINGS[d.kind] }))
    for (const { as, path, headings } of [...kinded, ...(component.review?.docs ?? []).map((path) => ({ as: "review.docs", path, headings: [] }))]) {
      const at = resolve(component.dir, path)
      if (typeof at !== "string") continue
      const by = found.get(at) ?? []
      found.set(at, by)
      const same = by.find((b) => b.component === component)
      if (same) {
        same.as.push(as)
        same.headings.push(...headings)
      } else by.push({ component, as: [as], written: path, headings: [...headings] })
    }
  }
  return found
}

/** Where a relative link of the document `doc` leads: a path from the repository's root, or why it is none, whether its end asks for a directory, and the heading after `#`. Undefined for a URL, or a path from a site's root. */
export function relativeLink(destination: string, doc: string): { readonly path: string | { readonly problem: string }; readonly directory: boolean; readonly heading?: string } | undefined {
  if (/^([a-z][a-z0-9+.-]*:|\/)/i.test(destination)) return undefined
  const [, written = "", query, fragment] = /^([^?#]*)(\?[^#]*)?(?:#(.*))?$/s.exec(destination)!
  const path = decoded(written)
  const at = path === "" ? doc : path.includes("\0") ? { problem: "it holds a NUL" } : resolve(doc.split("/").slice(0, -1).join("/"), path)
  // With a query it is a forge's address for a view of the file, whose fragment may be a line.
  return { path: at, directory: /(^|\/)\.{0,2}$/.test(path) && path !== "", ...(fragment && query === undefined ? { heading: decoded(fragment) } : {}) }
}

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** What is wrong with a declared document: the file and the line to look at, and why. */
export interface DocumentProblem {
  readonly file: string
  /** For a document that is missing, the line that declares it, where a policy file quotes its path. */
  readonly line?: number
  readonly message: string
}

/** A problem as it is printed: `<file>:<line>: <message>`. */
export const documentLine = (p: DocumentProblem) => `${p.file}${p.line === undefined ? "" : `:${p.line}`}: ${p.message}`

const MARKDOWN = /\.(md|markdown)$/i

/**
 * Everything wrong with `documents`, all that `declares` declares unless the
 * caller picks among them, in the tree `files` holds: one that is not a file there, one without a heading it must
 * have, and a link that leads nowhere in that tree or names no repository
 * `declares.links` lists. With no document it reads nothing.
 * `policy` holds the `atelier.ts` they are declared in.
 */
export function documentProblems(files: SourceFiles, declares: Extract<Declares, { catalog: Catalog }>, documents: Iterable<readonly [string, Declaration[]]> = declaredDocuments(declares.catalog), policy = files): Effect.Effect<DocumentProblem[], GitError> {
  return Effect.gen(function* () {
    const declared = [...documents]
    if (!declared.length) return []
    const tree = reading(files)
    const read = yield* Effect.forEach(declared, ([path, by]) => tree.read(path).pipe(Effect.flatMap((found) => judged(path, by, found))), { concurrency: 8 })
    // Asked in one go, since each question is a Git process.
    const held = yield* files.kinds([...new Set(read.flatMap((d) => d.relative.flatMap(({ to }) => (typeof to.path === "string" && to.path !== "" ? [to.path] : []))))])

    function judged(path: string, by: readonly Declaration[], found: Found) {
      return Effect.gen(function* () {
        const problems: DocumentProblem[] = []
        const relative: { link: Mention; to: NonNullable<ReturnType<typeof relativeLink>> }[] = []
        const out = { path, problems, relative }
        const { component, written } = by[0]!
        if ("why" in found) {
          problems.push({ ...(yield* declaredAt(policy, declares.files, component.name, written)), message: `component \`${component.name}\` declares ${path}, which ${found.why}` })
          return out
        }
        // A rubric in another format is there to be read, and has no links this can read.
        if (!MARKDOWN.test(path) && by.every((b) => b.as.every((a) => a === "review.docs"))) return out
        const required = new Set(by.flatMap((b) => b.headings))
        // Parsing is most of what this costs, and no text without one of these holds a link to check.
        if (!required.size && !/\]\(|\]:|<atelier:/i.test(found.text)) return out
        const document = yield* tree.markdown(path, found.text)
        if ("why" in document) {
          problems.push({ file: path, line: 1, message: document.why })
          return out
        }
        for (const heading of required)
          if (!document.headings.has(headingKey(heading))) {
            const { component: c, as } = by.find((b) => b.headings.includes(heading))!
            problems.push({ file: path, line: 1, message: `it has no heading "${oneLine(heading)}", which component \`${c.name}\` declares it with (${as.filter((a) => a !== "review.docs").join(", ")})` })
          }
        for (const link of document.links) {
          if (addressesProject(link.text)) {
            const why = badAddress(link.text, declares.links)
            if (why) problems.push({ file: path, line: link.line, message: why })
            continue
          }
          const to = relativeLink(link.text, path)
          if (to) relative.push({ link, to })
        }
        return out
      })
    }

    const problems: DocumentProblem[] = []
    for (const document of read) {
      const own = [...document.problems]
      for (const { link, to } of document.relative) {
        const why = yield* leadsNowhere(tree, held, to)
        if (why) own.push({ file: document.path, line: link.line, message: `it links to \`${oneLine(link.text)}\`, and ${why}` })
      }
      problems.push(...own.sort((a, b) => (a.line ?? 0) - (b.line ?? 0)))
    }
    return problems
  })
}

type Found = { readonly text: string } | { readonly why: string; readonly kind: "missing" | "symlink" | "submodule" | "directory" | "unreadable" }
/** A document's links, its headings by their `headingKey`, and how many of them each `fragmentKey` names; or why it cannot be read. */
type Parsed = { readonly links: Document["links"]; readonly headings: ReadonlySet<string>; readonly fragments: ReadonlyMap<string, number> } | { readonly why: string }
interface Reading {
  readonly where: string
  readonly read: (path: string) => Effect.Effect<Found, GitError>
  /** `text`, which `path` holds, as CommonMark: the one reader of links and headings here. */
  readonly markdown: (path: string, text: string) => Effect.Effect<Parsed>
}

/** `files`, each read and parsed once and kept for the next that asks. */
function reading(files: SourceFiles): Reading {
  const kept = new Map<string, Found>()
  const parsed = new Map<string, Parsed>()
  const said = (r: Effect.Success<ReturnType<SourceFiles["read"]>>): Found => {
    if (r.kind === "blob") return { text: r.text }
    if (r.kind === "symlink") return { kind: "symlink", why: `is a symbolic link ${files.where}: declare the file it leads to` }
    return { kind: r.kind === "missing" ? "missing" : r.type === "tree" ? "directory" : "submodule", why: `is not a file ${files.where}` }
  }
  return {
    where: files.where,
    read: (path) =>
      Effect.gen(function* () {
        const known = kept.get(path)
        if (known) return known
        const found = yield* files.read(path).pipe(
          Effect.map(said),
          Effect.catch((e) => (e instanceof GitError ? Effect.fail(e) : Effect.succeed<Found>({ kind: "unreadable", why: `cannot be read: ${e.message}` }))),
        )
        kept.set(path, found)
        return found
      }),
    markdown: (path, text) =>
      Effect.gen(function* () {
        const known = parsed.get(path)
        if (known) return known
        const document = yield* Effect.tryPromise({ try: () => readDocumentText(text), catch: (e) => (e as Error).message }).pipe(
          Effect.map(({ links, headings }): Parsed => {
            const keys = headings.map((h) => headingKey(h.text))
            const fragments = new Map<string, number>()
            for (const key of keys.map(fragmentKey)) fragments.set(key, (fragments.get(key) ?? 0) + 1)
            return { links, headings: new Set(keys), fragments }
          }),
          Effect.catch((why) => Effect.succeed<Parsed>({ why: `it cannot be read as Markdown: ${why}` })),
        )
        parsed.set(path, document)
        return document
      }),
  }
}

/**
 * A fragment, or a heading's `headingKey`, as the two are compared. A forge
 * writes a hyphen for each space around what it drops, so `## A & B` is
 * `#a--b` there and `## 🚀 Launch` is `#-launch`, and it keeps the
 * marks `headingKey` drops. This is looser than any forge: it is to find a
 * link to a heading that is gone, not one spelled another way.
 */
const fragmentKey = (text: string) => text.replace(/\p{M}/gu, "").replace(/[\s-]+/gu, "-").replace(/^-|-$/g, "")

/** Whether a forge's page has a place for `fragment`, given how many headings each key names: its top, a heading, the first of several, or a later one by its number. */
function findsHeading(fragments: ReadonlyMap<string, number>, fragment: string): boolean {
  const key = fragmentKey(fragment)
  if (fragment === "top" || fragments.has(key)) return true
  const [, text, n] = /^(.*)-([1-9]\d*)$/s.exec(key) ?? []
  return text !== undefined && (fragments.get(text) ?? 0) > Number(n)
}

/** Why a relative link that leads `to` a place leads nowhere in `tree`, whose paths asked for are `held`; undefined where it leads somewhere, or where this tree cannot tell. */
function leadsNowhere(tree: Reading, held: ReadonlyMap<string, "file" | "directory">, to: NonNullable<ReturnType<typeof relativeLink>>): Effect.Effect<string | undefined, GitError> {
  return Effect.gen(function* () {
    const { path, directory, heading } = to
    if (typeof path !== "string") return path.problem
    if (path === "") return undefined
    if (!held.has(path)) {
      // What is in a submodule, or past a symbolic link, is not in this tree to be found missing.
      const parts = path.split("/")
      for (let n = 1; n <= parts.length; n++) {
        const at = yield* tree.read(parts.slice(0, n).join("/"))
        if ("why" in at && (at.kind === "submodule" || at.kind === "symlink")) return undefined
      }
      return `${path} is no file or directory ${tree.where}`
    }
    if (held.get(path) === "directory" || (!directory && (heading === undefined || !MARKDOWN.test(path)))) return undefined
    const target = yield* tree.read(path)
    // A symbolic link counts as a file, and may lead to either.
    if (!("text" in target)) return undefined
    if (directory) return `its end asks for a directory where ${path} is a file`
    const document = yield* tree.markdown(path, target.text)
    // One that cannot be read says nothing of its headings.
    if (heading === undefined || "why" in document) return undefined
    return findsHeading(document.fragments, heading) ? undefined : `${path} has no heading \`#${oneLine(heading)}\``
  })
}

/** Why `address`, a link to another repository, is refused: no address, or a repository not among `keys`. Whether its target exists is for `atelier docs --links`. */
function badAddress(address: string, keys: readonly string[]): string | undefined {
  const target = parseProjectAddress(address)
  const said = `it links to \`${oneLine(address)}\``
  if (!target) return `${said}, which is no address \`atelier open\` takes: write atelier://<repository>/<path>.md, with #<heading> if it names one, or atelier://<repository>/@mission/<id>`
  if (keys.includes(target.project)) return undefined
  return `${said}, and the \`links\` of ${PROJECT_FILE} ${keys.length ? `are ${keys.map((k) => `\`${oneLine(k)}\``).join(", ")}` : "name no repository"}: add \`${target.project}\` there if the link is right`
}

/** The file and line of `policy` that declares the document the component `name` writes as `written`: where a file that quotes the name quotes the path, after the name if it can. With none, `atelier.ts` and no line. */
function declaredAt(policy: SourceFiles, paths: readonly string[], name: string, written: string): Effect.Effect<{ file: string; line?: number }, GitError> {
  return Effect.gen(function* () {
    const { read } = reading(policy)
    const quotes = (line: string, text: string) => ['"', "'", "`"].some((q) => line.includes(q + text + q))
    for (const file of paths) {
      const found = yield* read(file)
      if (!("text" in found)) continue
      const lines = found.text.split("\n")
      const named = lines.findIndex((line) => quotes(line, name))
      const at = lines.flatMap((line, i) => (named >= 0 && quotes(line, written) ? [i] : []))
      if (at.length) return { file, line: (at.find((i) => i >= named) ?? at[0]!) + 1 }
    }
    return { file: PROJECT_FILE }
  })
}
