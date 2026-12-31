// scripts/cutover/convert_policy.ts on each shape of policy found on the
// first host (atelier-mob2). What it writes is loaded as every command loads
// it, and compared field by field with what the released 0.13.0 read from the
// TOML. That reader is gone from this tree, so its own source is taken from
// the commit the release was built from.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { Effect } from "effect"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Git, projectAtBase } from "@atelier/core"
import { policyOf } from "@atelier/delivery"
import { Fixture, ownText } from "../../core/test/fixture.ts"

const ROOT = join(import.meta.dir, "../../../..")
const CONVERTER = join(ROOT, "scripts/cutover/convert_policy.ts")
const CLI = join(import.meta.dir, "../src/main.ts")
const RELEASED = "e36794a426d4734239754212fd1f917317ab6974"

const scratch = mkdtempSync(join(tmpdir(), "atelier-released-"))
const fixtures: Fixture[] = []
afterAll(() => {
  for (const f of fixtures) f.dispose()
  rmSync(scratch, { recursive: true, force: true })
})

let released: {
  parseConfig: (path: string, text: string) => unknown
  parsePolicy: (text: string) => { components: boolean; checks: { run: string }[] }
  parseDescriptor: (path: string, text: string) => Record<string, unknown>
}
beforeAll(async () => {
  const tar = Bun.spawnSync(["git", "archive", RELEASED, "ts/package.json", "ts/packages/core", "ts/packages/delivery"], { cwd: ROOT })
  if (!tar.success) throw new Error(`this test reads ${RELEASED} from the repository's history: ${tar.stderr}`)
  if (!Bun.spawnSync(["tar", "-x", "-C", scratch], { stdin: tar.stdout }).success) throw new Error("tar failed")
  const packages = join(scratch, "ts/packages")
  symlinkSync(join(ROOT, "ts/packages/core/node_modules"), join(packages, "core/node_modules"))
  mkdirSync(join(packages, "delivery/node_modules/@atelier"), { recursive: true })
  symlinkSync(join(packages, "core"), join(packages, "delivery/node_modules/@atelier/core"))
  symlinkSync(join(ROOT, "ts/packages/core/node_modules/effect"), join(packages, "delivery/node_modules/effect"))
  const { parseConfig } = await import(join(packages, "core/src/records.ts"))
  const { parsePolicy } = await import(join(packages, "delivery/src/checks.ts"))
  const { parseDescriptor } = await import(join(packages, "delivery/src/components.ts"))
  released = { parseConfig, parsePolicy, parseDescriptor }
})

const CONFIG = ".atelier/config.toml"
const SETTINGS = 'schema_version = 3\nslug = "shop"\nbase_branch = "master"\n'
const FORGE = '\n[forge]\nprovider = "github"\nremote = "origin"\nci_workflow = "ci.yml"\n'

/** A repository on the old files alone, whose clone names master as its base. */
function old(files: Record<string, string>): Fixture {
  const f = new Fixture()
  fixtures.push(f)
  f.remove("atelier.ts")
  for (const [path, text] of Object.entries(files)) f.write(path, text)
  f.commit("As the released binary reads it")
  return f
}

function convert(f: Fixture) {
  const r = Bun.spawnSync([process.execPath, CONVERTER, f.dir], { stdout: "pipe", stderr: "pipe" })
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() }
}

/** Converts `f`, commits it, and compares the two readings; the `atelier.ts` it wrote. */
async function same(f: Fixture): Promise<string> {
  const toml = readFileSync(join(f.dir, CONFIG), "utf8")
  const paths = f.git("ls-files", "--", ":(glob)**/atelier-component.toml").split("\n").filter(Boolean)
  const descriptors = paths.map((path) => ({ dir: path.slice(0, path.lastIndexOf("/")), ...released.parseDescriptor(path, readFileSync(join(f.dir, path), "utf8")) }))
  const r = convert(f)
  expect(r).toMatchObject({ code: 0, err: "" })
  expect(r.out).toContain(`git rm ${[CONFIG, ...paths].join(" ")}\n`)
  const text = readFileSync(join(f.dir, "atelier.ts"), "utf8")
  f.write("atelier.ts", ownText(f.dir, "atelier.ts", text))
  f.git("rm", "-q", CONFIG, ...paths)
  f.commit("Convert")

  const { project } = await Effect.runPromise(projectAtBase(new Git(f.dir), {}))
  expect(project.config as unknown).toEqual(released.parseConfig(CONFIG, toml))
  expect(policyOf(project).checks as unknown).toEqual(released.parsePolicy(toml).checks)
  // `docs` is new with atelier.ts, and no descriptor had it.
  expect(project.components as unknown).toEqual(descriptors.map((d) => ({ ...d, docs: [] })))
  expect([project.guidance, project.handlers]).toEqual([{}, []])
  const check = Bun.spawnSync([process.execPath, CLI, "check", "--thread", "t"], { cwd: f.dir, stdout: "pipe", stderr: "pipe" })
  expect({ code: check.exitCode, said: check.exitCode ? check.stdout.toString() + check.stderr.toString() : "" }).toEqual({ code: 0, said: "" })
  return text
}

test("with neither forge, checks nor components, as most are", async () => {
  expect(await same(old({ [CONFIG]: SETTINGS }))).toBe(`import { defineProject } from "atelier"

export default defineProject({
  slug: "shop",
  base: "master",
})
`)
})

test("with a forge and its CI workflow, and one check", async () => {
  expect(await same(old({ [CONFIG]: `${SETTINGS}\n[[merge_check]]\nrun = "bun test"\n${FORGE}` }))).toBe(`import { defineProject } from "atelier"

export default defineProject({
  slug: "shop",
  base: "master",
  forge: { provider: "github", remote: "origin", ciWorkflow: "ci.yml" },
  checks: [{ run: "bun test" }],
})
`)
})

test("with a branch prefix that holds a slash", async () => {
  expect(await same(old({ [CONFIG]: `${SETTINGS}branch_prefix = "team/shop-"\n` }))).toContain('  branchPrefix: "team/shop-",\n')
})

test("with six checks whose commands redirect, quote and exclude paths, two of them the same", async () => {
  const runs = [
    `! git grep -n "TODO: \\"now\\"" -- ':!docs' ':!*.md' >/dev/null 2>&1`,
    "cd app && npm ci --silent < /dev/null > /tmp/log 2>&1 || { cat /tmp/log; exit 1; }",
    "printf '%s\\n' \"$HOME\" `date` ${X:-y} | sed 's/\\\\t/ /g'",
    "true",
    "true",
    "test \"$(git ls-files | wc -l)\" -gt 0 # é ünï",
  ]
  const f = old({ [CONFIG]: SETTINGS + runs.map((r) => `\n[[merge_check]]\nrun = ${JSON.stringify(r)}\n`).join("") })
  expect(released.parsePolicy(readFileSync(join(f.dir, CONFIG), "utf8")).checks.map((c) => c.run)).toEqual(runs)
  await same(f)
})

test("with components, every field of a descriptor, and checks scoped by name, directory and paths", async () => {
  const text = await same(
    old({
      [CONFIG]: `# Why this check.\n${SETTINGS}components = true\n\n[[merge_check]]\nname = "types"\nrun = "tsc"\ncwd = "app"\npaths = ["app/**", "!app/docs/**"]\n`,
      "app/README.md": "Read me.\n",
      "app/atelier-component.toml": `schema_version = 3
name = "web"
description = "The app"
lifecycle = "production"
watch = ["lock", "!app/docs/**"]
setup = ["npm ci"]

[review]
guidance = """
Two lines, \\
joined, and "quoted".

And another."""
docs = ["README.md"]

[[merge_check]]
name = "tests"
run = "npm test"
paths = ["app/src/**"]

[[merge_check]]
run = "npm run lint"
cwd = "."
`,
      "tools/x/run.sh": "true\n",
      "tools/x/atelier-component.toml": 'schema_version = 3\nname = "x"\n',
    }),
  )
  expect(text).toStartWith('import { component, defineProject } from "atelier"\n')
})

test("with an atelier.ts that holds only record kinds, which `atelier eval` then reads from the project", async () => {
  const f = old({
    [CONFIG]: SETTINGS,
    "atelier.ts": `import { defineModel, Schema as S } from "@atelier/workflows"

const model = defineModel({
  id: "note",
  description: "Notes.",
  schema: S.Struct({ title: S.String }),
  roles: { writer: { description: "Writes it" } },
  states: { open: { description: "Open" }, done: { description: "Finished", complete: true } },
})
export const note = model.workflow({ initial: model.states.open, transitions: [] })

// The one kind.
export const workflows = { note }
`,
  })
  const text = await same(f)
  const evaluated = Bun.spawnSync([process.execPath, CLI, "eval", "Object.keys(inspect().workflows)", "--json", "--thread", "t"], { cwd: f.dir, stdout: "pipe", stderr: "pipe" })
  expect({ code: evaluated.exitCode, err: evaluated.stderr.toString() }).toEqual({ code: 0, err: "" })
  expect(evaluated.stdout.toString()).toContain('"note"')
  expect(text).toStartWith('import { defineProject } from "atelier"\nimport { defineModel, Schema as S } from "@atelier/workflows"\n')
  expect(text).toContain("\nexport const note = model.workflow({ initial: model.states.open, transitions: [] })\n\n// The one kind.\nconst workflows = { note }\n")
  expect(text).toEndWith('\nexport default defineProject({\n  slug: "shop",\n  base: "master",\n  workflows,\n})\n')
})

test("this repository's own files, as the release reads them, are the atelier.ts that replaced them", async () => {
  // The last commit that held both; the two watch entries went with the files they name.
  const f = old({ [CONFIG]: SETTINGS })
  const files = Bun.spawnSync(["git", "ls-tree", "-r", "--name-only", RELEASED], { cwd: ROOT }).stdout.toString().split("\n")
  const own = files.filter((p) => p === CONFIG || p.endsWith("/atelier-component.toml"))
  expect(own.length).toBeGreaterThan(1)
  const show = (p: string) => Bun.spawnSync(["git", "show", `${RELEASED}:${p}`], { cwd: ROOT }).stdout.toString()
  for (const p of [...own, "ts/README.md", "evals/agent-factory/README.md", "docs/product/agent-factory.md"]) f.write(p, show(p))
  f.write(CONFIG, show(CONFIG).replace(/\n\[forge\][\s\S]*/, "\n"))
  f.commit("This repository's")
  await same(f)
})

const refused: readonly (readonly [string, Record<string, string>, string])[] = [
  ["a project already there", { "atelier.ts": 'import { defineProject } from "atelier"\nexport default defineProject({ slug: "shop", base: "master" })\n' }, "atelier.ts exists"],
  ["an atelier.ts with no record kinds", { "atelier.ts": "export const helper = 1\n" }, "atelier.ts exists"],
  ["a base Git does not name", { [CONFIG]: SETTINGS.replace("master", "main") }, "names main as the base, and Git names master"],
  ["a forge remote this clone does not use", { [CONFIG]: SETTINGS + FORGE.replace("origin", "upstream") }, "atelier.forge upstream"],
  ["a field it does not know", { [CONFIG]: `${SETTINGS}retries = 2\n` }, "retries"],
  ["a check's field it does not know", { [CONFIG]: `${SETTINGS}[[merge_check]]\nrun = "true"\ntimeout = 3\n` }, "merge_check 1, has timeout"],
  ["a component check that never ran", { "app/atelier-component.toml": 'schema_version = 3\nname = "web"\n[[merge_check]]\nrun = "true"\n' }, "never ran"],
  ["a workflow.toml", { ".atelier/workflow.toml": 'workflow = "latest"\n' }, "workflow.toml"],
]
test.each(refused)("refuses %s, and writes nothing", (_name, files, says) => {
  const f = old({ [CONFIG]: SETTINGS, ...files })
  const r = convert(f)
  expect(r.code).toBe(1)
  expect(r.err).toContain(says)
  expect(existsSync(join(f.dir, "atelier.ts"))).toBe("atelier.ts" in files)
  expect(f.git("status", "--porcelain")).toBe("")
})
