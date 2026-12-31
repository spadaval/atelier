// `atelier.ts` as the commands meet it (atelier-uckh): which command refuses
// an untrusted clone or a file that does not load, whose file runs, and how
// often. The loader's own rules are in core/test/project.test.ts and the
// base's in core/test/base.test.ts.
import { afterAll, beforeEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Git, LOAD_SECONDS, projectAtBase } from "@atelier/core"
import type { ProjectDefinition } from "../../core/src/define.ts"
import { FORGE, Fixture, projectText } from "../../core/test/fixture.ts"

const CLI = join(import.meta.dir, "../src/main.ts")
const ROOT = join(import.meta.dir, "../../../..")
const scratch = mkdtempSync(join(tmpdir(), "atelier-commands-"))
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
/** The files that ran, in order. */
const ran = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [])

function fixture(text: string, trusted = true) {
  const f = new Fixture(text)
  fixtures.push(f)
  if (!trusted) f.git("config", "--unset", "atelier.trust")
  return f
}

function cli(dir: string, args: readonly string[], env: Record<string, string> = {}) {
  const { ATELIER_TRUST_EXTENSIONS: _trust, ATELIER_SKIP: _skip, ...rest } = process.env
  const p = Bun.spawnSync([process.execPath, CLI, ...args, "--thread", "impl"], { cwd: dir, stdout: "pipe", stderr: "pipe", env: { ...rest, ...env } })
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() }
}
const HOOK = ["check", "--hook", "pre-commit"]

// The cutover (atelier-mob2) deletes this test with .atelier/config.toml,
// which the released binary reads until then.
test("this repository's atelier.ts says what its .atelier/config.toml says", async () => {
  const toml = Bun.TOML.parse(readFileSync(join(ROOT, ".atelier/config.toml"), "utf8")) as Record<string, any>
  const f = fixture(readFileSync(join(ROOT, "atelier.ts"), "utf8"))
  const { project } = await Effect.runPromise(projectAtBase(new Git(f.dir), {}))
  const { schema_version, slug, base_branch, forge, merge_check, ...others } = toml
  expect(others).toEqual({})
  expect(schema_version).toBe(3)
  expect(project.config).toEqual({ slug, baseBranch: base_branch, branchPrefix: "", forgeRemote: forge.remote, forgeProvider: forge.provider, ciWorkflow: forge.ci_workflow })
  expect(project.checks).toEqual(merge_check)
  expect(project.components).toBe(false)
})

describe("a clone that has not run `atelier trust`", () => {
  for (const named of [true, false])
    test(`is refused in one line naming it, runs nothing, and works once trusted, with its base ${named ? "named" : "not named"} by Git`, () => {
      const f = fixture(logging("base"), false)
      f.item("t-a").commit("File t-a")
      f.git("branch", "backlog/records")
      if (!named) f.git("config", "--unset", "atelier.base")
      for (const args of [["status"], HOOK, ["merge", "backlog/records"], ["check"], ["list"], ["start", "t-a"], ["prune"]]) {
        const r = cli(f.dir, args)
        const said = (r.out + r.err).trim()
        expect({ args, code: r.code, lines: said.split("\n").length }).toEqual({ args, code: 1, lines: 1 })
        expect(said).toContain("`atelier trust`")
      }
      expect(cli(f.dir, ["--help"])).toMatchObject({ code: 0, err: "" })
      const guide = cli(f.dir, ["guide"])
      expect(guide.code).toBe(0)
      expect(guide.out).toContain("the project's own was not read")
      const trusted = cli(f.dir, ["trust"])
      expect(trusted.code).toBe(0)
      expect(trusted.out.includes("Recorded master")).toBe(!named)
      expect(ran()).toEqual([])

      expect(cli(f.dir, ["status"]).code).toBe(0)
      expect(cli(f.dir, HOOK)).toEqual({ code: 0, out: "", err: "" })
      expect(new Set(ran())).toEqual(new Set(["base"]))
      expect(cli(f.dir, ["trust", "--revoke"]).code).toBe(0)
      expect(cli(f.dir, ["status"]).err).toContain("run `atelier trust`")
    })
})

test("only the chosen base's atelier.ts runs in trust, status and check, though HEAD's and another remote's throw", () => {
  const f = fixture(logging("base", { forge: FORGE }), false)
  f.git("config", "--unset", "atelier.base")
  for (const [remote, branch] of [["origin", "master"], ["other", "trunk"]] as const) {
    f.git("checkout", "-q", "--detach", "master")
    if (remote === "other") f.write("atelier.ts", logging(remote, { base: branch }, 'throw new Error("the losing remote ran")')).commit("Another project")
    f.git("update-ref", `refs/remotes/${remote}/${branch}`, "HEAD")
    f.git("symbolic-ref", `refs/remotes/${remote}/HEAD`, `refs/remotes/${remote}/${branch}`)
  }
  f.git("checkout", "-q", "-b", "t-a1", "master")
  f.write("atelier.ts", logging("HEAD", {}, 'throw new Error("HEAD ran")')).commit("Edit the project")
  expect(cli(f.dir, ["trust"]).code).toBe(0)
  expect(ran()).toEqual([])
  // Once for each command, however many of its steps read the project.
  for (const [i, command] of ["status", "check"].entries()) {
    expect(cli(f.dir, [command])).toMatchObject({ code: 0, err: "" })
    expect(ran()).toEqual(Array(i + 1).fill("base"))
  }
})

describe("a base's atelier.ts that does not load", () => {
  const cases: readonly (readonly [string, string, string])[] = [
    ["throws", 'throw new Error("surprise")\n', "surprise"],
    ["imports a package", `import "lodash"\n${projectText()}`, 'unsupported package "lodash"'],
    ["exports the wrong shape", "export default { slug: 3 }\n", "its default export is not a project"],
    ["never returns", "for (;;) {}\n", `within ${LOAD_SECONDS} seconds`],
  ]
  test.each(cases)("one that %s refuses status, the hook and merge, naming the file and commit, and trust can be taken back", async (_name, text, says) => {
    const f = fixture(text)
    f.git("branch", "backlog/records")
    const tip = f.git("rev-parse", "--short=12", "master")
    // Side by side, so that a file that hangs costs its limit once.
    const refused = await Promise.all(
      [["status"], HOOK, ["merge", "backlog/records"]].map(async (args) => {
        const p = Bun.spawn([process.execPath, CLI, ...args, "--thread", "impl"], { cwd: f.dir, stdout: "pipe", stderr: "pipe" })
        const said = (await new Response(p.stdout).text()) + (await new Response(p.stderr).text())
        return { args, code: await p.exited, said }
      }),
    )
    for (const { args, code, said } of refused) {
      expect({ args, code }).toEqual({ args, code: 1 })
      expect(said).toContain(`atelier.ts at ${tip} does not load: `)
      expect(said).toContain(says)
    }
    expect(cli(f.dir, ["trust", "--revoke"]).code).toBe(0)
    expect(cli(f.dir, ["status"]).err).toContain("run `atelier trust`")
    expect(cli(f.dir, ["trust"]).code).toBe(0)
  }, (LOAD_SECONDS + 20) * 1000)

  test("a reason passes the commit that would mend it", () => {
    const f = fixture('throw new Error("surprise")\n')
    expect(cli(f.dir, HOOK).code).toBe(1)
    expect(cli(f.dir, HOOK, { ATELIER_SKIP: "mending atelier.ts" })).toEqual({ code: 0, out: "", err: "" })
  })
})
