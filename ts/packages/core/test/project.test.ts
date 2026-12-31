// The one reader of `atelier.ts` (atelier-uckh): which commit's file runs,
// when none may, how a file that does not load ends, and how often one runs.
// Each file writes to a log outside the repository when it runs, so a test
// can say which ran.
import { afterAll, beforeEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ConfigError, Git, LOAD_SECONDS, Untrusted, declaredIn, findProject, openRepository, projectAtBase, resolveBase, revokeTrust, treeFiles, trust } from "../src/index.ts"
import type { ComponentSpec, ProjectDefinition } from "../src/define.ts"
import { FORGE, Fixture, projectText } from "./fixture.ts"

const scratch = mkdtempSync(join(tmpdir(), "atelier-project-test-"))
const log = join(scratch, "ran")
const fixtures: Fixture[] = []
beforeEach(() => rmSync(log, { force: true }))
afterAll(() => {
  for (const f of fixtures) f.dispose()
  rmSync(scratch, { recursive: true, force: true })
})

/** An `atelier.ts` that logs `name` when it runs, and then runs `more`. */
const logging = (name: string, over: Partial<ProjectDefinition> = {}, more = "") =>
  `import { appendFileSync } from "node:fs"\nappendFileSync(${JSON.stringify(log)}, ${JSON.stringify(name + "\n")})\n${more}\n${projectText(over)}`
const ran = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [])

function fixture(project: Partial<ProjectDefinition> | string = {}) {
  const f = new Fixture(project)
  fixtures.push(f)
  return f
}

const NO_ENV = {}
const read = (f: Fixture, env = NO_ENV) => Effect.runPromise(projectAtBase(new Git(f.dir), env))
async function refusal(f: Fixture, env = NO_ENV): Promise<Error> {
  const r = await Effect.runPromise(Effect.result(projectAtBase(new Git(f.dir), env)))
  if (r._tag === "Success") throw new Error("expected the project to be refused")
  expect(r.failure).toBeInstanceOf(ConfigError)
  return r.failure
}

describe("Git alone chooses the commit whose atelier.ts runs", () => {
  test("neither HEAD's file nor a remote's that loses the choice runs, in trust or in a read", async () => {
    const f = fixture(logging("base", { forge: FORGE }))
    f.git("config", "--unset", "atelier.trust")
    f.git("config", "--unset", "atelier.base")
    const base = f.git("rev-parse", "master")
    for (const [remote, branch] of [["origin", "master"], ["other", "trunk"]] as const) {
      f.git("checkout", "-q", "--detach", "master")
      if (remote === "other") f.write("atelier.ts", logging("other", { base: "trunk" }, 'throw new Error("the losing remote ran")')).commit("Another project")
      f.git("update-ref", `refs/remotes/${remote}/${branch}`, "HEAD")
      f.git("symbolic-ref", `refs/remotes/${remote}/HEAD`, `refs/remotes/${remote}/${branch}`)
    }
    f.git("checkout", "-q", "-b", "t-a1", "master")
    f.write("atelier.ts", logging("HEAD", {}, 'throw new Error("HEAD ran")')).commit("Edit the project")
    f.write("atelier.ts", logging("checkout", {}, 'throw new Error("the checkout ran")'))

    const git = new Git(f.dir)
    expect((await Effect.runPromise(trust(git))).base.tip).toBe(base)
    await Effect.runPromise(findProject(f.dir))
    await Effect.runPromise(resolveBase(git))
    expect(ran()).toEqual([])
    expect((await read(f)).project.commit).toBe(base)
    expect((await Effect.runPromise(openRepository(f.dir, { env: NO_ENV }))).project.commit).toBe(base)
    expect(ran()).toEqual(["base"])
  })

  test("the file's imports come from the same commit, and none of the checkout's .env or bunfig.toml applies", async () => {
    const f = fixture(`import { slug } from "./policy/slug"\n${projectText().replace('"slug": "t"', '"slug": process.env.LEAKED ?? slug')}`)
    f.write("policy/slug.ts", 'export const slug: string = "from-base"\n').commit("Policy in two files")
    f.git("checkout", "-q", "-b", "t-a1")
    f.write("policy/slug.ts", 'export const slug = "from-branch"\n').commit("Edit it")
    f.write(".env", "LEAKED=from-env\n").write("bunfig.toml", 'preload = ["./preload.ts"]\n').write("preload.ts", `${logging("preload")}`)
    const { project } = await read(f)
    expect(project.config.slug).toBe("from-base")
    expect(project.files).toEqual(["atelier.ts", "policy/slug.ts"])
    expect(ran()).toEqual([])
  })
})

describe("trust decides whether any of it runs", () => {
  test("an untrusted clone is refused in one line that names atelier trust; the environment trusts one process, and only with 1", async () => {
    const f = fixture(logging("base"))
    f.git("config", "--unset", "atelier.trust")
    for (const env of [{}, { ATELIER_TRUST_EXTENSIONS: "yes" }]) {
      const e = await refusal(f, env)
      expect(e).toBeInstanceOf(Untrusted)
      expect(e.message).toMatch(/^this clone has not trusted atelier\.ts, .*`atelier trust`$/)
    }
    expect(ran()).toEqual([])
    await read(f, { ATELIER_TRUST_EXTENSIONS: "1" })
    expect(ran()).toEqual(["base"])
  })

  test("a clone an older atelier trust wrote its slug in is trusted, a committed file never trusts, and revoking stops it", async () => {
    const f = fixture()
    f.git("config", "atelier.trust", "t")
    expect((await read(f)).project.config.slug).toBe("t")
    f.write(".gitconfig", "[atelier]\n\ttrust = true\n").commit("Trust myself")
    await Effect.runPromise(revokeTrust(new Git(f.dir)))
    expect(await refusal(f)).toBeInstanceOf(Untrusted)
    f.git("config", "atelier.trust", "false")
    expect(await refusal(f)).toBeInstanceOf(Untrusted)
  })
})

test("a trust that fails leaves the clone's config as it was", async () => {
  const f = fixture({ forge: FORGE })
  f.git("config", "--unset", "atelier.trust")
  f.git("config", "--unset", "atelier.base")
  f.git("checkout", "-q", "--detach")
  f.remove("atelier.ts").commit("Drop the project")
  f.git("update-ref", "refs/remotes/origin/master", "HEAD")
  f.git("checkout", "-q", "master")
  const config = readFileSync(join(f.dir, ".git/config"), "utf8")
  const r = await Effect.runPromise(Effect.result(trust(new Git(f.dir))))
  expect(r._tag === "Failure" && r.failure.message).toContain("has no atelier.ts")
  expect(readFileSync(join(f.dir, ".git/config"), "utf8")).toBe(config)
})

describe("a file that does not load is a refusal naming it and the base commit, never an empty project", () => {
  const cases: [string, string, string][] = [
    ["throws", 'throw new Error("boom")\n', "boom"],
    ["throws something that is no error", 'throw "boom"\n', "boom"],
    ["does not parse", "export default {\n", "syntax error while scanning atelier.ts"],
    ["imports a package", 'import x from "lodash"\nexport default x\n', 'imports unsupported package "lodash"'],
    ["computes the package it imports", 'const x = await import(["lod", "ash"].join(""))\nexport default x\n', "lodash"],
    ["imports a file outside the repository", 'import x from "../x.ts"\nexport default x\n', "escapes the repository root"],
    ["has no default export", "export const slug = 't'\n", "no default export"],
    ["exports a function", "export default () => ({})\n", "its default export is not a project"],
    ["exports a promise", "export default Promise.resolve({})\n", "its default export is not a project"],
    ["leaves out the slug", 'export default { base: "master" }\n', "slug"],
    ["has a field no project has", projectText({ extra: 1 } as object), "extra"],
    ["has a check field no check has", projectText({ checks: [{ run: "true", retries: 3 } as { run: string }] }), "retries"],
    ["has a component with no name", projectText({ components: [{ dir: "a" } as ComponentSpec] }), "name"],
    ["has a component with no directory", projectText({ components: [{ name: "a" } as ComponentSpec] }), "dir"],
    ["has a component whose name is no text", projectText({ components: [{ name: 3, dir: "a" } as unknown as ComponentSpec] }), "Expected string"],
    ["has a component field no component has", projectText({ components: [{ name: "a", dir: "a", owner: "ada" } as ComponentSpec] }), "owner"],
    ["has a lifecycle no component has", projectText({ components: [{ name: "a", dir: "a", lifecycle: "beta" } as unknown as ComponentSpec] }), "lifecycle"],
    ["has a watch that is no list", projectText({ components: [{ name: "a", dir: "a", watch: "x/**" } as unknown as ComponentSpec] }), "watch"],
    ["has a review field no review has", projectText({ components: [{ name: "a", dir: "a", review: { rubric: "x" } } as ComponentSpec] }), "rubric"],
    ["has a component's check with an unknown field", projectText({ components: [{ name: "a", dir: "a", checks: [{ run: "x", timeout: 3 } as { run: string }] }] }), "timeout"],
    ["has a component's check with no command", projectText({ components: [{ name: "a", dir: "a", checks: [{ name: "t" } as unknown as { run: string }] }] }), "run"],
    ["has a document of no known kind", projectText({ components: [{ name: "a", dir: "a", docs: [{ kind: "poem", path: "P.md" }] } as unknown as ComponentSpec] }), "kind"],
    ["has a bare userFacing flag", projectText({ components: [{ name: "a", dir: "a", userFacing: true } as unknown as ComponentSpec] }), "userFacing"],
    ["still turns components on with a key", projectText({ components: true } as object), "components"],
    ["holds a function where data belongs", 'export default { slug: "t", base: "master", checks: [{ run: () => "x" }] }\n', "its default export.checks[0].run is of type function"],
    ["ends the process", "process.exit(0)\n", "the process that loads it failed (exit 0, with no valid answer)"],
    ["loads and then fails as it exits", `process.on("exit", () => { throw new Error("late") })\n${projectText()}`, "the process that loads it failed (exit "],
    ["leaves an empty answer of its own", 'require("node:fs").writeFileSync(".answer.json", "{}")\nprocess.exit(0)\n', "the process that loads it failed (exit 0, with no valid answer)"],
  ]
  test.each(cases)("one that %s", async (_what, text, says) => {
    const f = fixture()
    f.write("atelier.ts", text).commit("Break it")
    const { message } = await refusal(f)
    expect(message).toStartWith(`atelier.ts at ${f.git("rev-parse", "--short=12", "master")} does not load: `)
    expect(message).toContain(says)
    expect(message).not.toContain(tmpdir())
    // What is wrong with the file never stands in the way of taking the trust back.
    await Effect.runPromise(revokeTrust(new Git(f.dir)))
    expect(await refusal(f)).toBeInstanceOf(Untrusted)
  })

  test.each([
    ["./.atelier/policy.ts", ".atelier/policy.ts"],
    ["./.atelier/policy", ".atelier/policy"],
    ["./.atelier/policy.toml", ".atelier/policy.toml"],
    ["./policy/../.atelier/items/t-a/more", ".atelier/items/t-a/more.ts"],
    ["./.atelier", ".atelier/index.ts"],
  ])("one that imports %s, under .atelier/, where a change needs no code review", async (spec, path) => {
    const f = fixture(`import x from ${JSON.stringify(spec)}\nexport default x\n`)
    f.write(path, path.endsWith(".toml") ? 'slug = "t"\n' : projectText()).commit("Keep policy among the records")
    expect((await refusal(f)).message).toContain(`local import ${JSON.stringify(spec)} from atelier.ts is ${path}: policy modules live outside .atelier/`)
  })

  // Bun 1.5 ends a process whose top level can never finish, and 1.4 keeps it running until the limit.
  test("one that waits for what never comes", async () => {
    const f = fixture("await new Promise(() => {})\nexport default {}\n")
    expect((await refusal(f)).message).toMatch(new RegExp(`does not load: (?:it did not finish loading within ${LOAD_SECONDS} seconds|the process that loads it failed \\(exit 13\\))$`))
  }, 30_000)

  test("one that never returns is stopped at the limit, and leaves nothing behind", async () => {
    const f = fixture("for (;;) {}\n")
    const before = readdirSync(tmpdir()).filter((n) => n.startsWith("atelier-project-")).length
    const started = performance.now()
    const { message } = await refusal(f)
    const took = (performance.now() - started) / 1000
    expect(message).toContain(`does not load: it did not finish loading within ${LOAD_SECONDS} seconds`)
    expect(took).toBeGreaterThanOrEqual(LOAD_SECONDS - 0.5)
    expect(took).toBeLessThan(LOAD_SECONDS + 5)
    expect(readdirSync(tmpdir()).filter((n) => n.startsWith("atelier-project-")).length).toBeLessThanOrEqual(before)
    // A long-lived process does not wait for it again on the next read.
    const again = performance.now()
    await refusal(f)
    expect(performance.now() - again).toBeLessThan(2000)
  }, 30_000)

  test("a symbolic link is refused, and a base with no file is no project", async () => {
    const f = fixture()
    f.write("real.ts", projectText()).remove("atelier.ts")
    Bun.spawnSync(["ln", "-s", "real.ts", join(f.dir, "atelier.ts")])
    f.commit("Link it")
    expect((await refusal(f)).message).toContain("is a symbolic link")
    f.remove("atelier.ts").commit("Drop it")
    expect((await refusal(f)).message).toContain("has no atelier.ts: this is not an Atelier repository there")
  })
})

test("a process runs one commit's file once however many reads it makes, and again when the base's file changes", async () => {
  const f = fixture(logging("first"))
  await Promise.all([read(f), read(f), Effect.runPromise(openRepository(f.dir, { env: NO_ENV }))])
  expect(ran()).toEqual(["first"])
  f.write("atelier.ts", logging("second", { slug: "u" })).commit("Rename the project")
  expect((await read(f)).project.config.slug).toBe("u")
  expect(ran()).toEqual(["first", "second"])
})

test("a change whose files are the base's gets the base's own answer, and one that differs runs only in a trusted clone", async () => {
  const f = fixture(logging("base"))
  const { project } = await read(f)
  f.git("switch", "-q", "-c", "t-a")
  f.write("notes.txt", "mine\n").commit("Work")
  const git = new Git(f.dir)
  const declared = () => Effect.runPromise(Effect.result(declaredIn(git, project, treeFiles(git, "t-a", "on t-a"), NO_ENV)))
  f.git("config", "--unset", "atelier.trust")
  // The very value, not an equal one: nothing was read again, which needs no trust.
  expect(((await declared()) as { success: unknown }).success).toBe(project)
  f.write("atelier.ts", logging("branch")).commit("Edit the project")
  expect(((await declared()) as { failure: Error }).failure).toBeInstanceOf(Untrusted)
  expect(ran()).toEqual(["base"])
  f.git("config", "atelier.trust", "true")
  expect(await declared()).toMatchObject({ success: { files: ["atelier.ts"] } })
  expect(ran()).toEqual(["base", "branch"])
})
