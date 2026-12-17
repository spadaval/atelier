// This repository's own component descriptors, proved before it opts in
// (atelier-8zsg; the opt-in is atelier-oz72). Each test copies the
// descriptors this checkout holds, and the documents they name, into a
// scratch repository that sets `components = true`, and asks `atelier
// affected` what a change touches and `atelier review` what the brief says.
// Ported from crates/atelier-cli/tests/dogfood_components.rs when the Rust
// workspace was removed (atelier-zsqd).
//
// The changes are the cases of scripts/ci-jobs.test.sh, read from that file,
// so CI's path rules and the descriptors are compared case by case. Where the
// two differ on purpose the difference is listed in DIFFERENCES with its
// reason; a difference that is not listed, or one listed that no longer
// holds, fails the test.
import { afterEach, expect, test } from "bun:test"
import { Effect } from "effect"
import { readFileSync } from "node:fs"
import { join, normalize } from "node:path"
import { claim, itemPath, openReview, submit } from "@atelier/core"
import { Fixture } from "../../core/test/fixture.ts"
import { commitOn, detached, ok, withBody } from "../../core/test/harness.ts"
import { run } from "../src/main.ts"

const ROOT = join(import.meta.dir, "../../../..")

const DESK = "desk"
const EXTENSION = "t3-extension"
const EVALS = "agent-factory-evals"
const TS = "atelier-ts"
const FRONTEND = "t3-frontend"

/** The component each CI job of scripts/ci-jobs.sh tests, in the column order of scripts/ci-jobs.test.sh. */
const JOBS: readonly (readonly [string, string])[] = [
  ["desk", DESK],
  ["extension", EXTENSION],
  ["evals", EVALS],
  ["ts", TS],
  ["frontend", FRONTEND],
]

/** The components each case of scripts/ci-jobs.test.sh touches, by name, in its order. */
const CASES: readonly (readonly [string, readonly string[]])[] = [
  ["markdown-at-root", []],
  ["markdown-in-docs", []],
  ["item-markdown", []],
  ["item-artifacts", []],
  ["mission-markdown", []],
  ["mission-artifacts", []],
  ["markdown-and-records", []],
  ["config", [TS]],
  ["config-and-records", [TS]],
  ["workflow-policy", []],
  ["github-workflow", []],
  ["script", []],
  ["skill", [EVALS, TS]],
  ["markdown-and-code", [EVALS, TS]],
  ["desk-app", [DESK, EXTENSION]],
  ["desk-api-types", [TS, DESK, EXTENSION, FRONTEND]],
  ["desk-readme", [DESK, EXTENSION]],
  ["desk-fixtures", [DESK, EXTENSION]],
  ["ts-and-desk", [EVALS, TS, DESK, EXTENSION]],
  ["t3-extension", [EXTENSION]],
  ["t3-extension-and-desk-api", [TS, DESK, EXTENSION, FRONTEND]],
  ["ci-jobs-script", []],
  ["ci-jobs-test", [TS]],
  ["other-workflow", []],
  ["t3-extension-release-script", [EXTENSION]],
  ["t3-extension-release-test", [EXTENSION]],
  ["t3-extension-test", [EXTENSION]],
  ["t3-frontend", [FRONTEND]],
  ["frontend-descriptor", [TS, FRONTEND]],
  ["extension-home", [EXTENSION, FRONTEND]],
  ["extension-mission", [EXTENSION, FRONTEND]],
  ["extension-thread", [EXTENSION, FRONTEND]],
  ["ts-package-manifest", [EVALS, TS, FRONTEND]],
  ["ts-manifest", [EVALS, TS, EXTENSION, FRONTEND]],
  ["ts-bun-version", [EVALS, TS, EXTENSION, FRONTEND]],
  ["ts-desk", [EVALS, TS, EXTENSION, FRONTEND]],
  ["ts-core", [EVALS, TS, EXTENSION]],
  ["ts-lockfile", [EVALS, TS, EXTENSION, FRONTEND]],
  ["ts-cli", [EVALS, TS]],
  ["ts-build", [EVALS, TS, EXTENSION]],
  ["ts-install", [EVALS, TS]],
  ["ts-readme", [EVALS, TS]],
  ["ts-parity-record", [EVALS, TS]],
  ["pi-extension", [TS]],
  ["ts-descriptor", [EVALS, TS]],
  ["desk-descriptor", [TS, DESK, EXTENSION]],
  ["eval-scenario", [EVALS]],
  ["skill-reference", [EVALS, TS]],
]

const EVALS_STAGE_THE_SKILL = "the evals' harness tests stage the skill from this repository, and CI runs them only when evals/ or ts/ changes"
const CI_ITSELF = "CI runs every job when its own workflow or routing changes; that is CI's rule, not a component's"

/** Where CI's answer for a job and the components' answer differ, by case and job, with why. */
const DIFFERENCES: readonly (readonly [string, string, string])[] = [
  ["skill", "evals", EVALS_STAGE_THE_SKILL],
  ["skill-reference", "evals", EVALS_STAGE_THE_SKILL],
  ["github-workflow", "extension", CI_ITSELF],
  ["github-workflow", "evals", CI_ITSELF],
  ["github-workflow", "ts", CI_ITSELF],
  ["github-workflow", "frontend", CI_ITSELF],
  ["ci-jobs-script", "extension", CI_ITSELF],
  ["ci-jobs-script", "evals", CI_ITSELF],
  ["ci-jobs-script", "ts", CI_ITSELF],
  ["ci-jobs-script", "frontend", CI_ITSELF],
]

interface Described {
  readonly name: string
  readonly dir: string
  readonly descriptor: string
  readonly lifecycle?: string
  readonly guidance?: string
  readonly docs: readonly string[]
}

const git = (...args: string[]) => {
  const p = Bun.spawnSync(["git", ...args], { cwd: ROOT, stdout: "pipe", stderr: "pipe" })
  if (!p.success) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`)
  return p.stdout.toString()
}

/** The descriptors this checkout holds, tracked or not yet added, with the documents each names. */
function components(): Described[] {
  const paths = git("ls-files", "-co", "--exclude-standard", "--", "atelier-component.toml", "**/atelier-component.toml").split("\n").filter(Boolean)
  return paths
    .map((descriptor) => {
      const dir = descriptor.includes("/") ? descriptor.slice(0, descriptor.lastIndexOf("/")) : "."
      const toml = Bun.TOML.parse(readFileSync(join(ROOT, descriptor), "utf8")) as { name: string; lifecycle?: string; review?: { guidance?: string; docs?: string[] } }
      const docs = (toml.review?.docs ?? []).map((d) => normalize(join(dir, d)))
      return { name: toml.name, dir, descriptor, lifecycle: toml.lifecycle, guidance: toml.review?.guidance, docs }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

/** A scratch repository with `components = true` and no root merge check, holding this checkout's descriptors and the documents they name. */
function dogfood(): Fixture {
  const f = new Fixture('schema_version = 3\nslug = "t"\nbase_branch = "master"\ncomponents = true\n')
  fixtures.push(f)
  f.git("config", "atelier.base", "master")
  for (const c of components()) for (const p of [c.descriptor, ...c.docs]) f.write(p, readFileSync(join(ROOT, p), "utf8"))
  f.mission("t-m", { lead: "lead-thread" })
  f.commit("Copy this repository's components")
  return f
}

/** Each `expect` line of scripts/ci-jobs.test.sh: its case, the jobs it expects to run, and the paths it changes. */
function ciCases(): { name: string; jobs: Set<string>; paths: string[] }[] {
  const script = readFileSync(join(ROOT, "scripts/ci-jobs.test.sh"), "utf8")
  return script
    .split("\n")
    .filter((l) => l.startsWith("expect "))
    .map((l) => {
      const words = l.slice("expect ".length).trim().split(/\s+/)
      const jobs = new Set(JOBS.filter((_, i) => words[i] === "true").map(([job]) => job))
      return { name: words[JOBS.length]!, jobs, paths: words.slice(JOBS.length + 1) }
    })
}

const cli = async (dir: string, thread: string, ...args: string[]) => Effect.runPromise(run([...args, "--repo", dir], { T3CODE_THREAD_ID: thread }))

/** What `atelier affected master HEAD` says of a commit on a branch from master that changes each of `paths`. */
async function affected(f: Fixture, name: string, paths: string[]) {
  f.git("checkout", "-q", "-B", name, "master")
  for (const p of paths) {
    let before = ""
    try {
      before = readFileSync(join(f.dir, p), "utf8")
    } catch {}
    // A comment line, so a changed .atelier/config.toml or descriptor still parses.
    f.write(p, before + "# change\n")
  }
  f.commit(name)
  const r = await cli(f.dir, "t1", "affected", "master", "HEAD")
  expect(`${name}: ${r.code}`).toBe(`${name}: 0`)
  const lines = r.out.split("\n")
  const listed = lines.filter((l) => l.startsWith("Components: ")).map((l) => l.slice("Components: ".length))
  expect(listed.length).toBe(1)
  const touched = listed[0] === "none touched" ? [] : listed[0]!.split(", ")
  return { touched, runs: lines.filter((l) => l.startsWith("Runs: ")), total: lines.at(-1) }
}

test("this repository describes its five subsystems", () => {
  expect(components().map((c) => [c.name, c.dir])).toEqual([
    [EVALS, "evals/agent-factory"],
    [TS, "ts"],
    [DESK, "desk"],
    [EXTENSION, "t3-extension"],
    [FRONTEND, "t3-frontend"],
  ])
})

test("every ci-jobs case touches what its components say, and CI runs the jobs that test them", async () => {
  const f = dogfood()
  const cases = ciCases()
  expect(cases.map((c) => c.name)).toEqual(CASES.map(([n]) => n))
  const wrong: string[] = []
  for (const [i, c] of cases.entries()) {
    const want = CASES[i]![1]
    const { touched, runs, total } = await affected(f, c.name, c.paths)
    if ([...touched].sort().join() !== [...want].sort().join()) wrong.push(`${c.name}: touched ${JSON.stringify(touched)}, not ${JSON.stringify(want)}`)
    // No descriptor here holds a merge check, so none runs.
    if (runs.length || total !== "Merge checks: 0 run, 0 skipped, of 0 configured") wrong.push(`${c.name}: ${JSON.stringify(runs)}, ${total}`)
    for (const [job, component] of JOBS) {
      const ours = touched.includes(component)
      const ci = c.jobs.has(job)
      const listed = DIFFERENCES.some(([n, j]) => n === c.name && j === job)
      if (ours !== ci !== listed) wrong.push(`${c.name}: the ${job} job ${listed ? "no longer differs" : "differs"}: CI runs it ${ci}, the components say ${ours}`)
    }
  }
  expect(wrong).toEqual([])
}, 60_000)

test("an edit to any descriptor touches the TypeScript tool, whose test reads it", async () => {
  const f = dogfood()
  f.git("checkout", "-q", "-B", "rename", "master")
  const text = readFileSync(join(f.dir, "desk/atelier-component.toml"), "utf8")
  f.write("desk/atelier-component.toml", text.replace('name = "desk"', 'name = "desk-app"'))
  f.commit("Rename desk")
  const r = await cli(f.dir, "t1", "affected", "master", "HEAD")
  expect(r.code).toBe(0)
  expect(r.out).toContain("\nComponents: atelier-ts, desk, desk-app, t3-extension\n")
})

const IMPL = "impl-thread"
const REVIEWER = "reviewer-thread"
const body = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Scope\n\nThis.\n\n## Report\n\nIt works.\n"

/** The brief REVIEWER gets for an item after IMPL changes `paths`. */
async function brief(f: Fixture, paths: string[]): Promise<string> {
  const id = "t-a"
  f.item(id, { mission: "t-m" })
  f.commit(`File ${id}`)
  await ok(f.dir, IMPL, (s) => claim(s, id))
  const p = itemPath(id)
  commitOn(f, id, { ...Object.fromEntries(paths.map((x) => [x, "change\n"])), [p]: withBody(f, id, p, body) }, "Change")
  await ok(f.dir, IMPL, (s) => submit(s, id))
  const wt = detached(f, id)
  await ok(wt, REVIEWER, (s) => openReview(s, id))
  const r = await cli(wt, REVIEWER, "brief", id)
  expect(r.code).toBe(0)
  return r.out
}

/** The names the brief's Component standards section lists, in order. */
function listed(text: string): string[] {
  const at = text.indexOf("\nComponent standards:")
  if (at === -1) return []
  return text
    .slice(at)
    .split("\n")
    .slice(2)
    .filter((l) => l.startsWith("- "))
    .map((l) => l.slice(2).split(",")[0]!)
}

test("the brief gives each touched subsystem's own guidance and documents", async () => {
  const f = dogfood()
  const text = await brief(f, ["desk/src/api/MissionPage.ts", "ts/packages/core/src/view.ts"])
  const names = [EVALS, TS, DESK, EXTENSION, FRONTEND]
  expect([...listed(text)].sort()).toEqual([...names].sort())
  const base = f.git("rev-parse", "master").slice(0, 12)
  for (const c of components().filter((c) => names.includes(c.name))) {
    expect(text).toContain(`\n- ${c.name}, in ${c.dir}/: ${c.lifecycle}.`)
    expect(c.guidance).toBeTruthy()
    expect(text).toContain(`\n  Guidance: ${c.guidance!.trim()}\n`)
    expect(c.docs.length).toBeGreaterThan(0)
    for (const doc of c.docs) {
      expect(text).toContain(`\n    git show ${base}:${doc}`)
      expect(f.git("cat-file", "-t", `${base}:${doc}`)).toBe("blob")
    }
  }
})

test("the brief calls the evals experimental", async () => {
  const f = dogfood()
  const text = await brief(f, ["evals/agent-factory/scenarios/x/setup.sh", "README.md"])
  expect(listed(text)).toEqual([EVALS])
  expect(text).toContain("\n- agent-factory-evals, in evals/agent-factory/: experimental. Judge whether it works;")
})

test("the brief of a docs change names no component", async () => {
  const f = dogfood()
  const text = await brief(f, ["README.md", "docs/index.md"])
  expect(text).not.toContain("Component standards")
})
