// Components: the parts of a repository its `atelier.ts` declares, each with
// its own merge checks and review standards. docs/product.md's Components
// section is the contract.
//
// A `Catalog` is every component one `atelier.ts` declares, validated together
// and against the tree it is in: `catalogOf` makes the base's, from its
// project, and `catalogIn` the one a change declares, which core's
// `declaredIn` alone says how to get. `select` answers which checks a merge
// runs:
//
// - The root checks come from the base tip's project, which the caller reads
//   at core's one base.
// - Every merge validates what the merged tree declares, so two branches that
//   each add a component of one name cannot both land, and neither can an
//   `atelier.ts` that does not load.
// - A component the merged tree still declares by the same name in the same
//   directory runs the base tip's checks, whatever the branch did to it; one
//   the branch adds, moves or renames runs the merged tree's. A base component
//   no component of the merged tree has the name of is `gone`: its checks do
//   not run, and the merge says so.
// - A catalog that does not validate is a refusal, never an empty selection.
import { Effect } from "effect"
import { type ChangedPath, type CheckSpec, type Component, type Declared, DoesNotLoad, type Env, type Git, GitError, PROJECT_FILE, type SourceFiles, declaredIn, oneLine, treeFiles } from "@atelier/core"
import { Globs, resolve } from "./globs.ts"
import { type MergeCheck, type Policy, rootChecks } from "./checks.ts"

/** Something wrong with what an `atelier.ts` declares: its file, the field, and why. */
export interface Problem {
  readonly file: string
  readonly field: string
  readonly message: string
}

/** A problem as it is printed: `<file>: <field>: <message>`. */
export const problemLine = (p: Problem) => `${p.file}: ${p.field ? `${p.field}: ` : ""}${p.message}`
const declares = (field: string, message: string): Problem => ({ file: PROJECT_FILE, field, message })
/** What a refusal calls a component, which its name alone cannot when two share one. */
const called = (c: Component) => `component \`${oneLine(c.name)}\` in ${resolve("", c.dir) === "" || !c.dir ? "the root" : `${c.dir.replace(/\/+$/, "")}/`}`

const checkName = (check: CheckSpec) => check.name ?? check.run
/** A check's identity across the repository: `<component>:<id>`. */
export const checkId = (c: Component, check: CheckSpec) => `${c.name}:${checkName(check)}`
/** The identity a failure of a component's setup is named by. */
export const setupId = (name: string) => `${name}:setup`

const SLUG_RULE = (slug: string) =>
  slug && !slug.startsWith("-") && !slug.endsWith("-") && !slug.includes("--") && /^[a-z0-9-]+$/.test(slug) ? undefined : `\`${slug}\` is not a slug: lowercase letters, digits and single inner hyphens`

/**
 * The problems of `checks`, each a field and a message: a `name` that is no
 * slug, a `cwd` outside the repository, a glob that does not compile, an
 * empty `run`, and two checks one identity names, unless both are unnamed
 * root checks that run the same command, which policies written before names
 * existed may hold. A component's (`dir` given) may not be named `setup`.
 */
export function checkProblems(checks: readonly CheckSpec[], dir: string | null): [string, string][] {
  const problems: [string, string][] = []
  const seen = new Map<string, CheckSpec>()
  checks.forEach((check, index) => {
    const field = `checks ${index + 1}`
    const problem = (message: string) => problems.push([field, message])
    if (!check.run.trim()) problem("`run` is empty")
    if (check.name !== undefined) {
      const bad = SLUG_RULE(check.name)
      if (bad) problem(`name: ${bad}`)
      else if (dir !== null && check.name === "setup") problem("name: `setup` names a component's setup commands, so no check takes it")
    }
    if (check.cwd !== undefined) {
      const r = resolve(dir ?? "", check.cwd)
      if (typeof r !== "string") problem(`cwd: ${r.problem}`)
    }
    const globs = Globs.of(check.paths ?? [])
    if (typeof globs === "string") problem(`paths: ${globs}`)
    const identity = oneLine(checkName(check))
    if (dir !== null && check.name === undefined && identity === "setup")
      problem("run: an unnamed check is known by its command, and `setup` names a component's setup commands; give the check a `name`")
    const earlier = seen.get(identity)
    seen.set(identity, check)
    if (earlier) {
      const legacy = dir === null && earlier.name === undefined && check.name === undefined && earlier.run === check.run
      if (!legacy) problem(`\`${identity}\` names another check too, so ATELIER_SKIP could not tell them apart; give each a distinct \`name\``)
    }
  })
  return problems
}

// ------------------------------------------------------------ catalogs

interface Entry {
  readonly component: Component
  readonly watch: Globs
  readonly checks: readonly Globs[]
}

/** Every component of one tree, by name, with its globs compiled. Only `catalogOf` and `merging` make one, each validated. */
export class Catalog {
  private constructor(private readonly entries: readonly Entry[]) {}

  static readonly empty = new Catalog([])

  /** @internal The catalog of `components`, already validated, sorted by name. */
  static compile(components: readonly Component[]): Catalog {
    const sorted = [...components].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    return new Catalog(sorted.map((component) => ({ component, watch: Globs.valid(component.watch), checks: component.checks.map((c) => Globs.valid(c.paths)) })))
  }

  /** Every component, by name. */
  get components(): readonly Component[] {
    return this.entries.map((e) => e.component)
  }

  get(name: string): Component | undefined {
    return this.components.find((c) => c.name === name)
  }

  /** How `path` touches the component `name`: in its directory, or only by its `watch`. Undefined where it does not. */
  reach(name: string, path: string): "directory" | "watch" | undefined {
    const e = this.entries.find((x) => x.component.name === name)
    return e && reach(e, path)
  }

  /** The names whose declaration `other` does not hold as this does, whichever of the two lacks it. */
  differing(other: Catalog): ReadonlySet<string> {
    const names = new Set([...this.components, ...other.components].map((c) => c.name))
    return new Set([...names].filter((n) => !Bun.deepEquals(this.get(n), other.get(n))))
  }

  /** The components a change of `changed` touches, by name: a path in its directory or a positive `watch` glob and in no exclusion, or its own declaration, which `edited` names. */
  touched(changed: readonly string[], edited: ReadonlySet<string> = new Set()): Component[] {
    return this.entries.filter((e) => edited.has(e.component.name) || changed.some((p) => inEntry(e, p))).map((e) => e.component)
  }

  /**
   * Each component with a check a change of `changed` selects, by name, and
   * those checks in the order declared. `all`, for a change to the project's
   * policy, selects every check; otherwise a check runs where a changed path
   * touches the component and, when the check has `paths`, matches them too.
   */
  selected(changed: readonly string[], all = false): { component: Component; checks: Component["checks"] }[] {
    const out: { component: Component; checks: Component["checks"] }[] = []
    for (const e of this.entries) {
      const checks = e.component.checks.filter((check, i) => all || changed.some((p) => inEntry(e, p) && (!check.paths.length || e.checks[i]!.matches(p))))
      if (checks.length) out.push({ component: e.component, checks })
    }
    return out
  }
}

/** How `path` touches the component: as a file of its directory, or as one it only watches. */
function reach(e: Entry, path: string): "directory" | "watch" | undefined {
  if (e.watch.excludes(path)) return undefined
  return path.startsWith(e.component.dir + "/") ? "directory" : e.watch.includes(path) ? "watch" : undefined
}

const inEntry = (e: Entry, path: string): boolean => reach(e, path) !== undefined

/** Two directories compared segment by segment, so `a` and what is in it come before `a-b`. */
function pathOrder(a: string, b: string): number {
  const x = a.split("/").filter(Boolean)
  const y = b.split("/").filter(Boolean)
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1
  return x.length - y.length
}

/** `found`, each component's problems, ordered by directory. */
const byDirectory = (found: readonly (readonly [Component, Problem])[]): Problem[] => [...found].sort(([a], [b]) => pathOrder(a.dir, b.dir)).map(([, p]) => p)

/** A problem for each component whose name another has too. */
function sharedNames(components: readonly Component[]): [Component, Problem][] {
  return components.flatMap((c): [Component, Problem][] => {
    const same = components.filter((x) => x.name === c.name)
    if (same.length < 2) return []
    const dirs = same.map((x) => x.dir).sort(pathOrder).join(" and ")
    return [[c, declares(`${called(c)}: name`, `\`${c.name}\` names the components in ${dirs}; each component's name is unique`)]]
  })
}

/** Why `c`'s directory is none a component may have, by its name alone. */
function badDirectory(c: Component): string | undefined {
  const dir = c.dir === "" ? "" : resolve("", c.dir)
  if (typeof dir !== "string") return dir.problem
  if (dir === "") return "a component is a directory below the repository's root, whose own checks go in `checks`"
  if (dir === ".atelier" || dir.startsWith(".atelier/")) return "a component cannot sit under .atelier/, which holds the records"
  return dir === c.dir ? undefined : `write \`${dir}\`, as Git names it`
}

/**
 * The catalog of what `declared` declares, in the tree `files` holds, or every
 * problem found: root checks and component checks that hold their rules, and
 * whose identities differ; each component a directory of the tree, below its
 * root and outside `.atelier/`, with a slug name no other has, globs that
 * compile, commands that are not empty, and documents named by paths inside
 * the repository. Whether those are there is `documentProblems`' to say.
 */
export function catalogOf(declared: Pick<Declared, "checks" | "components">, files: SourceFiles): Effect.Effect<Catalog | readonly Problem[], GitError> {
  return Effect.gen(function* () {
    const placed = declared.components.map((c) => {
      const bad = badDirectory(c)
      const documents = (field: string, paths: readonly string[]) => paths.map((path) => ({ field, path, at: resolve(c.dir, path) }))
      return { c, bad, docs: bad ? [] : [...documents("review.docs", c.review?.docs ?? []), ...documents("docs", c.docs.map((d) => d.path))] }
    })
    const held = yield* files.kinds(placed.filter((p) => !p.bad).map((p) => p.c.dir))
    const found: [Component, Problem][] = []
    for (const { c, bad, docs } of placed) {
      const problem = (field: string, message: string) => found.push([c, declares(`${called(c)}: ${field}`, message)])
      if (bad) {
        problem("dir", bad)
        continue
      }
      if (held.get(c.dir) !== "directory") problem("dir", `the tree has no directory ${c.dir}/`)
      const slug = SLUG_RULE(c.name)
      if (slug) problem("name", slug)
      if (c.userFacing && !c.userFacing.run.trim()) problem("userFacing.run", "it is empty")
      const watch = Globs.of(c.watch)
      if (typeof watch === "string") problem("watch", watch)
      if (c.setup.some((run) => !run.trim())) problem("setup", "a setup command is empty")
      for (const { field, path, at } of docs) {
        if (typeof at !== "string") problem(field, at.problem)
        else if (at === "") problem(field, `\`${path}\` is the repository's root, which is no document`)
      }
      for (const [field, message] of checkProblems(c.checks, c.dir)) problem(field, message)
    }
    found.push(...sharedNames(declared.components))
    const problems = [...rootProblems(declared.checks), ...byDirectory(found)]
    if (problems.length) return problems
    const catalog = Catalog.compile(declared.components)
    const clashing = clashes(declared.checks, catalog)
    return clashing.length ? clashing : catalog
  })
}

/** The problems of the root checks `checks`. */
export const rootProblems = (checks: readonly CheckSpec[]): Problem[] => checkProblems(checks, null).map(([field, message]) => declares(field, message))

/** What a change declares: its catalog, the repositories its documents may link to, its settings and the files it is written in, or every problem, a file that does not load being one. Undefined where it holds no `atelier.ts`. */
export type Declares = { readonly catalog: Catalog; readonly links: readonly string[]; readonly config: Declared["config"]; readonly files: readonly string[] } | { readonly problems: readonly Problem[] }

/** The catalog `files` declare, whose base declares `base`. The answer is `declaredIn`'s, validated in that tree. */
export function catalogIn(git: Git, base: Declared | null, files: SourceFiles, env: Env): Effect.Effect<Declares | undefined, GitError> {
  return Effect.gen(function* () {
    const read = yield* Effect.result(declaredIn(git, base, files, env))
    if (read._tag === "Failure") {
      if (read.failure instanceof GitError) return yield* Effect.fail(read.failure)
      return { problems: [declares("", read.failure instanceof DoesNotLoad ? `it does not load: ${read.failure.why}` : read.failure.message)] }
    }
    if (!read.success) return undefined
    const catalog = yield* catalogOf(read.success, files)
    return catalog instanceof Catalog ? { catalog, links: read.success.links, config: read.success.config, files: read.success.files } : { problems: catalog }
  })
}

/** The problem of a change that takes `atelier.ts` away. */
export const NO_PROJECT: Problem = declares("", "it is gone, and every command reads the project from it")

/**
 * The components a merge runs checks from, where `base` is the base tip's
 * catalog and `merged` the merged tree's: each of the base's that the merged
 * tree still declares by its name in its directory, as the base declares it,
 * so a branch cannot loosen the checks it merges past; and each of the merged
 * tree's that the base does not declare that way, as one added, moved or
 * renamed there. Also the base's components the merged tree no longer
 * declares by name and directory. No two of these have one name: what is kept
 * of the base's is in the merged tree's catalog too, whose names differ.
 */
export function merging(base: Catalog, merged: Catalog): { catalog: Catalog; gone: Component[] } {
  // A component is its name and its directory: one renamed in place is a new component, so its old name is free for another.
  const at = (catalog: Catalog, one: Component) => catalog.components.some((c) => c.dir === one.dir && c.name === one.name)
  const kept: Component[] = []
  const gone: Component[] = []
  for (const c of base.components) (at(merged, c) ? kept : gone).push(c)
  kept.push(...merged.components.filter((c) => !at(base, c)))
  return { catalog: Catalog.compile(kept), gone }
}

// ------------------------------------------------------------ selection

/** One merge check to run: its identity, its command, and where it runs from the repository's root (`""` is the root). */
export interface Check {
  readonly id: string
  readonly run: string
  readonly cwd: string
}

/** A component with at least one check selected: its setup commands, run in order in its directory before the first of them, and those checks. */
export interface ComponentChecks {
  readonly name: string
  readonly dir: string
  readonly setup: readonly string[]
  readonly checks: readonly Check[]
}

/** A base-tip component with checks that no component of the merged tree has the name of, so none of its checks runs. */
export interface Gone {
  readonly name: string
  readonly dir: string
  readonly checks: number
}

/** What a merge runs, and what it does not. */
export interface Selection {
  /** The paths the merge changes, which chose the checks. */
  readonly changed: readonly string[]
  /** The root checks selected, in the order declared. */
  readonly root: readonly MergeCheck[]
  /** The settings the merged tree's `atelier.ts` leaves, which every command reads once it is the base's. */
  readonly config: Declared["config"]
  /** The names of the components the base tip or the merged tree declares, sorted. */
  readonly declared: readonly string[]
  /** Those the change touches, sorted. */
  readonly touched: readonly string[]
  /** Each component with checks selected, by name. */
  readonly components: readonly ComponentChecks[]
  /** The identities of the configured checks not selected, root checks first. */
  readonly skipped: readonly string[]
  readonly gone: readonly Gone[]
  /** Every identity a check or a setup of this merge has, selected or not, one-line: what an `ATELIER_SKIP` reason is read against. */
  readonly identities: readonly string[]
}

/** Why no selection could be made: what the merged tree, or the base tip, declares is not valid. */
export interface Invalid {
  readonly invalid: "merged" | "base"
  readonly problems: readonly Problem[]
}

function componentIdentities(c: Component): string[] {
  const ids = c.checks.map((check) => oneLine(checkId(c, check)))
  if (c.setup.length) ids.push(setupId(c.name))
  return ids
}

/**
 * A problem for each root check whose identity is also a component check's
 * or setup's, and for each identity two components share, which
 * `ATELIER_SKIP` could then not tell apart.
 */
function clashes(root: readonly CheckSpec[], catalog: Catalog): Problem[] {
  const problems: Problem[] = []
  const owner = new Map<string, string>()
  for (const c of catalog.components)
    for (const id of componentIdentities(c)) {
      const other = owner.get(id)
      owner.set(id, c.name)
      if (other !== undefined) problems.push(declares(called(c), `\`${id}\` is also an identity of component \`${other}\`, so ATELIER_SKIP could not tell them apart`))
    }
  root.forEach((check, index) => {
    const id = oneLine(checkName(check))
    if (owner.has(id)) problems.push(declares(`checks ${index + 1}`, `\`${id}\` is also a component check's or setup's identity, so ATELIER_SKIP could not tell them apart; give the root check a \`name\``))
  })
  return problems
}

/**
 * The checks a merge of the tree `merged` into the base, whose policy is
 * `policy`, runs, where `changed` is what `git diff --no-renames` names
 * between them. Git failing is an error, and a merged tree or a base whose
 * declarations do not validate is `Invalid`: neither is an empty selection.
 */
export function select(git: Git, policy: Policy, merged: SourceFiles, changedPaths: readonly ChangedPath[], env: Env): Effect.Effect<Selection | Invalid, GitError> {
  return catalogIn(git, policy.project, merged, env).pipe(Effect.flatMap((theirs) => selectFor(git, policy, theirs, changedPaths)))
}

/** `select`, where `theirs` is what the merged tree declares, as `catalogIn` reads it. */
export function selectFor(git: Git, policy: Policy, theirs: Declares | undefined, changedPaths: readonly ChangedPath[]): Effect.Effect<Selection | Invalid, GitError> {
  return Effect.gen(function* () {
    const { project } = policy
    const changed = changedPaths.map((p) => p.path)
    const invalid = (which: Invalid["invalid"], problems: readonly Problem[]): Invalid => ({ invalid: which, problems })
    if (theirs && "problems" in theirs) return invalid("merged", theirs.problems)
    // Only a branch that conflicts with the base, and forked before the base had a project, lacks the file without having taken it away.
    if (!theirs && changed.includes(PROJECT_FILE)) return invalid("merged", [NO_PROJECT])
    const { catalog: declared, files, config } = theirs ?? { catalog: Catalog.empty, files: [] as readonly string[], config: project.config }
    const base = yield* catalogOf(project, treeFiles(git, project.commit))
    if (!(base instanceof Catalog)) return invalid("base", base)
    const { catalog, gone } = merging(base, declared)
    // Refused before any check runs: a reason could not tell them apart.
    const clashing = clashes(project.checks, catalog)
    if (clashing.length) return invalid("merged", clashing)
    // A file the branch's imports come to name is policy too, though the base's never named it.
    const all = changed.some((p) => project.files.includes(p) || files.includes(p))
    const root = rootChecks(policy, changed, all)
    const skipped = policy.checks.filter((c) => !root.includes(c)).map((c) => c.id)
    // The base's components and the merged tree's, by name, so one the branch removes is touched too.
    const edited = all ? base.differing(declared) : new Set<string>()
    const touched = [...new Set([...base.touched(changed, edited), ...declared.touched(changed, edited)].map((c) => c.name))].sort()
    const chosen = catalog.selected(changed, all)
    for (const c of catalog.components) {
      const picked = chosen.find((x) => x.component === c)?.checks ?? []
      for (const check of c.checks) if (!picked.includes(check)) skipped.push(checkId(c, check))
    }
    return {
      changed,
      root,
      config,
      declared: [...new Set([...base.components, ...declared.components].map((c) => c.name))].sort(),
      touched,
      components: chosen.map(({ component, checks }) => ({
        name: component.name,
        dir: component.dir,
        setup: component.setup,
        checks: checks.map((check) => ({ id: checkId(component, check), run: check.run, cwd: resolve(component.dir, check.cwd ?? ".") as string })),
      })),
      skipped,
      // A component moved elsewhere runs from there, so only one the merged tree no longer declares by its name is gone.
      gone: gone.filter((c) => c.checks.length && !catalog.get(c.name)).map((c) => ({ name: c.name, dir: c.dir, checks: c.checks.length })),
      identities: [...new Set([...policy.checks.map((c) => oneLine(c.id)), ...catalog.components.flatMap(componentIdentities)])].sort(),
    } satisfies Selection
  })
}

/** The identities of the checks a selection runs, in the order they run. */
export function selectedIds(s: Selection): string[] {
  return [...s.root.map((c) => c.id), ...s.components.flatMap((c) => c.checks.map((x) => x.id))]
}

export { GitError }
