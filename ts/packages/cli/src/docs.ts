// `atelier docs`: for each document a component declares, how far the
// component has moved since the document was last touched, the repository
// paths it names that are gone and, when asked, the links to other
// repositories that lead nowhere. Then the merged items that changed something
// people use and whose Report has no word on usability. It is a report: nothing
// it finds changes its exit status, and no hook, `check` or `merge` calls it.
//
// It reads the checkout, as `check` does, so a branch can look at a
// declaration before it merges; the history is HEAD's.
import { Effect } from "effect"
import { existsSync, readFileSync, statSync } from "node:fs"
import { join, posix } from "node:path"
import { type Env, Git, GitError, type Mention, PROJECT_FILE, type Project, type Verified, addressesProject, checkoutFiles, checkoutPaths, endings, entryAt, named, oneLine, pathNames, projectAtBase, readDocumentText, readRevision, resolveProjectLink, section, verifiedAt } from "@atelier/core"
import { type Catalog, NO_PROJECT, catalogIn, declaredDocuments, problemLine, relativeLink } from "@atelier/delivery"

export const DOCS_HELP = `  docs [--links --sources FILE]  for each document a component declares in the checkout's atelier.ts: what has
                                 changed in the component since the document did, and the paths it names that
                                 are gone; with --links, the atelier:// links whose target is gone, read from
                                 the checkouts FILE grants, as \`open\` reads them. Then the merged items that changed a
                                 userFacing component and whose Report does not hold the word usability. It finds,
                                 and never fails`

export class DocsUsage extends Error {}

/** One change to the branch: a merge, or a commit made on it directly. */
export interface Landed {
  readonly commit: string
  readonly at: string
  readonly subject: string
}

/** What has changed in one component since a document of its was last touched, newest first. */
export interface Behind {
  readonly component: string
  readonly dir: string
  /** Where the component declares the document: `review.docs`, or the kind of an entry of `docs`. */
  readonly as: readonly string[]
  /** The changes to the component's directory. */
  readonly changes: readonly Landed[]
  /** How many more changed only paths the component watches. */
  readonly watched: number
}

export interface DeadPath {
  /** As the document writes it. */
  readonly path: string
  /** Each line that names it. */
  readonly lines: readonly number[]
  /** The change that deleted it, or null where this history never held it. */
  readonly deleted: Landed | null
}

export interface LinkFinding {
  readonly address: string
  readonly line: number
  readonly why: string
}

export interface DocumentReport {
  readonly path: string
  /** The last change to the document, or null where no commit of HEAD's history has it. */
  readonly changed: Landed | null
  readonly verified: Verified | null
  readonly components: readonly Behind[]
  readonly dead: readonly DeadPath[]
  /** Set with `--links`. */
  readonly links?: { readonly count: number; readonly broken: readonly LinkFinding[]; readonly unchecked: readonly LinkFinding[] }
}

/** A merged item whose merge changed a `userFacing` component and whose Report does not hold the word `usability`. */
export interface QueuedItem {
  readonly id: string
  readonly title: string
  /** The merge that landed it. */
  readonly merged: Landed
  /** The `userFacing` components that merge changed. */
  readonly components: readonly string[]
}

export interface UsabilityQueue {
  /** Every component the checkout declares `userFacing`. */
  readonly components: readonly string[]
  /** The newest merge first. */
  readonly items: readonly QueuedItem[]
  /** Item records at HEAD that do not read, so that whether they belong here cannot be told. */
  readonly unread: readonly string[]
}

export interface DocsReport {
  readonly kind: "atelier.docs"
  readonly version: 1
  readonly head: string
  /** Whether the clone lacks part of its history, so that a count may be short. */
  readonly shallow: boolean
  /** The furthest behind first. */
  readonly documents: readonly DocumentReport[]
  /** Those declared that are no file in the checkout, which `check` refuses. */
  readonly missing: readonly { readonly path: string; readonly components: readonly string[] }[]
  /** Null where no component is `userFacing`, or HEAD holds no item. */
  readonly usability: UsabilityQueue | null
}

// ------------------------------------------------------------ drift

/** A date alone says no hour, so what landed that day is still counted. */
const startOf = (date: string) => new Date(`${date}T00:00:00Z`)

/** Whether the document was verified after it last changed, so that its drift counts from then. */
const laterStamp = (v: Verified | null, changed: Landed): boolean => v !== null && "on" in v && startOf(v.on) > new Date(changed.at)

const LOG = "--format=%x01%H%x00%cI%x00%s"

/** Commits printed with `LOG --name-only -z`, newest first, each with the paths it changed. */
const commitsOf = (bytes: Uint8Array): { landed: Landed; paths: string[] }[] => {
  const decoder = new TextDecoder()
  return decoder
    .decode(bytes)
    .split("\x01")
    .slice(1)
    .map((entry) => {
      const [commit = "", at = "", subject = "", ...paths] = entry.split("\0")
      return { landed: { commit, at, subject }, paths: paths.map((p) => p.replace(/^\n/, "")).filter(Boolean) }
    })
}

/** Commits, each with what it changed against its first parent. */
const log = (git: Git, args: readonly string[]) =>
  git.run(["--literal-pathspecs", "log", "--diff-merges=first-parent", "--no-renames", "--name-only", "-z", LOG, ...args]).pipe(Effect.map(commitsOf))

/**
 * The changes on HEAD's first-parent line in `range`: a merge is one change,
 * whatever number of commits its branch had.
 */
const landed = (git: Git, args: readonly string[]) => log(git, ["--first-parent", ...args])

// ------------------------------------------------------------ paths

/** Every run of whole segments in `paths`: `a/b/c.ts` holds `b/c.ts`, `a/b` and `b`, so a path written from a package's directory is found. */
function pieces(paths: Iterable<string>): Set<string> {
  const found = new Set<string>()
  for (const path of paths) {
    const parts = path.split("/")
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j <= parts.length; j++) found.add(parts.slice(i, j).join("/"))
  }
  return found
}

/** A code span that can only be a path: two segments or more, of the characters a file's name has, below somewhere in the repository. */
function pathOf(span: string): string | undefined {
  const path = span.replace(/:\d+(-\d+)?$/, "").replace(/^\.\//, "")
  if (!/^[\w.@+-]+(\/[\w.@+-]+)*\/?$/.test(path) || !path.includes("/") || path.split("/").includes("..")) return undefined
  return path
}

interface Tree {
  readonly root: string
  /** The paths there and every part of one (`pieces`). */
  readonly held: ReadonlySet<string>
  readonly submodules: readonly string[]
  /** What HEAD's history deleted, each file and each directory above one, with the change that did. Read only when something is missing. */
  readonly deleted: Effect.Effect<ReadonlyMap<string, Landed>, GitError>
}

function deadPaths(git: Git, tree: Tree, doc: string, dirs: readonly string[], named: { spans: readonly Mention[]; links: readonly Mention[] }): Effect.Effect<DeadPath[], GitError> {
  return Effect.gen(function* () {
    const here = posix.dirname(doc) === "." ? "" : posix.dirname(doc)
    // Where a path in the document may be written from: the root, the document's directory, or its component's.
    const bases = [...new Set(["", here, ...dirs])]
    const from = (base: string, path: string) => (base ? `${base}/${path}` : path)
    const present = (at: string) => existsSync(join(tree.root, at)) || tree.submodules.some((s) => at.startsWith(`${s}/`))
    const missing: { path: string; line: number; at: string[]; link: boolean }[] = []
    for (const span of named.spans) {
      const path = span.history ? undefined : pathOf(span.text)
      if (!path) continue
      const bare = path.replace(/\/$/, "")
      const at = bases.map((b) => from(b, bare))
      if (!tree.held.has(bare) && !at.some(present)) missing.push({ path, line: span.line, at, link: false })
    }
    for (const link of named.links) {
      const at = link.history ? undefined : relativeLink(link.text, doc)?.path
      if (typeof at === "string" && at && !present(at)) missing.push({ path: link.text, line: link.line, at: [at], link: true })
    }
    if (!missing.length) return []
    // What a build writes is not there until it is built.
    const asked = [...new Set(missing.flatMap((m) => m.at.flatMap((p) => [p, `${p}/`])))]
    const ignored = new Set(pathNames((yield* git.exec(["check-ignore", "-z", "--stdin", "--no-index"], asked.join("\0"))).stdout).map((n) => n.path.replace(/\/$/, "")))
    const deleted = yield* tree.deleted
    const dead = new Map<string, DeadPath & { lines: number[] }>()
    for (const m of missing.sort((a, b) => a.line - b.line)) {
      if (m.at.some((p) => ignored.has(p))) continue
      const was = m.at.map((p) => deleted.get(p)).find((x) => x) ?? null
      // Two words with a slash between them are no path. One this history never held counts where it starts in a
      // directory that is there, but not under .atelier/, where Atelier makes directories as a repository needs them.
      const first = m.path.split("/")[0]!
      if (!was && !m.link && (first === ".atelier" || !bases.some((b) => existsSync(join(tree.root, from(b, first)))))) continue
      const same = dead.get(m.path)
      if (same) same.lines.push(m.line)
      else dead.set(m.path, { path: m.path, lines: [m.line], deleted: was })
    }
    return [...dead.values()]
  })
}

/**
 * The first-parent line comes first, since it names the change that took a
 * path from the branch. The rest of the history has what only a side of a
 * merge ever held.
 */
const deletions = (git: Git) =>
  Effect.gen(function* () {
    const found = new Map<string, Landed>()
    for (const read of [landed, log])
      for (const { landed: by, paths } of yield* read(git, ["--diff-filter=D", "HEAD"]))
        for (const path of paths) for (let at = path; at !== "."; at = posix.dirname(at)) if (!found.has(at)) found.set(at, by)
    return found
  })

// ------------------------------------------------------------ links

/** The failures that say the reader's grant works and the target is not there. Any other leaves the link not checked. */
const GONE: ReadonlySet<string> = new Set(["invalid_address", "not_found", "heading_not_found", "ambiguous_heading"])

function checkLinks(links: readonly Mention[], sources: string) {
  return Effect.promise(async () => {
    const found = links.filter((l) => addressesProject(l.text))
    const broken: LinkFinding[] = []
    const unchecked: LinkFinding[] = []
    for (const { text: address, line } of found) {
      const r = await resolveProjectLink(address, sources)
      if (!r.ok) (GONE.has(r.kind) ? broken : unchecked).push({ address, line, why: r.message })
    }
    return { count: found.length, broken, unchecked }
  })
}

// ------------------------------------------------------------ usability

/**
 * The items to sample for whether anyone tried what they changed. An item is
 * judged by the merge that landed it (`endings`) and today's catalog. The one
 * word is all that is asked of its Report: whether a run was real, a tool
 * cannot tell.
 */
function usabilityQueue(git: Git, project: Project, catalog: Catalog, head: string): Effect.Effect<UsabilityQueue | null, GitError> {
  return Effect.gen(function* () {
    const facing = new Set(catalog.components.filter((c) => c.userFacing).map((c) => c.name))
    if (!facing.size) return null
    const view = yield* readRevision(git, head, project)
    const unread = view.problems.map((p) => p.file).filter((p) => /^\.atelier\/items\/[^/]+\/item\.md$/.test(p))
    if (!view.items.length && !unread.length) return null
    const ended = yield* endings(git, view.config, head, view.items)
    const landedBy = new Map<string, typeof view.items>()
    for (const item of view.items) {
      const end = ended.get(item.id)
      // On a branch, a merge of the base carries many items and is the merge that landed none of them.
      if (end?.how === "merged" || (end?.how === "carried" && named(view.config, end.branch))) landedBy.set(end.commit, [...(landedBy.get(end.commit) ?? []), item])
    }
    const items: QueuedItem[] = []
    for (const { landed: merged, paths } of yield* landed(git, ["--merges", head])) {
      const here = landedBy.get(merged.commit) ?? []
      const components = here.length ? catalog.touched(paths).map((c) => c.name).filter((n) => facing.has(n)) : []
      if (!components.length) continue
      for (const { base } of here) if (base && !/\busability\b/i.test(section(base.item.body, 2, "Report") ?? "")) items.push({ id: base.item.id, title: base.item.title, merged, components })
    }
    return { components: [...facing], items, unread }
  })
}

// ------------------------------------------------------------ the report

export function docsReport(git: Git, project: Project, catalog: Catalog, sources: string | undefined, now: Date): Effect.Effect<DocsReport, GitError> {
  return Effect.gen(function* () {
    const { root, paths } = yield* checkoutPaths(git)
    const at = (path: string) => entryAt(join(root, path))
    const here = [...paths].flatMap((p) => {
      const s = at(p)
      return s ? [{ path: p, submodule: s.isDirectory() }] : []
    })
    const tree: Tree = {
      root,
      held: pieces(here.map((p) => p.path)),
      submodules: here.filter((p) => p.submodule).map((p) => p.path),
      deleted: yield* Effect.cached(deletions(git)),
    }
    const declared = declaredDocuments(catalog)
    const documents: DocumentReport[] = []
    const missing: { path: string; components: string[] }[] = []
    for (const [path, by] of declared) {
      const file = join(root, path)
      // Asked first whether it is there, since below a file `statSync` throws.
      if (!existsSync(file) || !statSync(file).isFile()) {
        missing.push({ path, components: by.map((b) => b.component.name) })
        continue
      }
      const document = yield* Effect.promise(() => readDocumentText(readFileSync(file, "utf8")))
      const verified = verifiedAt(document.frontMatter, now) ?? null
      const changed = (yield* landed(git, ["-1", "HEAD", "--", path]))[0]?.landed ?? null
      const since = changed ? yield* landed(git, [`${changed.commit}..HEAD`]) : []
      const after = verified && "on" in verified && changed && laterStamp(verified, changed) ? since.filter((c) => new Date(c.landed.at) >= startOf(verified.on)) : since
      const components = by.map(({ component, as }): Behind => {
        // To edit a component's documents is not to move the component.
        const own = new Set([...declared].filter(([, d]) => d.some((x) => x.component === component)).map(([p]) => p))
        const reached = after.map((c) => ({ landed: c.landed, by: new Set(c.paths.filter((p) => !own.has(p)).map((p) => catalog.reach(component.name, p))) }))
        return {
          component: component.name,
          dir: component.dir,
          as,
          changes: reached.filter((c) => c.by.has("directory")).map((c) => c.landed),
          watched: reached.filter((c) => !c.by.has("directory") && c.by.has("watch")).length,
        }
      })
      documents.push({
        path,
        changed,
        verified,
        components,
        dead: yield* deadPaths(git, tree, path, by.map((b) => b.component.dir), document),
        ...(sources === undefined ? {} : { links: yield* checkLinks(document.links, sources) }),
      })
    }
    const behind = (d: DocumentReport) => Math.max(...d.components.map((c) => c.changes.length))
    const head = (yield* git.text(["rev-parse", "HEAD"])).trim()
    return {
      kind: "atelier.docs",
      version: 1,
      head,
      shallow: (yield* git.text(["rev-parse", "--is-shallow-repository"])).trim() === "true",
      documents: documents.sort((a, b) => behind(b) - behind(a) || (a.path < b.path ? -1 : 1)),
      missing,
      usability: yield* usabilityQueue(git, project, catalog, head),
    }
  })
}

// ------------------------------------------------------------ the text

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`
const day = (c: Landed) => new Date(c.at).toISOString().slice(0, 10)
const short = (c: Landed) => c.commit.slice(0, 9)
/** How many changes to a component, or items to sample, are named; the count says how many there are. */
const NEWEST = 3

function usabilityText({ usability, shallow }: DocsReport): string {
  if (!usability) return ""
  const { components, items, unread } = usability
  const out: string[] = []
  if (!items.length) out.push(`No merged item that changed ${components.join(" or ")}, user-facing in this checkout's ${PROJECT_FILE}, lacks the word \`usability\` in its Report.`)
  else
    out.push(
      `${plural(items.length, "merged item")} changed a user-facing component and ${items.length === 1 ? "has" : "have"} no word on usability in ${items.length === 1 ? "its" : "their"} Report${items.length > NEWEST ? `, the newest ${NEWEST}` : ""}:`,
      ...items.slice(0, NEWEST).map((i) => `  ${day(i.merged)} ${short(i.merged)} ${i.id}: ${oneLine(i.title)} (${i.components.join(", ")})`),
      ...(items.length > NEWEST ? ["  `atelier docs --json` lists them all."] : []),
      "Sample them: only the word `usability` is looked for, so an item listed may have been tried, and one that is not may only say so.",
    )
  if (unread.length) out.push(`${plural(unread.length, "item record")} could not be read and may belong here: \`atelier check\` names ${unread.length === 1 ? "it" : "them"}.`)
  if (shallow) out.push("This clone does not hold its whole history, so older items may be missing.")
  return out.join("\n")
}

export function docsText(r: DocsReport): string {
  const usability = usabilityText(r)
  if (!usability) return documentsText(r)
  const documents = r.documents.length + r.missing.length ? documentsText(r) : `No component in this checkout's ${PROJECT_FILE} declares a document.`
  return `${documents}\n\n${usability}`
}

function documentsText(r: DocsReport): string {
  const declared = r.documents.length + r.missing.length
  const missing = r.missing.map((d) => `${d.path}, which ${d.components.join(" and ")} ${d.components.length === 1 ? "declares" : "declare"}, is not a file in the checkout: \`atelier check\` refuses that.`)
  if (!r.documents.length && missing.length) return missing.join("\n")
  if (!r.documents.length) return `No component in this checkout's ${PROJECT_FILE} declares a document, so there is nothing to report.`
  const out = [
    declared === 1
      ? `1 document is declared in this checkout's ${PROJECT_FILE}.`
      : `${declared} documents are declared in this checkout's ${PROJECT_FILE}. First come those whose component has changed most since the document did.`,
    "A count says what to read first, and a missing path may be named on purpose: neither says that a document is wrong.",
  ]
  if (r.shallow) out.push("This clone does not hold its whole history, so its counts may be too low, and a document may have changed before the day given.")
  if (missing.length) out.push("", ...missing)
  for (const d of r.documents) {
    out.push("", d.path)
    out.push(...d.components.map((c) => `  Declared by ${c.component} (${c.as.join(", ")}).`))
    out.push(d.changed ? `  Last changed ${day(d.changed)}, in ${short(d.changed)}.` : "  No commit here has it yet, so there is nothing to count from.")
    if (d.verified && "ignored" in d.verified) out.push(`  Note: ${d.verified.ignored}.`)
    else if (d.verified) out.push(d.changed && !laterStamp(d.verified, d.changed) ? `  Its \`verified_at\`, ${d.verified.on}, is no later, so what follows counts from the last change.` : `  Verified on ${d.verified.on}, by its \`verified_at\`, so what follows counts from then.`)
    if (d.changed)
      for (const c of d.components) {
        const n = c.changes.length
        const more = c.watched ? ` ${plural(c.watched, n ? "more change" : "change")} touched only paths ${c.component} watches.` : ""
        if (!n) out.push(`  Nothing in ${c.dir}/ has changed since.${more}`)
        else out.push(`  ${plural(n, "change")} to ${c.dir}/ since${n > NEWEST ? `, the newest ${NEWEST}` : ""}:`, ...c.changes.slice(0, NEWEST).map((x) => `    ${day(x)} ${short(x)} ${x.subject}`), ...(more ? [` ${more}`] : []))
      }
    if (d.dead.length) out.push(`  Names ${plural(d.dead.length, "path")} that ${d.dead.length === 1 ? "is" : "are"} not in the repository:`, ...d.dead.map((p) => `    ${p.lines.length === 1 ? "line" : "lines"} ${p.lines.join(", ")}: ${p.path} (${p.deleted ? `deleted ${day(p.deleted)}, in ${short(p.deleted)}` : "never in this history"})`))
    if (d.links) {
      const { count, broken, unchecked } = d.links
      if (count && !broken.length && !unchecked.length) out.push(`  ${count === 1 ? "Its one atelier:// link opens." : `Its ${count} atelier:// links open.`}`)
      if (broken.length) out.push(`  ${plural(broken.length, "atelier:// link")} that ${broken.length === 1 ? "leads" : "lead"} nowhere:`, ...broken.map((l) => `    line ${l.line}: ${l.address} (${l.why})`))
      if (unchecked.length) out.push(`  ${plural(unchecked.length, "atelier:// link")} not checked:`, ...unchecked.map((l) => `    line ${l.line}: ${l.address} (${l.why})`))
    }
  }
  return out.join("\n")
}

export function runDocs(
  args: readonly string[],
  values: { repo: string; at?: string; links: boolean; sources?: string },
  env: Env,
  print: (json: unknown, text: () => string) => string,
) {
  return Effect.gen(function* () {
    if (args.length) return yield* Effect.fail(new DocsUsage("docs takes no arguments: it reports on every document the checkout's components declare"))
    if (values.at !== undefined) return yield* Effect.fail(new DocsUsage("docs reads the checkout, not a revision: drop --at"))
    if (values.links !== (values.sources !== undefined)) return yield* Effect.fail(new DocsUsage("docs takes --links and --sources <file> together: the file says which checkouts a link may be read from, as for `atelier open`"))
    // From the root, so that Git reads a path as one from there, wherever the caller stands.
    const git = new Git((yield* new Git(values.repo).text(["rev-parse", "--show-toplevel"])).trimEnd())
    const { project } = yield* projectAtBase(git, env)
    const declares = (yield* catalogIn(git, project, yield* checkoutFiles(git), env)) ?? { problems: [NO_PROJECT] }
    if ("problems" in declares)
      return { out: print({ refused: "docs", problems: declares.problems }, () => [`The ${PROJECT_FILE} of the checkout is not valid, so which documents it declares cannot be told:`, ...declares.problems.map((p) => `  ${problemLine(p)}`)].join("\n")), code: 1 }
    const report = yield* docsReport(git, project, declares.catalog, values.links ? values.sources : undefined, new Date())
    return { out: print(report, () => docsText(report)), code: 0 }
  })
}
