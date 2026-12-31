// In-tree components: an `atelier-component.toml` at the root of a directory
// makes it a component, with its own merge checks. Ported from
// crates/atelier-core/src/components (mod.rs and select.rs), as the Rust
// tool behaves now; docs/product.md's Components section is the contract.
//
// A `Descriptor` is the file as written; a `Component` is one found in a
// tree, with its directory; a `Catalog` is every component of one tree,
// validated together. `catalogAt` reads a commit's or a tree's. `select`
// answers which checks a merge runs:
//
// - The root checks and the `components` setting come from the base tip's
//   configuration, which the caller reads at core's one base.
// - Every merge validates the merged tree's descriptors, whether or not
//   `components` is on, so two branches that each add a component of one name
//   cannot both land.
// - With `components = true`, a component the merged tree still holds by the
//   same name in the same directory runs the base tip's descriptor, whatever
//   the branch did to its copy; one the branch adds, moves or renames runs
//   the merged tree's. A base component no component of the merged tree has
//   the name of is `gone`: its checks do not run, and the merge says so
//   (atelier-w3cd decides whether that should stay).
// - A catalog that does not validate is a refusal, never an empty selection.
import { Effect } from "effect"
import { type ChangedPath, type Git, GitError, PROJECT_FILE, oneLine, pathNames } from "@atelier/core"
import { Globs, resolve } from "./globs.ts"
import { TomlTokens, isTomlInteger, topLevelSpelling } from "./toml.ts"
import type { MergeCheck } from "./checks.ts"

/** The name of a component's descriptor, in its directory. */
export const DESCRIPTOR = "atelier-component.toml"

/** Something wrong with a descriptor or a check: its file, the field, and why. */
export interface Problem {
  readonly file: string
  readonly field: string
  readonly message: string
}

/** A problem as the Rust tool prints it: `<file>: <field>: <message>`. */
export const problemLine = (p: Problem) => `${p.file}: ${p.field ? `${p.field}: ` : ""}${p.message}`

/** A check as a descriptor writes it. */
export interface CheckSpec {
  readonly name?: string
  readonly run: string
  readonly cwd?: string
  readonly paths: readonly string[]
}

export type Lifecycle = "experimental" | "production" | "deprecated"

/** `<component-dir>/atelier-component.toml`, as written. */
export interface Descriptor {
  readonly name: string
  readonly description?: string
  readonly lifecycle?: Lifecycle
  /** Globs from the repository's root that also touch the component, and with `!` before them paths that do not, its own directory's included. */
  readonly watch: readonly string[]
  /** Commands run in order in the component's directory before the first of its checks that runs. */
  readonly setup: readonly string[]
  readonly review?: { readonly guidance?: string; readonly docs: readonly string[] }
  readonly checks: readonly CheckSpec[]
}

/** A component found in a tree: its descriptor and the directory it sits in, from the root with no trailing `/`; never the root. */
export interface Component {
  readonly dir: string
  readonly descriptor: Descriptor
}

export const descriptorPath = (c: Component) => `${c.dir}/${DESCRIPTOR}`
const checkName = (check: CheckSpec) => check.name ?? check.run
/** A check's identity across the repository: `<component>:<id>`. */
export const checkId = (c: Component, check: CheckSpec) => `${c.descriptor.name}:${checkName(check)}`
/** The identity a failure of a component's setup is named by. */
export const setupId = (name: string) => `${name}:setup`

/** Whether the file at `path`, from the root, is named as a descriptor, at the root or not. */
export function isDescriptor(path: string): boolean {
  return path === DESCRIPTOR || path.endsWith(`/${DESCRIPTOR}`)
}

// ------------------------------------------------------------ parsing

const SLUG_RULE = (slug: string) =>
  slug && !slug.startsWith("-") && !slug.endsWith("-") && !slug.includes("--") && /^[a-z0-9-]+$/.test(slug) ? undefined : `\`${slug}\` is not a slug: lowercase letters, digits and single inner hyphens`

const LIFECYCLES = ["experimental", "production", "deprecated"]
const FIELDS = ["schema_version", "name", "description", "lifecycle", "watch", "setup", "review", "merge_check"]
const REVIEW_FIELDS = ["guidance", "docs"]
const CHECK_FIELDS = ["name", "run", "cwd", "paths"]

class Unparsed extends Error {
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(message)
  }
}

const table = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)
const known = (field: string, t: Record<string, unknown>, fields: readonly string[]) => {
  const extra = Object.keys(t).find((k) => !fields.includes(k))
  if (extra !== undefined) throw new Unparsed(field, `unknown field \`${extra}\`, expected one of ${fields.map((f) => `\`${f}\``).join(", ")}`)
}
const text = (field: string, v: unknown, required = false): string | undefined => {
  if (v === undefined) {
    if (required) throw new Unparsed("", `missing field \`${field.split(".").at(-1)}\``)
    return undefined
  }
  if (typeof v !== "string") throw new Unparsed(field, "invalid type: expected a string")
  return v
}
const texts = (field: string, v: unknown): string[] => {
  if (v === undefined) return []
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new Unparsed(field, "invalid type: expected a sequence of strings")
  return v as string[]
}

/** The descriptor `source` holds, as TOML alone says: each field known, of its type, and the schema version this tool reads. */
export function parseDescriptor(path: string, source: string): Descriptor | Problem {
  let raw: unknown
  try {
    raw = Bun.TOML.parse(source)
  } catch (e) {
    return { file: path, field: "", message: `does not parse as TOML: ${(e as Error).message}` }
  }
  try {
    if (!table(raw)) throw new Unparsed("", "invalid type: expected a table")
    known("", raw, FIELDS)
    if (raw.schema_version === undefined) throw new Unparsed("", "missing field `schema_version`")
    // Bun's TOML reader turns `3.0` into the number 3, so the value's own tokens say whether it is an integer, as Rust's reader requires.
    let spelled: string | undefined
    try {
      spelled = topLevelSpelling(source, "schema_version")
    } catch (e) {
      if (!(e instanceof TomlTokens)) throw e
      throw new Unparsed("schema_version", `how it is written cannot be read (${e.message}), so whether it is an integer cannot be told`)
    }
    if (spelled === undefined) throw new Unparsed("schema_version", "it is set where this reader cannot find its spelling, so whether it is an integer cannot be told")
    if (typeof raw.schema_version !== "number" || !Number.isInteger(raw.schema_version) || !isTomlInteger(spelled))
      throw new Unparsed("schema_version", `invalid type: ${spelled} is not an integer`)
    if (raw.schema_version !== 3) throw new Unparsed("schema_version", `schema version ${raw.schema_version} is not 3`)
    const name = text("name", raw.name, true)!
    const lifecycle = text("lifecycle", raw.lifecycle)
    if (lifecycle !== undefined && !LIFECYCLES.includes(lifecycle)) throw new Unparsed("lifecycle", `unknown variant \`${lifecycle}\`, expected one of ${LIFECYCLES.map((l) => `\`${l}\``).join(", ")}`)
    let review: Descriptor["review"]
    if (raw.review !== undefined) {
      if (!table(raw.review)) throw new Unparsed("review", "invalid type: expected a table")
      known("review", raw.review, REVIEW_FIELDS)
      const guidance = text("review.guidance", raw.review.guidance)
      review = { ...(guidance !== undefined ? { guidance } : {}), docs: texts("review.docs", raw.review.docs) }
    }
    const list = raw.merge_check ?? []
    if (!Array.isArray(list)) throw new Unparsed("merge_check", "invalid type: expected an array of tables")
    const checks = list.map((entry, n): CheckSpec => {
      const field = `merge_check ${n + 1}`
      if (!table(entry)) throw new Unparsed(field, "invalid type: expected a table")
      known(field, entry, CHECK_FIELDS)
      const run = text(`${field}.run`, entry.run, true)!
      const name = text(`${field}.name`, entry.name)
      const cwd = text(`${field}.cwd`, entry.cwd)
      return { ...(name !== undefined ? { name } : {}), run, ...(cwd !== undefined ? { cwd } : {}), paths: texts(`${field}.paths`, entry.paths) }
    })
    const description = text("description", raw.description)
    return {
      name,
      ...(description !== undefined ? { description } : {}),
      ...(lifecycle !== undefined ? { lifecycle: lifecycle as Lifecycle } : {}),
      watch: texts("watch", raw.watch),
      setup: texts("setup", raw.setup),
      ...(review ? { review } : {}),
      checks,
    }
  } catch (e) {
    if (e instanceof Unparsed) return { file: path, field: e.field, message: e.message }
    throw e
  }
}

/**
 * The problems of `checks`, each a field and a message: a `name` that is no
 * slug, a `cwd` outside the repository, a glob that does not compile, an
 * empty `run`, and two checks one identity names, unless both are unnamed
 * root checks that run the same command, which configs written before names
 * existed may hold. A component's (`dir` given) may not be named `setup`.
 */
export function checkProblems(checks: readonly CheckSpec[], dir: string | null): [string, string][] {
  const problems: [string, string][] = []
  const seen = new Map<string, CheckSpec>()
  checks.forEach((check, index) => {
    const field = `${dir === null ? "checks" : "merge_check"} ${index + 1}`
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
    const globs = Globs.of(check.paths)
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

/** Every component of one tree, by name, with its globs compiled. Only `scan`, `catalogAt` and `merging` make one, each validated. */
export class Catalog {
  private constructor(private readonly entries: readonly Entry[]) {}

  static readonly empty = new Catalog([])

  /** @internal The catalog of `components`, already validated, sorted by name. */
  static compile(components: readonly Component[]): Catalog {
    const sorted = [...components].sort((a, b) => (a.descriptor.name < b.descriptor.name ? -1 : a.descriptor.name > b.descriptor.name ? 1 : 0))
    return new Catalog(sorted.map((component) => ({ component, watch: Globs.valid(component.descriptor.watch), checks: component.descriptor.checks.map((c) => Globs.valid(c.paths)) })))
  }

  /** Every component, by name. */
  get components(): readonly Component[] {
    return this.entries.map((e) => e.component)
  }

  get(name: string): Component | undefined {
    return this.components.find((c) => c.descriptor.name === name)
  }

  /** The components a change of `changed` touches, by name: a path in its directory or a positive `watch` glob and in no exclusion, or its own descriptor. */
  touched(changed: readonly string[]): Component[] {
    return this.entries.filter((e) => changed.some((p) => p === descriptorPath(e.component) || inEntry(e, p))).map((e) => e.component)
  }

  /**
   * Each component with a check a change of `changed` selects, by name, and
   * those checks in the descriptor's order. `all`, for a change to the
   * project's policy, selects every check, and a change to a component's descriptor every check of
   * that component; otherwise a check runs where a changed path touches the
   * component and, when the check has `paths`, matches them too.
   */
  selected(changed: readonly string[], all = false): { component: Component; checks: CheckSpec[] }[] {
    const out: { component: Component; checks: CheckSpec[] }[] = []
    for (const e of this.entries) {
      const whole = all || changed.includes(descriptorPath(e.component))
      const checks = e.component.descriptor.checks.filter((check, i) => whole || changed.some((p) => inEntry(e, p) && (!check.paths.length || e.checks[i]!.matches(p))))
      if (checks.length) out.push({ component: e.component, checks })
    }
    return out
  }
}

function inEntry(e: Entry, path: string): boolean {
  const inside = path.startsWith(e.component.dir + "/")
  return (inside || e.watch.includes(path)) && !e.watch.excludes(path)
}

/** A problem for each component whose name another has too. */
function sharedNames(components: readonly Component[]): Problem[] {
  const named = new Map<string, Component[]>()
  for (const c of components) named.set(c.descriptor.name, [...(named.get(c.descriptor.name) ?? []), c])
  const problems: Problem[] = []
  for (const [name, same] of [...named].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (same.length < 2) continue
    const dirs = same.map((c) => c.dir).join(" and ")
    for (const c of same) problems.push({ file: descriptorPath(c), field: "name", message: `\`${name}\` names the components in ${dirs}; each component's name is unique` })
  }
  return problems
}

/**
 * What is wrong with `components`, those of one tree in which `exists` says
 * whether a path names a file: a directory below the root and outside
 * `.atelier/`, holding its descriptor; a slug name no other component has;
 * globs that compile; commands that are not empty; review documents and
 * check directories inside the repository, the documents there; and check
 * names and identities that hold their rules.
 */
function validate(components: readonly Component[], exists: (path: string) => boolean): Problem[] {
  const problems: Problem[] = []
  for (const component of components) {
    const { dir, descriptor } = component
    const file = descriptorPath(component)
    const problem = (field: string, message: string) => problems.push({ file, field, message })
    if (dir === "") {
      problems.push({ file: DESCRIPTOR, field: "", message: "a component's descriptor sits in the component's directory, and the repository's root is none: its checks go in atelier.ts" })
      continue
    }
    if (dir === ".atelier" || dir.startsWith(".atelier/")) {
      problem("", "a component's descriptor cannot sit under .atelier/: that directory holds the records, and no component")
      continue
    }
    if (resolve("", dir) !== dir) {
      problem("", `\`${dir}\` is not a directory below the repository's root`)
      continue
    }
    if (!exists(file)) problem("", "the tree holds no descriptor here")
    const bad = SLUG_RULE(descriptor.name)
    if (bad) problem("name", bad)
    const watch = Globs.of(descriptor.watch)
    if (typeof watch === "string") problem("watch", watch)
    if (descriptor.setup.some((run) => !run.trim())) problem("setup", "a setup command is empty")
    for (const doc of descriptor.review?.docs ?? []) {
      const found = resolve(dir, doc)
      if (typeof found !== "string") problem("review.docs", found.problem)
      else if (!exists(found)) problem("review.docs", `\`${doc}\` names ${found}, which is not a file in the tree`)
    }
    for (const [field, message] of checkProblems(descriptor.checks, dir)) problem(field, message)
  }
  problems.push(...sharedNames(components))
  return problems
}

/** Two paths compared as Rust compares them, component by component. */
function pathOrder(a: string, b: string): number {
  const x = a.split("/").filter(Boolean)
  const y = b.split("/").filter(Boolean)
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1
  return x.length - y.length
}

/** `problems`, ordered by path as Rust orders them. */
export const byFile = (problems: readonly Problem[]) => [...problems].sort((a, b) => pathOrder(a.file, b.file))

/** The catalog of `components`, which validation found `problems` in: the problems, by file, where there are any. */
function checked(components: readonly Component[], problems: readonly Problem[]): Catalog | Problem[] {
  if (problems.length) return byFile(problems)
  return Catalog.compile(components)
}

/** A file of a tree: its path, or how it cannot be read as a descriptor. */
export type Read = { readonly bytes: Uint8Array } | { readonly problem: string }

const strict = new TextDecoder("utf-8", { fatal: true })

/**
 * Every descriptor among `files`, the paths of one tree's files from its
 * root, read with `read`, and validated against each other and the tree:
 * the catalog, or every problem found.
 */
export function scan(files: ReadonlySet<string>, read: (path: string) => Read): Catalog | Problem[] {
  const problems: Problem[] = []
  const parsed: Component[] = []
  for (const path of [...files].filter(isDescriptor).sort()) {
    const r = read(path)
    let source: string
    if ("problem" in r) {
      problems.push({ file: path, field: "", message: r.problem })
      continue
    }
    try {
      source = strict.decode(r.bytes)
    } catch {
      problems.push({ file: path, field: "", message: "the file is not UTF-8" })
      continue
    }
    const d = parseDescriptor(path, source)
    if ("message" in d) problems.push(d)
    else parsed.push({ dir: path.slice(0, path.length - DESCRIPTOR.length).replace(/\/+$/, ""), descriptor: d })
  }
  problems.push(...validate(parsed, (p) => files.has(p)))
  return checked(parsed, problems)
}

/**
 * The components the tree of `treeish` holds, a commit or a tree, validated:
 * the catalog, or every problem found, each named by its path from the root.
 * `treeish` is resolved once, and every read is of that object. A descriptor
 * that is not a regular file, or whose path is not UTF-8, is a problem; Git
 * failing is a `GitError`, never an empty catalog.
 */
export function catalogAt(git: Git, treeish: string): Effect.Effect<Catalog | Problem[], GitError> {
  return Effect.gen(function* () {
    const object = (yield* git.text(["rev-parse", "--verify", `${treeish}^{tree}`])).trim()
    const listing = yield* git.run(["ls-tree", "-r", "-z", "--full-tree", object])
    // Each entry is `<mode> <type> <object>\t<path>`; only a descriptor's path is decoded.
    const files = new Set<string>()
    const modes = new Map<string, { mode: string; oid: string }>()
    const unnamed: Problem[] = []
    let start = 0
    for (let i = 0; i <= listing.length; i++) {
      if (i < listing.length && listing[i] !== 0) continue
      const row = listing.subarray(start, i)
      start = i + 1
      if (!row.length) continue
      const tab = row.indexOf(9)
      const [mode, , oid] = new TextDecoder().decode(row.subarray(0, tab)).split(" ")
      const [name] = pathNames(row.subarray(tab + 1))
      if (!name) continue
      if (!name.utf8) {
        if (isDescriptor(name.path)) unnamed.push({ file: name.path, field: "", message: "the descriptor's path is not UTF-8, so no component can be read from it: rename its directory" })
        continue
      }
      files.add(name.path)
      modes.set(name.path, { mode: mode!, oid: oid! })
    }
    const contents = new Map<string, Read>()
    for (const path of [...files].filter(isDescriptor)) {
      const { mode, oid } = modes.get(path)!
      if (mode !== "100644" && mode !== "100755") {
        contents.set(path, { problem: `${path} in ${treeish} is not a regular file (mode ${mode})` })
        continue
      }
      contents.set(path, { bytes: yield* git.run(["cat-file", "blob", oid]) })
    }
    const scanned = scan(files, (p) => contents.get(p)!)
    if (!unnamed.length) return scanned
    return byFile([...unnamed, ...(scanned instanceof Catalog ? [] : scanned)])
  })
}

/**
 * The components a merge into the tree of `base`, the base tip's catalog,
 * runs checks from, where `merged` is the merged tree's: each of the base's
 * that the merged tree still holds by its name in its directory, as the base
 * holds it, so a branch cannot loosen the checks it merges past; and each of
 * the merged tree's that the base does not hold that way, as one added,
 * moved or renamed there. Also the base's components the merged tree no
 * longer holds by name and directory. Two of these with one name are
 * refused.
 */
export function merging(base: Catalog, merged: Catalog): { catalog: Catalog | Problem[]; gone: Component[] } {
  // A component is its name and its directory: one renamed in place is a new component, so its old name is free for another.
  const at = (catalog: Catalog, one: Component) => catalog.components.some((c) => c.dir === one.dir && c.descriptor.name === one.descriptor.name)
  const kept: Component[] = []
  const gone: Component[] = []
  for (const c of base.components) (at(merged, c) ? kept : gone).push(c)
  kept.push(...merged.components.filter((c) => !at(base, c)))
  return { catalog: checked(kept, sharedNames(kept)), gone }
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
  readonly descriptor: string
  readonly checks: number
}

/** What a merge runs, and what it does not. */
export interface Selection {
  /** The paths the merge changes, which chose the checks. */
  readonly changed: readonly string[]
  /** The root checks selected, in the config's order. */
  readonly root: readonly MergeCheck[]
  /** The names of the components the changed paths touch, at the base tip or in the merged tree, sorted. Empty where `components` is off. */
  readonly touched: readonly string[]
  /** Each component with checks selected, by name. */
  readonly components: readonly ComponentChecks[]
  /** The identities of the configured checks not selected, root checks first. */
  readonly skipped: readonly string[]
  readonly gone: readonly Gone[]
  /** Every identity a check or a setup of this merge has, selected or not, one-line: what an `ATELIER_SKIP` reason is read against. */
  readonly identities: readonly string[]
}

/** Why no selection could be made: the descriptors of the merged tree, or of the base tip, are not valid. */
export interface Invalid {
  readonly invalid: "merged" | "base"
  readonly problems: readonly Problem[]
}

/** The base tip's merge policy: whether components are on, and its root checks. */
export interface Policy {
  readonly components: boolean
  readonly checks: readonly MergeCheck[]
  /** The files the policy is written in: a change to one runs every check. */
  readonly files: readonly string[]
}

function componentIdentities(c: Component): string[] {
  const ids = c.descriptor.checks.map((check) => oneLine(checkId(c, check)))
  if (c.descriptor.setup.length) ids.push(setupId(c.descriptor.name))
  return ids
}

function identities(policy: Policy, catalog: Catalog): string[] {
  const ids = [...policy.checks.map((c) => oneLine(c.id)), ...catalog.components.flatMap(componentIdentities)]
  return [...new Set(ids)].sort()
}

/**
 * A problem for each root check whose identity is also a component check's
 * or setup's, and for each identity two components share, which
 * `ATELIER_SKIP` could then not tell apart.
 */
function clashes(policy: Policy, catalog: Catalog): Problem[] {
  const problems: Problem[] = []
  const owner = new Map<string, string>()
  for (const c of catalog.components)
    for (const id of componentIdentities(c)) {
      const other = owner.get(id)
      owner.set(id, c.descriptor.name)
      if (other !== undefined) problems.push({ file: descriptorPath(c), field: "", message: `\`${id}\` is also an identity of component \`${other}\`, so ATELIER_SKIP could not tell them apart` })
    }
  policy.checks.forEach((check, index) => {
    const id = oneLine(check.id)
    if (owner.has(id))
      problems.push({ file: PROJECT_FILE, field: `checks ${index + 1}`, message: `\`${id}\` is also a component check's or setup's identity, so ATELIER_SKIP could not tell them apart; give the root check a \`name\`` })
  })
  return problems
}

/** Whether a root check's `paths` select it for `changed`. */
function rootSelected(check: MergeCheck, changed: readonly string[], all: boolean): boolean {
  if (all || !check.paths.length) return true
  const globs = Globs.valid(check.paths)
  return changed.some((p) => globs.matches(p))
}

/**
 * The checks a merge of the tree `merged` into the base at `baseTip`, whose
 * policy is `policy`, runs, where `changed` is what `git diff --no-renames`
 * names between them. Every merge validates the merged tree's descriptors
 * this way, whether or not components are on. Git failing is an error, and
 * descriptors that do not validate are `Invalid`: neither is an empty
 * selection.
 */
export function select(git: Git, policy: Policy, baseTip: string, merged: string, changedPaths: readonly ChangedPath[]): Effect.Effect<Selection | Invalid, GitError> {
  return Effect.gen(function* () {
    const changed = changedPaths.map((p) => p.path)
    const mergedCatalog = yield* catalogAt(git, merged)
    if (!(mergedCatalog instanceof Catalog)) return { invalid: "merged", problems: mergedCatalog } satisfies Invalid
    const all = changed.some((p) => policy.files.includes(p))
    const root = policy.checks.filter((c) => rootSelected(c, changed, all))
    const skipped = policy.checks.filter((c) => !root.includes(c)).map((c) => c.id)
    if (!policy.components) return { changed, root, touched: [], components: [], skipped, gone: [], identities: identities(policy, Catalog.empty) } satisfies Selection
    const base = yield* catalogAt(git, baseTip)
    if (!(base instanceof Catalog)) return { invalid: "base", problems: base } satisfies Invalid
    const { catalog, gone } = merging(base, mergedCatalog)
    if (!(catalog instanceof Catalog)) return { invalid: "merged", problems: catalog } satisfies Invalid
    // Refused before any check runs: a reason could not tell them apart.
    const clashing = clashes(policy, catalog)
    if (clashing.length) return { invalid: "merged", problems: clashing } satisfies Invalid
    // The base's components and the merged tree's, by name, so one the branch removes is touched too.
    const touched = [...new Set([...base.touched(changed), ...mergedCatalog.touched(changed)].map((c) => c.descriptor.name))].sort()
    const chosen = catalog.selected(changed, all)
    for (const c of catalog.components) {
      const picked = chosen.find((x) => x.component.descriptor.name === c.descriptor.name)?.checks ?? []
      for (const check of c.descriptor.checks) if (!picked.includes(check)) skipped.push(checkId(c, check))
    }
    const components = chosen.map(({ component, checks }) => ({
      name: component.descriptor.name,
      dir: component.dir,
      setup: component.descriptor.setup,
      checks: checks.map((check) => ({ id: checkId(component, check), run: check.run, cwd: resolve(component.dir, check.cwd ?? ".") as string })),
    }))
    // A component moved elsewhere runs from there, so only one the merged tree no longer holds by its name is gone.
    const left = gone
      .filter((c) => c.descriptor.checks.length && !catalog.get(c.descriptor.name))
      .map((c) => ({ name: c.descriptor.name, descriptor: descriptorPath(c), checks: c.descriptor.checks.length }))
    return { changed, root, touched, components, skipped, gone: left, identities: identities(policy, catalog) } satisfies Selection
  })
}

/** The identities of the checks a selection runs, in the order they run. */
export function selectedIds(s: Selection): string[] {
  return [...s.root.map((c) => c.id), ...s.components.flatMap((c) => c.checks.map((x) => x.id))]
}

export { GitError }
