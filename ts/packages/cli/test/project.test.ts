// `atelier.ts` as the commands meet it (atelier-uckh): which command refuses
// an untrusted clone or a file that does not load, whose file runs, and how
// often. The loader's own rules are in core/test/project.test.ts and the
// base's in core/test/base.test.ts.
import { afterAll, beforeEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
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

function cli(dir: string, args: readonly string[], env: Record<string, string> = {}, thread = "impl") {
  const { ATELIER_TRUST_EXTENSIONS: _trust, ATELIER_SKIP: _skip, ...rest } = process.env
  const p = Bun.spawnSync([process.execPath, CLI, ...args, "--thread", thread], { cwd: dir, stdout: "pipe", stderr: "pipe", env: { ...rest, ...env } })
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
  // The checkout's file is the base's, so `check` runs neither twice.
  f.write("notes.txt", "mine\n").commit("Work on the branch")
  expect(cli(f.dir, ["trust"]).code).toBe(0)
  expect(ran()).toEqual([])
  // Once for each command, however many of its steps read the project.
  for (const [i, command] of ["status", "check"].entries()) {
    expect(cli(f.dir, [command])).toMatchObject({ code: 0, err: "" })
    expect(ran()).toEqual(Array(i + 1).fill("base"))
  }
  // Once it differs, `status` still runs the base's alone, and `check`, which reads the checkout's, says which file is broken.
  f.write("atelier.ts", logging("HEAD", {}, 'throw new Error("HEAD ran")')).commit("Edit the project")
  rmSync(log)
  expect(cli(f.dir, ["status"]).code).toBe(0)
  expect(ran()).toEqual(["base"])
  const checked = cli(f.dir, ["check"])
  expect(checked.code).toBe(1)
  expect(checked.out).toContain("The atelier.ts of the checkout is not valid:\n  atelier.ts: it does not load: HEAD ran")
  expect(ran()).toEqual(["base", "base", "HEAD"])
})

describe("a branch's own atelier.ts runs only where it, or a file it imports, differs from the base's", () => {
  // The two files log apart, and the component is the imported one's.
  const PART = { name: "web", dir: "web", checks: [{ name: "tests", run: "true" }] }
  const part = (name: string, more = "") => `import { appendFileSync } from "node:fs"\nappendFileSync(${JSON.stringify(log)}, ${JSON.stringify(name + "\n")})\n${more}\nexport default ${JSON.stringify(PART)}\n`
  const importing = `import web from "./web/component"\n${logging("base").replace('"base": "master"', '"base": "master", "components": [web]')}`

  /** A clone with t-a approved on its branch, which holds `files`, and t-b on another in review; HEAD is on t-a. */
  function delivered(files: Record<string, string>) {
    const f = fixture(importing)
    f.write("web/component.ts", part("part")).mission("t-m", { lead: "lead" }).item("t-a", { mission: "t-m" }).commit("Set up")
    const as = (thread: string, ...args: string[]) => {
      const r = cli(f.dir, args, {}, thread)
      expect({ args, code: r.code, said: r.code ? r.out + r.err : "" }).toEqual({ args, code: 0, said: "" })
      return r.out
    }
    as("impl", "start", "t-a")
    f.git("switch", "-q", "t-a")
    for (const [p, t] of Object.entries(files)) f.write(p, t)
    const record = join(f.dir, ".atelier/items/t-a/item.md")
    writeFileSync(record, `${readFileSync(record, "utf8").replace("- [ ]", "- [x]")}\n## Report\n\nIt works.\n`)
    f.git("add", "-A")
    rmSync(log, { force: true })
    return { f, as }
  }

  test("status, affected, review and the hook on a branch whose files are the base's load only the base's", () => {
    const { f, as } = delivered({ "web/page": "changed\n" })
    const only = () => {
      expect(ran()).toEqual(["part", "base"])
      rmSync(log)
    }
    expect(cli(f.dir, HOOK)).toEqual({ code: 0, out: "", err: "" })
    only()
    f.commit("Build t-a")
    as("impl", "submit", "t-a")
    rmSync(log)
    expect(as("impl", "affected")).toContain("Runs: web:tests")
    only()
    expect(as("reviewer", "review", "t-a")).toContain("- web, in web/.")
    only()
    const review = f.git("ls-files", "--full-name", ".atelier/items/t-a/reviews/")
    writeFileSync(join(f.dir, review), readFileSync(join(f.dir, review), "utf8").replace(/\n---\n[\s\S]*$/, "\n---\n\n## Summary\n\nI read the change and ran its tests.\n"))
    as("reviewer", "verdict", "approve")
    rmSync(log)
    expect(as("impl", "status")).toContain("  web:tests")
    only()
  }, 30_000)

  test("a branch that edits the imported file has its own run too, and one that throws is refused by name", () => {
    const { f, as } = delivered({ "web/component.ts": part("branch") })
    expect(cli(f.dir, HOOK).code).toBe(0)
    expect(ran()).toEqual(["part", "base", "branch", "base"])
    f.commit("Build t-a")
    rmSync(log)
    as("impl", "affected")
    expect(ran()).toEqual(["part", "base", "branch", "base"])
    f.write("web/component.ts", part("branch", 'throw new Error("broken part")')).git("add", "-A")
    const hook = cli(f.dir, HOOK, { ATELIER_SKIP: "on purpose" })
    expect(hook.code).toBe(1)
    expect(hook.out).toContain("The atelier.ts of the index is not valid:\n  atelier.ts: it does not load: broken part")
    f.commit("Break it")
    const affected = cli(f.dir, ["affected"])
    expect(affected.code).toBe(1)
    expect(affected.out).toContain("merged into master, t-a leaves components or merge checks that are not valid:\n  atelier.ts: it does not load: broken part")
  }, 30_000)
})

describe("the commit that brings the first atelier.ts", () => {
  /** A repository with no project on its base, whose index adds `text`. */
  function bringing(text: string, trusted: boolean, named = true) {
    const f = fixture(projectText(), trusted)
    f.git("checkout", "-q", "--orphan", "bare")
    f.git("rm", "-rqf", ".")
    f.write("README.md", "hello\n").commit("Before Atelier")
    f.git("branch", "-f", "master", "bare")
    if (named) f.git("switch", "-q", "-c", "convert", "master")
    else f.git("config", "--unset", "atelier.base")
    f.write("atelier.ts", text).git("add", "-A")
    return f
  }

  for (const named of [true, false])
    test(`passes the hook with its base ${named ? "named" : "not named"} by Git, checked where the clone is trusted and said not to be where it is not`, () => {
      expect(cli(bringing(logging("first"), true, named).dir, HOOK)).toEqual({ code: 0, out: "", err: "" })
      expect(ran()).toEqual(["first"])
      const broken = cli(bringing('throw new Error("first and broken")\n', true, named).dir, HOOK)
      expect(broken.code).toBe(1)
      expect(broken.out).toContain("it does not load: first and broken")
      rmSync(log)
      const untrusted = cli(bringing(logging("first"), false, named).dir, HOOK)
      expect(untrusted).toMatchObject({ code: 0, err: "" })
      expect(untrusted.out).toContain("so the one in this commit was not run")
      expect(ran()).toEqual([])
    })

  test("passes again for the branch's next commit, and is still refused where the index holds none", () => {
    const f = bringing(logging("first"), true)
    f.commit("Convert")
    f.write("more.txt", "x\n").git("add", "-A")
    expect(cli(f.dir, HOOK).code).toBe(0)
    f.git("rm", "-qf", "atelier.ts")
    const none = cli(f.dir, HOOK)
    expect(none.code).toBe(1)
    expect(none.out).toContain("this is not an Atelier repository there")
  })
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
