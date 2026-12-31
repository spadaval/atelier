// Writes a repository's `atelier.ts` from its `.atelier/config.toml` and
// `atelier-component.toml` files (atelier-mob2). Once per repository:
//
//   bun scripts/cutover/convert_policy.ts <checkout>
//
// It reads the checkout, writes that one file and deletes nothing: it prints
// the `git rm` that belongs in the same commit, and the old files' comments,
// which it does not carry over. An `atelier.ts` whose record kinds are
// `export const workflows` keeps them, inside the project it now exports. It
// refuses one that already has a default export, a field it does not know,
// and a base or forge remote other than the one Git names in the clone,
// since such a file would stop every command.
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

type Table = Record<string, unknown>

const CONFIG = ".atelier/config.toml"
const DESCRIPTOR = "atelier-component.toml"

function stop(why: string): never {
  console.error(`convert_policy: ${why}`)
  process.exit(1)
}

const [root, ...extra] = process.argv.slice(2)
if (!root || extra.length) stop("name one checkout: bun scripts/cutover/convert_policy.ts <checkout>")

const git = (...args: string[]) => {
  const r = Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "pipe" })
  return { code: r.exitCode, out: r.stdout.toString().replace(/\n$/, ""), err: r.stderr.toString().trim() }
}

const top = git("rev-parse", "--show-toplevel")
if (top.code !== 0) stop(top.err)
const at = (path: string) => join(top.out, path)

/** The fields of `table` under their new names, in the order of `names`; `where` says what a refusal calls it. */
function renamed(where: string, table: Table, names: Record<string, string>): Table {
  const unknown = Object.keys(table).filter((k) => !(k in names))
  if (unknown.length) stop(`${where} has ${unknown.join(", ")}, which this converter does not know`)
  return Object.fromEntries(Object.entries(names).flatMap(([from, to]) => (to && table[from] !== undefined ? [[to, table[from]]] : [])))
}

const comments: string[] = []
function toml(path: string): Table {
  const text = readFileSync(at(path), "utf8")
  const said = text.split("\n").filter((l) => /^\s*#/.test(l))
  if (said.length) comments.push(`${path}:`, ...said)
  const table = Bun.TOML.parse(text) as Table
  if (table.schema_version !== 3) stop(`${path} is not schema_version 3`)
  return table
}

const CHECK = { name: "name", run: "run", cwd: "cwd", paths: "paths" }
const checksOf = (path: string, list: unknown) => ((list ?? []) as Table[]).map((c, i) => renamed(`${path}, merge_check ${i + 1},`, c, CHECK))

if (!existsSync(at(CONFIG))) stop(`${top.out} has no ${CONFIG}`)
if (existsSync(at(".atelier/workflow.toml"))) stop(".atelier/workflow.toml is there, and no repository this was written for had one: move its settings to `guidance` and `handlers` by hand (docs/product.md, \"Configuration\")")

const { components: on, merge_check, forge, ...settings } = toml(CONFIG)
const project = renamed(CONFIG, settings, { schema_version: "", slug: "slug", base_branch: "base", branch_prefix: "branchPrefix" })
if (forge) project.forge = renamed(`${CONFIG}, [forge],`, forge as Table, { provider: "provider", remote: "remote", ci_workflow: "ciWorkflow" })
const checks = checksOf(CONFIG, merge_check)
if (checks.length) project.checks = checks

// What `namedBase` in ts/packages/core/src/base.ts reads, and `disagreements` compares.
const remote = git("config", "--local", "--get", "atelier.forge").out || "origin"
const declared = (project.forge as Table | undefined)?.remote
if (declared !== undefined && declared !== remote) stop(`${CONFIG} names ${declared} as the forge's remote, and this clone reads its base from ${remote}: run \`git config atelier.forge ${declared}\` in every clone first`)
const head = git("symbolic-ref", "-q", `refs/remotes/${remote}/HEAD`)
const named = head.code === 0 ? head.out.slice(`refs/remotes/${remote}/`.length) : git("config", "--local", "--get", "atelier.base").out
if (named && named !== project.base) stop(`${CONFIG} names ${project.base} as the base, and Git names ${named}: settle which is right first`)

const descriptors = git("ls-files", "-z", "--", `:(top,glob)**/${DESCRIPTOR}`).out.split("\0").filter(Boolean).sort()
const parts = descriptors.map((path) => {
  const { merge_check, review, ...rest } = toml(path)
  const checks = checksOf(path, merge_check)
  // Declaring a component turns its checks on, which `components = true` did.
  if (checks.length && on !== true) stop(`${path} has merge checks that never ran, since ${CONFIG} does not set components = true: delete them, or set it, first`)
  return {
    ...renamed(path, { ...rest, dir: dirname(path) }, { schema_version: "", name: "name", dir: "dir", description: "description", lifecycle: "lifecycle", watch: "watch", setup: "setup" }),
    ...(checks.length ? { checks } : {}),
    ...(review ? { review: renamed(`${path}, [review],`, review as Table, { guidance: "guidance", docs: "docs" }) } : {}),
  }
})

/** `value` as TypeScript, on one line where it fits. */
function source(value: unknown, indent = ""): string {
  if (typeof value !== "object" || value === null) return JSON.stringify(value)
  const list = Array.isArray(value)
  const [open, close] = list ? ["[", "]"] : ["{ ", " }"]
  const entries = (deeper: string) => (list ? value.map((v) => source(v, deeper)) : Object.entries(value).map(([k, v]) => `${k}: ${source(v, deeper)}`))
  const flat = `${open}${entries(indent).join(", ")}${close}`
  if (indent.length + flat.length <= 100 && !flat.includes("\n")) return flat
  return `${open.trim()}\n${entries(`${indent}  `).map((e) => `${indent}  ${e},\n`).join("")}${indent}${close.trim()}`
}

let kinds = ""
if (existsSync(at("atelier.ts"))) {
  const text = readFileSync(at("atelier.ts"), "utf8")
  if (/^export default\b/m.test(text) || !/^export const workflows\b/m.test(text)) stop("atelier.ts exists, and is not a file whose record kinds are `export const workflows`: it is converted already, or needs a hand")
  kinds = text.replace(/^export const workflows\b/m, "const workflows").trim()
}

const fields = Object.entries(project).map(([k, v]) => `  ${k}: ${source(v, "  ")},\n`)
if (parts.length) fields.push(`  components: [\n${parts.map((p) => `    component(${source(p, "    ")}),\n`).join("")}  ],\n`)
if (kinds) fields.push("  workflows,\n")
writeFileSync(at("atelier.ts"), `import { ${parts.length ? "component, " : ""}defineProject } from "atelier"\n${kinds ? `${kinds}\n` : ""}\nexport default defineProject({\n${fields.join("")}})\n`)

console.log(`Wrote ${at("atelier.ts")}. In the same commit:\n  git rm ${[CONFIG, ...descriptors].join(" ")}`)
if (comments.length) console.log(`Comments not carried over:\n${comments.join("\n")}`)
