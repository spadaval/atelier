// This repository's own components, proved against what CI runs
// (atelier-8zsg). Each test declares what this checkout's `atelier.ts`
// declares, with the documents it names, in a scratch repository, and asks
// `atelier affected` what a change touches and `atelier review` what the
// brief says.
//
// The changes are the cases of scripts/ci-jobs.test.sh, read from that file,
// so CI's path rules and the components are compared case by case. Where the
// two differ on purpose the difference is listed in DIFFERENCES with its
// reason; a difference that is not listed, or one listed that no longer
// holds, fails the test.
import { afterEach, expect, test } from "bun:test"
import { Effect } from "effect"
import { readFileSync } from "node:fs"
import { join, normalize } from "node:path"
import { claim, itemPath, openReview, submit } from "@atelier/core"
import { registerSdk } from "../../workflows/src/sdk.ts"
import type { ComponentSpec } from "../../core/src/define.ts"
import { Fixture } from "../../core/test/fixture.ts"
import { commitOn, detached, ok, withBody } from "../../core/test/harness.ts"
import { run } from "../src/main.ts"

const ROOT = join(import.meta.dir, "../../../..")

const EVALS = "agent-factory-evals"
const TS = "atelier-ts"
/** Inside TS, and tested by the same job, so it has none in JOBS. */
const SERVER = "atelier-server"
const THREATS = "docs/architecture/server-threat-model.md"

/** The component each CI job of scripts/ci-jobs.sh tests, in the column order of scripts/ci-jobs.test.sh. */
const JOBS: readonly (readonly [string, string])[] = [
  ["evals", EVALS],
  ["ts", TS],
]

/** The components each case of scripts/ci-jobs.test.sh touches, by name, in its order. */
const CASES: readonly (readonly [string, readonly string[]])[] = [
  ["markdown-at-root", []],
  ["markdown-in-docs", []],
  ["server-document", [TS, SERVER]],
  ["agent-instructions", [TS]],
  ["item-markdown", []],
  ["item-artifacts", []],
  ["mission-markdown", []],
  ["mission-artifacts", []],
  ["markdown-and-records", []],
  ["project", [TS]],
  ["project-and-records", [TS]],
  ["policy-converter", [TS]],
  ["workflow-policy", []],
  ["github-workflow", []],
  ["script", []],
  ["markdown-and-code", [EVALS, TS]],
  ["server-api-types", [EVALS, TS, SERVER]],
  ["ts-server-api-index", [EVALS, TS, SERVER]],
  ["ts-service", [EVALS, TS, SERVER]],
  ["ci-jobs-script", []],
  ["ci-jobs-test", [TS]],
  ["other-workflow", []],
  ["ts-package-manifest", [EVALS, TS]],
  ["ts-manifest", [EVALS, TS]],
  ["ts-bun-version", [EVALS, TS]],
  ["ts-server", [EVALS, TS, SERVER]],
  ["ts-core", [EVALS, TS]],
  ["ts-lockfile", [EVALS, TS]],
  ["ts-cli", [EVALS, TS]],
  // The server watches the build file: its flags keep a clone's .env out of the built server.
  ["ts-build", [EVALS, TS, SERVER]],
  ["ts-install", [EVALS, TS]],
  ["ts-readme", [EVALS, TS]],
  ["ts-guidance", [EVALS, TS]],
  ["ts-parity-record", [EVALS, TS]],
  ["pi-extension", [TS]],
  ["eval-scenario", [EVALS]],
]

const CI_ITSELF = "CI runs every job when its own workflow or routing changes; that is CI's rule, not a component's"

/** Where CI's answer for a job and the components' answer differ, by case and job, with why. */
const DIFFERENCES: readonly (readonly [string, string, string])[] = [
  ["github-workflow", "evals", CI_ITSELF],
  ["github-workflow", "ts", CI_ITSELF],
  ["ci-jobs-script", "evals", CI_ITSELF],
  ["ci-jobs-script", "ts", CI_ITSELF],
]

await registerSdk(false)
const { components }: { components: readonly ComponentSpec[] } = (await import("../../../../atelier.ts")).default
/** The documents `c` declares, from the repository's root. */
const documents = (c: ComponentSpec) => [...new Set([...(c.review?.docs ?? []), ...(c.docs ?? []).map((d) => d.path)].map((d) => normalize(join(c.dir, d))))]

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

/** A scratch repository with no root merge check that declares this checkout's components and holds the documents they name. */
function dogfood(): Fixture {
  const f = new Fixture({ components })
  fixtures.push(f)
  for (const c of components) {
    f.write(`${c.dir}/README.md`, "Read me.\n")
    for (const p of documents(c)) f.write(p, readFileSync(join(ROOT, p), "utf8"))
  }
  f.mission("t-m", { lead: "lead-thread" })
  f.commit("Declare this repository's components")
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
    // A comment line, so a changed atelier.ts still loads.
    f.write(p, `${before}${p.endsWith(".ts") ? "//" : "#"} change\n`)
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

test("this repository declares its three subsystems", () => {
  expect(components.map((c) => [c.name, c.dir])).toEqual([
    [TS, "ts"],
    [SERVER, "ts/packages/server"],
    [EVALS, "evals/agent-factory"],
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
    // No component here has a merge check, so none runs.
    if (runs.length || total !== "Merge checks: 0 run, 0 skipped, of 0 configured") wrong.push(`${c.name}: ${JSON.stringify(runs)}, ${total}`)
    if (touched.includes(SERVER) && !c.jobs.has("ts")) wrong.push(`${c.name}: touches ${SERVER}, and CI runs no ts job`)
    for (const [job, component] of JOBS) {
      const ours = touched.includes(component)
      const ci = c.jobs.has(job)
      const listed = DIFFERENCES.some(([n, j]) => n === c.name && j === job)
      if (ours !== ci !== listed) wrong.push(`${c.name}: the ${job} job ${listed ? "no longer differs" : "differs"}: CI runs it ${ci}, the components say ${ours}`)
    }
  }
  expect(wrong).toEqual([])
}, 60_000)

test("a component renamed in atelier.ts touches both its names, and the TypeScript tool, whose test reads the file", async () => {
  const f = dogfood()
  f.git("checkout", "-q", "-B", "rename", "master")
  f.write("atelier.ts", f.config.replace(`"name": "${EVALS}"`, '"name": "evals"'))
  f.commit("Rename the evals")
  const r = await cli(f.dir, "t1", "affected", "master", "HEAD")
  expect(r.code).toBe(0)
  expect(r.out).toContain("\nComponents: agent-factory-evals, atelier-ts, evals\n")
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
  const text = await brief(f, ["ts/packages/server/src/api/MissionPage.ts", "ts/packages/core/src/view.ts"])
  const names = [EVALS, TS, SERVER]
  expect([...listed(text)].sort()).toEqual([...names].sort())
  const base = f.git("rev-parse", "master").slice(0, 12)
  for (const c of components) {
    expect(text).toContain(`\n- ${c.name}, in ${c.dir}/: ${c.lifecycle}.`)
    expect(c.review?.guidance).toBeTruthy()
    expect(text).toContain(`\n  Guidance: ${c.review!.guidance!.trim()}\n`)
    expect(documents(c).length).toBeGreaterThan(0)
    for (const doc of documents(c)) {
      expect(text).toMatch(new RegExp(`\\n    (design: |threat model: )?git show ${base}:${doc.replaceAll(".", "\\.")}\\n`))
      expect(f.git("cat-file", "-t", `${base}:${doc}`)).toBe("blob")
    }
  }
})

test("the brief of a change to the server names its threat model, and one to the command does not", async () => {
  const shown = (f: Fixture) => `\n    threat model: git show ${f.git("rev-parse", "master").slice(0, 12)}:${THREATS}\n`
  // The last two are core's: who trusts a clone, and which commit is the base.
  for (const path of ["ts/packages/server/src/server.ts", "ts/service/install.sh", "ts/packages/core/src/trust.ts", "ts/packages/core/src/base.ts"]) {
    const f = dogfood()
    expect(await brief(f, [path])).toContain(shown(f))
  }
  const f = dogfood()
  const text = await brief(f, ["ts/packages/cli/src/main.ts", "ts/packages/core/src/view.ts"])
  expect(listed(text).sort()).toEqual([EVALS, TS])
  expect(text).not.toContain(THREATS)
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
