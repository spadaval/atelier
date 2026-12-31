// Components and merge checks in the CLI: what `check` validates (the
// `atelier.ts` of the checkout, of the index with `--staged`, or of one
// revision with `--at`), what `status` says of an item's checks and of the
// components it touches that people use, `affected` and the review standards. Every answer comes from `@atelier/delivery`: `catalogIn` for
// what a place declares and `select` for checks, the selection `merge` acts
// on, judged by the base tip's policy. Nothing here runs a check or a setup
// command.
import { Effect } from "effect"
import { type Component, ConfigError, type Declared, type DocumentSpec, type Env, type Git, GitError, PROJECT_FILE, type Project, type Session, type SourceFiles, checkoutFiles, deliveryKind, indexFiles, loadProject, oneLine, recordBranch, treeFiles } from "@atelier/core"
import { Catalog, type Declares, type DocumentProblem, type Forecast, type Invalid, NO_PROJECT, type Problem, type Selection, catalogIn, catalogOf, declaredDocuments, documentLine, documentProblems, forecast, problemLine, readablePolicy, resolvePath, select, selectedIds } from "@atelier/delivery"

export const AFFECTED_HELP = `  affected [<BASE> [<HEAD>]]     which components and merge checks merging HEAD would run, as merge selects
                                 them; or those a change from BASE to HEAD (default HEAD) selects`

/** Which `atelier.ts` `check` read: the checkout's, its index's, or the one the project given came from. */
export type Where = "checkout" | "index" | { readonly revision: Project }

/** What `check` found of the `atelier.ts` it read: how many components it declares, or every problem. */
export interface ProjectCheck {
  readonly read: string
  /** Set where there is none: whether the branch took it away, or forked before the base had one, which a commit on it is not to blame for. */
  readonly missing?: "removed" | "never had"
  readonly components: number
  readonly problems: readonly Problem[]
  /** The documents it declares, and what is wrong with them in the same place; none where the declaration has problems. */
  readonly documents: { readonly declared: number; readonly problems: readonly DocumentProblem[] }
}

/** Whether `check` fails on `p`. */
export const fails = (p: ProjectCheck) => p.problems.length > 0 || p.documents.problems.length > 0

/**
 * What the `atelier.ts` of `where` declares, validated as a merge validates
 * it; `base` is the base's project, null where the base has none. A place
 * that holds no `atelier.ts` is a problem. It reads every document declared,
 * or, given the paths a commit `changed`, those among them alone, unless one
 * is `atelier.ts` or a file it imports, which may ask something new of any.
 */
export function checkProject(git: Git, base: Project | null, where: Where, env: Env, changed?: ReadonlySet<string>): Effect.Effect<ProjectCheck, GitError> {
  return Effect.gen(function* () {
    const read = where === "checkout" ? "the checkout" : where === "index" ? "the index" : where.revision.commit
    const found = (problems: readonly Problem[]): ProjectCheck => ({ read, components: 0, problems, documents: { declared: 0, problems: [] } })
    let files: SourceFiles | undefined
    if (where === "checkout") files = yield* checkoutFiles(git)
    else if (where === "index") files = yield* indexFiles(git)
    else files = treeFiles(git, where.revision.commit)
    if (!files) return found([{ file: PROJECT_FILE, field: "", message: "the index holds unmerged paths, so what it declares cannot be told: resolve the conflict and stage it" }])
    const declares = yield* catalogIn(git, base, files, env)
    if (!declares) {
      // The branch took it away where HEAD, or the commit it forked from, holds it.
      const fork = base ? yield* git.exec(["merge-base", base.commit, "HEAD"]) : undefined
      for (const at of ["HEAD", ...(fork?.code === 0 ? [new TextDecoder().decode(fork.stdout).trim()] : [])])
        if ((yield* git.commit(at)) && (yield* git.file(at, PROJECT_FILE)) !== undefined) return { ...found([NO_PROJECT]), missing: "removed" as const }
      return { ...found([{ file: PROJECT_FILE, field: "", message: "it is missing: this branch forked before the base had one, so merge the base into it" }]), missing: "never had" as const }
    }
    if ("problems" in declares) return found(declares.problems)
    const every = !changed || declares.files.some((p) => changed.has(p))
    const documents = [...declaredDocuments(declares.catalog)].filter(([path]) => every || changed.has(path))
    const declared = documents.length
    // A link to a file nobody has added yet works here alone, so the checkout's documents are judged among what Git tracks.
    const among = declared && where === "checkout" ? yield* checkoutFiles(git, true) : files
    return { read, components: declares.catalog.components.length, problems: [], documents: { declared, problems: declared ? yield* documentProblems(among, declares, documents, files) : [] } }
  })
}

export function projectText(d: ProjectCheck): string {
  if (!d.problems.length) {
    const { declared, problems } = d.documents
    const valid = `The ${PROJECT_FILE} of ${d.read} is valid (${d.components} component${d.components === 1 ? "" : "s"}).`
    if (problems.length) return [valid, "These documents it declares do not hold:", ...problems.map((p) => `  ${documentLine(p)}`)].join("\n")
    return declared ? `${valid}\n${declared === 1 ? "The document it declares holds" : `The ${declared} documents it declares hold`}: headings and links.` : valid
  }
  return [d.missing ? `${d.read[0]!.toUpperCase()}${d.read.slice(1)} has no ${PROJECT_FILE}:` : `The ${PROJECT_FILE} of ${d.read} is not valid:`, ...d.problems.map((p) => `  ${problemLine(p)}`)].join("\n")
}

// ------------------------------------------------------------ forecast

/** The forecast for one item `status` shows: what its merge would run, or why that cannot be told yet. */
export interface ItemForecast {
  readonly id: string
  readonly branch: string
  readonly head: string | null
  readonly forecast: Forecast | null
  /** Whether what runs depends on what changed: a component is declared, or a root check has paths. */
  readonly scoped: boolean
  /** Why no forecast could be made, which `merge` refuses on too. */
  readonly unknown: string | null
}

/** Why no selection can be made for `branch`: the problems `invalid` names. */
export function invalidText(base: string, branch: string, invalid: Invalid): string {
  const said =
    invalid.invalid === "merged"
      ? `merged into ${base}, ${branch} leaves components or merge checks that are not valid:`
      : `${base}'s components are not valid, so which component checks run cannot be told:`
  return [said, ...invalid.problems.map((p) => `  ${problemLine(p)}`)].join("\n")
}

const noun = (n: number) => (n === 1 ? "check" : "checks")
const ids = (xs: readonly string[]) => xs.map((x) => `\`${oneLine(x)}\``).join(", ")

/** What `status` forecasts of the merge checks `merge` runs, empty where none is configured. */
export function forecastLines(base: string, f: ItemForecast): string[] {
  if (f.unknown !== null || !f.forecast) return [`\`atelier merge\` cannot tell yet which merge checks it runs, and refuses until it can: ${f.unknown}`]
  const s = f.forecast.selection
  if ("invalid" in s) return `\`atelier merge\` refuses as things stand: ${invalidText(base, f.branch, s)}`.split("\n")
  const ran = selectedIds(s)
  const out: string[] = []
  if (ran.length) out.push("`atelier merge` runs these merge checks on the tree merging makes:", ...ran.map((id) => `  ${id}`))
  const n = s.skipped.length
  if (n)
    out.push(
      ran.length
        ? `It skips ${n} merge ${noun(n)}, since the branch changes no file ${n === 1 ? "it watches" : "they watch"}: ${ids(s.skipped)}.`
        : `\`atelier merge\` runs none of the ${n} merge ${noun(n)} configured, since the branch changes no file ${n === 1 ? "it watches" : "they watch"}: ${ids(s.skipped)}.`,
    )
  for (const g of s.gone) out.push(`It does not run component \`${g.name}\`'s ${g.checks} merge ${noun(g.checks)}: the merged tree no longer declares component \`${g.name}\`, which ${base} has in ${g.dir}/.`)
  // Only where what runs depends on what changed is the forecast's ground worth saying.
  if (f.forecast.conflicts && f.scoped) out.push(`The branch does not merge cleanly into ${base}, so this forecast is from its changes since it forked.`)
  return out
}

/**
 * The forecast of what `merge` would run for each item the caller holds
 * whose next action is to merge it: its branch, as `merge` reads it,
 * merged virtually into the base's tip and judged by the base tip's policy.
 * A failure is said, never thrown: `status` still prints.
 */
export function heldForecasts(s: Session, env: Env, held: readonly { readonly id: string; readonly next: { readonly action: string } | null }[]): Effect.Effect<ItemForecast[]> {
  return Effect.forEach(
    held.filter((e) => e.next?.action === "merge"),
    (e) => {
      const branch = recordBranch(s.view.config, e.id)
      const unknown = (why: string, head: string | null = null): ItemForecast => ({ id: e.id, branch, head, forecast: null, scoped: false, unknown: why })
      return Effect.gen(function* () {
        const head = yield* s.git.ref(`refs/heads/${branch}`)
        if (!head) return unknown(`this clone has no local branch ${branch}`)
        const policy = readablePolicy(s.view.project)
        if ("unreadable" in policy) return unknown(policy.unreadable, head)
        const f = yield* forecast(s.git, policy, branch, head, env)
        const scoped = ("declared" in f.selection && f.selection.declared.length > 0) || policy.checks.some((c) => c.paths.length > 0)
        return { id: e.id, branch, head, forecast: f, scoped, unknown: null } satisfies ItemForecast
      }).pipe(Effect.catchTag("GitError", (err) => Effect.succeed(unknown(err.message))))
    },
  )
}

// ------------------------------------------------------------ affected

/** What `affected` compared: HEAD's forecast merge into the base, or two revisions given. */
export type Compared =
  | { readonly kind: "forecast"; readonly base: string; readonly baseTip: string; readonly head: string; readonly conflicts: boolean }
  | { readonly kind: "range"; readonly base: readonly [string, string]; readonly head: readonly [string, string] }

/** What `affected` printed: the account, or nothing to forecast, or a refusal. */
export type Affected =
  | { readonly compared: Compared; readonly selection: Selection }
  | { readonly nothing: string }
  | { readonly refused: "affected"; readonly message: string }

const short = (c: string) => c.slice(0, 7)

/**
 * `affected`: which components and merge checks a change touches, by the
 * one selection `merge` uses. With no revision, `HEAD` merged virtually
 * into the base, as `status` forecasts it; a branch of record changes
 * alone, or `HEAD` already in the base, has nothing to forecast, which is
 * said rather than refused. With `base` (and `head`, `HEAD` unless given),
 * `select` on those two commits, read by `base`'s `atelier.ts` and
 * components, with components `head` adds. A revision that names no commit,
 * an `atelier.ts` that does not load or validate and a diff that fails each
 * refuse, never an empty answer.
 */
export function affected(s: Session, env: Env, base?: string, head?: string): Effect.Effect<Affected, GitError> {
  return Effect.gen(function* () {
    const refused = (why: string): Affected => ({ refused: "affected", message: `\`atelier affected\` refused: ${why}` })
    const git = s.git
    if (base === undefined) {
      const baseName = s.view.config.baseBranch
      const resolved = yield* git.exec(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])
      if (resolved.code !== 0) return refused("HEAD names no commit yet.")
      const at = new TextDecoder().decode(resolved.stdout).trim()
      const branch = s.checkout.branch
      // The branch's kind is `merge`'s own answer, so the two cannot disagree: a records branch runs no merge check.
      const kind = branch ? yield* deliveryKind(git, s.view, branch, at) : undefined
      if (kind && kind.kind !== "item")
        return { nothing: `Nothing to forecast: ${branch} holds record changes alone, which \`atelier merge\` lands with its records checked and no merge check run. \`atelier affected <base> [<head>]\` compares two revisions.` }
      if (yield* git.isAncestor(at, s.view.baseTip))
        return { nothing: `Nothing to forecast: HEAD (${short(at)}) is already in ${baseName}, so merging it changes nothing. \`atelier affected <base> [<head>]\` compares two revisions.` }
      const policy = readablePolicy(s.view.project)
      if ("unreadable" in policy) return refused(`${policy.unreadable}.`)
      const name = branch ?? "HEAD"
      const f = yield* forecast(git, policy, name, at, env)
      if ("invalid" in f.selection) return refused(invalidText(baseName, name, f.selection))
      return { compared: { kind: "forecast", base: baseName, baseTip: s.view.baseTip, head: at, conflicts: f.conflicts }, selection: f.selection }
    }
    const headRev = head ?? "HEAD"
    const commits: string[] = []
    for (const rev of [base, headRev]) {
      const r = yield* git.exec(["rev-parse", "--verify", "--quiet", "--end-of-options", `${rev}^{commit}`])
      if (r.code !== 0) return refused(`\`${rev}\` names no commit in this clone.`)
      commits.push(new TextDecoder().decode(r.stdout).trim())
    }
    const [from, to] = commits as [string, string]
    const loaded = yield* Effect.result(loadProject(git, from, env))
    if (loaded._tag === "Failure") return loaded.failure instanceof ConfigError ? refused(`${loaded.failure.message}.`) : yield* Effect.fail(loaded.failure)
    const policy = readablePolicy(loaded.success)
    if ("unreadable" in policy) return refused(`${policy.unreadable}.`)
    const selection = yield* select(git, policy, treeFiles(git, to, `at ${headRev}`), yield* git.changedPaths(from, to), env)
    if ("invalid" in selection) return refused(invalidText(base, headRev, selection))
    return { compared: { kind: "range", base: [base, from], head: [headRev, to] }, selection }
  })
}

/** `affected`'s account: one fact a line, a fixed label and its value, identities one-line, so a line can be read by a script or pasted into `ATELIER_SKIP`. */
export function affectedText(a: Affected): string {
  if ("nothing" in a) return a.nothing
  if ("refused" in a) return a.message
  const { compared: c, selection: s } = a
  const out: string[] = []
  if (c.kind === "forecast") {
    out.push(`Forecast: HEAD (${short(c.head)}) merged into ${c.base} (${short(c.baseTip)}), as \`atelier merge\` would merge it now.`)
    if (c.conflicts) out.push(`HEAD does not merge cleanly into ${c.base}, so this forecast is from its changes since it forked.`)
  } else {
    out.push(`Range: ${c.base[0]} (${short(c.base[1])}) to ${c.head[0]} (${short(c.head[1])}), with the atelier.ts of ${c.base[0]}, and components ${c.head[0]} adds.`)
  }
  out.push(`Changed paths: ${s.changed.length}`)
  out.push(!s.declared.length ? "Components: none declared" : s.touched.length ? `Components: ${s.touched.join(", ")}` : "Components: none touched")
  const ran = selectedIds(s)
  for (const id of ran) out.push(`Runs: ${oneLine(id)}`)
  for (const id of s.skipped) out.push(`Skips: ${oneLine(id)}`)
  for (const g of s.gone) out.push(`Not run: component ${g.name}'s ${g.checks} merge ${noun(g.checks)}, since the merged tree no longer declares component ${g.name}, which the base has in ${g.dir}/`)
  out.push(`Merge checks: ${ran.length} run, ${s.skipped.length} skipped, of ${ran.length + s.skipped.length} configured`)
  return out.join("\n")
}

// ------------------------------------------------------------ the components a change touches

/** A component a change touches: the base's copy where the base has one of its name, else the branch's, which `added` says. */
interface Touched {
  readonly component: Component
  /** The commit it is read at. */
  readonly at: string
  readonly added: boolean
}

interface TouchedBy {
  readonly fork: string
  readonly changed: readonly string[]
  /** What the base's tip declares, or why it is not valid; then nothing is `touched`. */
  readonly base: Catalog | readonly Problem[]
  /** What the branch declares, or why it is not valid; then `touched` holds the base's components its paths touch alone. */
  readonly theirs: Declares
  readonly touched: readonly Touched[]
}

/**
 * The components the change from where `branch` forked to its commit `head`
 * touches, and whose copy of each counts. The review brief's standards and the
 * `userFacing` line of `status` both come from this answer.
 */
function touchedBy(git: Git, project: Project, branch: string, head: string, env: Env): Effect.Effect<TouchedBy, GitError> {
  return Effect.gen(function* () {
    const baseTip = project.commit
    const fork = (yield* git.text(["merge-base", baseTip, head])).trim()
    const changed = yield* changedPaths(git, fork, head)
    const base = yield* catalogOf(project, treeFiles(git, baseTip))
    const found: Declares | undefined = yield* catalogIn(git, project, treeFiles(git, head, `on ${branch}`), env)
    // A branch older than the file has none, and has taken none away.
    const theirs: Declares = found ?? (changed.includes(PROJECT_FILE) ? { problems: [NO_PROJECT] } : { catalog: Catalog.empty, links: [], config: project.config, files: [] })
    const own = "catalog" in theirs ? theirs : undefined
    const touched: Touched[] = []
    if (base instanceof Catalog) {
      let edited: ReadonlySet<string> = new Set()
      if (own && changed.some((p) => project.files.includes(p) || own.files.includes(p))) {
        // What the branch itself declares anew is told from where it forked, since the base may have moved on.
        const was = fork === baseTip ? undefined : yield* catalogIn(git, project, treeFiles(git, fork), env)
        edited = (was && "catalog" in was ? was.catalog : base).differing(own.catalog)
      }
      // By name, through either tree: the base may have moved a component from under the branch, whose paths then lie in the branch's directory for it alone.
      const mine = own?.catalog.touched(changed, edited) ?? []
      const names = new Set([...base.touched(changed, edited), ...mine].map((c) => c.name))
      for (const component of base.components) if (names.has(component.name)) touched.push({ component, at: baseTip, added: false })
      for (const component of mine) if (!base.get(component.name)) touched.push({ component, at: head, added: true })
    }
    return { fork, changed, base, theirs, touched }
  })
}

const changedPaths = (git: Git, fork: string, head: string, ...args: string[]) =>
  git.text(["diff", "--name-only", "-z", "--no-renames", ...args, `${fork}..${head}`, "--"]).pipe(Effect.map((t) => t.split("\0").filter(Boolean)))

// ------------------------------------------------------------ user-facing components

/** What an implementer and a reviewer are both told of a component people use. It asks: nothing holds a merge on it. What to run comes last, as declared, so that no punctuation joins a command. */
const userFacingLine = (name: string, run: string) =>
  `${name} is user-facing. The Report says what its usability run found, or \`usability: not applicable\`. Before a change to it lands, run: ${oneLine(run)}`

/** The components people use that an item's change touches, or why that cannot be told. */
export interface ItemUserFacing {
  readonly id: string
  readonly branch: string
  readonly head: string | null
  readonly components: readonly { readonly name: string; readonly run: string }[]
  /** Why there may be more than `components` says. */
  readonly unknown: string | null
}

/**
 * For each item the caller holds, the `userFacing` components its local branch
 * touches, as `reviewStandards` will tell its reviewer. An item is left out
 * where there is nothing to say. A failure is said, never thrown: `status`
 * still prints.
 */
export function heldUserFacing(s: Session, env: Env, held: readonly { readonly id: string }[]): Effect.Effect<ItemUserFacing[]> {
  const { project } = s.view
  const facing = (components: readonly Component[]) => components.flatMap((c) => (c.userFacing ? [{ name: c.name, run: c.userFacing.run }] : []))
  return Effect.forEach(held, ({ id }) => {
    const branch = recordBranch(s.view.config, id)
    const said = (head: string | null, unknown: string | null, components: ItemUserFacing["components"] = []): ItemUserFacing[] =>
      components.length || unknown !== null ? [{ id, branch, head, components, unknown }] : []
    return Effect.gen(function* () {
      const head = yield* s.git.ref(`refs/heads/${branch}`)
      if (!head) return said(null, facing(project.components).length ? `this clone has no local branch ${branch}` : null)
      const { base, theirs, touched } = yield* touchedBy(s.git, project, branch, head, env)
      const own = "catalog" in theirs ? theirs.catalog.components : []
      const unknown = !(base instanceof Catalog)
        ? facing([...project.components, ...own]).length || "problems" in theirs
          ? `the ${PROJECT_FILE} at the base's tip, ${project.commit.slice(0, 12)}, is not valid`
          : null
        : "problems" in theirs
          ? `the ${PROJECT_FILE} of ${branch} is not valid, so only the base's components that its paths touch are known. \`atelier check\` there names the problems`
          : null
      return said(head, unknown, facing(touched.map((t) => t.component)))
    }).pipe(Effect.catchTag("GitError", (err) => Effect.succeed(said(null, err.message))))
  }).pipe(Effect.map((found) => found.flat()))
}

export function userFacingLines(f: ItemUserFacing): string[] {
  return [...f.components.map((c) => userFacingLine(c.name, c.run)), ...(f.unknown === null ? [] : [`Whether it touches ${f.components.length ? "another" : "a"} user-facing component cannot be told: ${f.unknown}.`])]
}

// ------------------------------------------------------------ review standards

/**
 * The review brief's section on the components an item's change touches: each
 * one's lifecycle, guidance, documents and what to run where people use it, the base's where the base declares
 * it and the branch's where the branch adds it, then the review policy the
 * branch edits and what it declares that does not validate. `head` is the
 * commit of `branch` under review. Nothing where neither declares a component,
 * or the change touches and edits none.
 */
export function reviewStandards(git: Git, project: Project, branch: string, head: string, env: Env): Effect.Effect<string, GitError> {
  return Effect.gen(function* () {
    const baseTip = project.commit
    if (!(yield* git.commit(head))) return `\nThis clone does not hold ${head.slice(0, 12)}, the commit under review, so which components the change touches cannot be told.`
    const { fork, changed, base, theirs, touched } = yield* touchedBy(git, project, branch, head, env)
    const own = "catalog" in theirs ? theirs : undefined
    if (base instanceof Catalog && !base.components.length && own && !own.catalog.components.length) return ""
    const created = new Set(yield* changedPaths(git, fork, head, "--diff-filter=A"))
    const policyFiles = new Set([...project.files, ...(own?.files ?? [])])
    const out: string[] = []
    if (touched.length) {
      out.push(
        "",
        `Component standards: this change touches ${touched.length === 1 ? "a component" : `${touched.length} components`}, and each sets how a change to it is reviewed. Weigh each one's lifecycle and guidance, and read its documents, as you size the change's risk: they may ask for more scrutiny, such as a threat model, or for less. They add no rule your verdict must pass.`,
      )
      for (const at of new Set(touched.map((t) => t.at))) {
        const mine = touched.filter((t) => t.at === at)
        const held = yield* treeFiles(git, at).kinds(mine.flatMap((t) => [...reviewDocuments(t.component).keys()]))
        for (const { component, added } of mine) out.push(...standardLines(component, at, added, held))
      }
    }
    if (base instanceof Catalog) {
      const documents = base.components.flatMap((c) => [...reviewDocuments(c).keys()])
      const edits = changed.filter((p) => !created.has(p) && (policyFiles.has(p) || documents.includes(p)))
      if (edits.length)
        out.push(
          "",
          `This branch edits review policy: ${edits.join(", ")}. The standards shown above for components the base already has are the base's, and these edits do not change them. Review the edits as part of the change, since they change how later work is reviewed and checked.`,
        )
    }
    const invalid = (what: string, left: string, problems: readonly Problem[]) =>
      out.push("", `The ${PROJECT_FILE} ${what}, is not valid, so ${left}:`, ...problems.map((p) => `  ${problemLine(p)}`), "The review can go on without it; `atelier check` names the same problems, and `atelier merge` refuses them.")
    if (!(base instanceof Catalog)) invalid(`at the base's tip, ${baseTip.slice(0, 12)}`, "whose standards hold cannot be told and no component is listed here", base)
    else if ("problems" in theirs) invalid(`of ${branch}, at ${head.slice(0, 12)}, under review`, "only the base's components that this change's paths touch are listed here", theirs.problems)
    return out.join("\n")
  })
}

const LIFECYCLE: Readonly<Record<string, string>> = {
  production: ": production.",
  experimental: ": experimental. Judge whether it works; leave findings on hardening, polish or scale out unless its guidance asks for them or the work would come out wrong without them.",
  deprecated: ": deprecated. It is being retired: a change should keep what still depends on it working, and one that extends it should say why.",
}

const KIND: Readonly<Record<DocumentSpec["kind"], string>> = { design: "design", threatModel: "threat model" }

/** The documents a reviewer of `c` is told to read, those in `review.docs` first: each path from the repository's root once, with the kinds `docs` declares it as. */
function reviewDocuments(c: Component): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>()
  for (const { path, kind } of [...(c.review?.docs ?? []).map((path) => ({ path, kind: undefined })), ...c.docs]) {
    const at = resolvePath(c.dir, path)
    if (typeof at !== "string") continue
    const kinds = found.get(at) ?? new Set()
    found.set(at, kinds)
    if (kind) kinds.add(KIND[kind])
  }
  return found
}

function standardLines(component: Component, at: string, added: boolean, held: ReadonlyMap<string, unknown>): string[] {
  const { name, dir, lifecycle, review, userFacing } = component
  const out = [`- ${name}, in ${dir}/${lifecycle ? LIFECYCLE[lifecycle] : "."}`]
  if (userFacing) out.push(`  ${userFacingLine(name, userFacing.run)}`)
  if (review?.guidance) out.push(`  Guidance: ${review.guidance.trim()}`)
  const docs = reviewDocuments(component)
  if (!docs.size) return out
  out.push(
    added
      ? "  This branch adds it, so its documents are the branch's, at the commit under review:"
      : "  Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:",
  )
  for (const [doc, kinds] of docs) {
    const what = kinds.size ? `${[...kinds].join(" and ")}: ` : ""
    out.push(`    ${what}${held.get(doc) === "file" ? `git show ${at.slice(0, 12)}:${doc}` : `${doc}, which is missing at ${at.slice(0, 12)}`}`)
  }
  return out
}
