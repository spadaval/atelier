import { afterEach, expect, test } from "bun:test"
import { Effect } from "effect"
import { newProgram, openProject, programWorkflows } from "@atelier/workflows"
import { join } from "node:path"
import { LinkFixture } from "../../../examples/project-links/fixture.ts"
import { parseConfig } from "../../server/src/config.ts"
import { programs } from "../../server/src/programs.ts"
import { UsageError, run } from "../src/main.ts"

const fixtures: LinkFixture[] = []
afterEach(() => { for (const f of fixtures.splice(0)) f.dispose() })

test("two same-basename repositories complete the outside-Git CLI trial, including the old failure and repairs", () => {
  const r = Bun.spawnSync([process.execPath, join(import.meta.dir, "../../../examples/project-links/run.ts")], { stdout: "pipe", stderr: "pipe" })
  expect(r.stderr.toString()).toBe("")
  expect(r.exitCode).toBe(0)
  for (const label of ["Before:", "Control:", "After:", "New folder:", "Move:", "Duplicate:", "Rename:", "Revoke:"]) expect(r.stdout.toString()).toContain(label)
}, 30000)

test("open documents its grammar, rejects unrelated options and exposes only the fixed denial", async () => {
  expect((await Effect.runPromise(run(["open", "--help"], {}))).out).toContain("@mission/<mission-id>")
  expect((await Effect.runPromise(run(["help", "open"], {}))).out).toContain("read:false")
  for (const args of [["open"], ["open", "atelier://kite/a.md", "extra"], ["open", "atelier://kite/a.md", "--at", "HEAD"], ["open", "atelier://kite/a.md", "--repo", "."], ["status", "--sources", "/unused"]]) {
    const result = await Effect.runPromise(Effect.result(run(args, {})))
    expect(result._tag).toBe("Failure")
    if (result._tag === "Failure") expect(result.failure).toBeInstanceOf(UsageError)
  }
  expect(await Effect.runPromise(run(["open", "atelier://kite/secret.md", "--json"], { ATELIER_TRUST_EXTENSIONS: "1" }))).toEqual({ code: 1, out: JSON.stringify({ ok: false, kind: "denied", message: "Project document access is not granted." }, null, 2) })
})

test("JSON and text denials after success withhold the project, path, commit, content and raw errors", async () => {
  const f = new LinkFixture()
  fixtures.push(f)
  const store = openProject({ root: f.radio, workflows: programWorkflows, actor: "fictional-reader" })
  store.create("program", { id: "p-radio", data: newProgram("Fictional radio", { direction: "One dusk call" }) })
  f.commit()
  f.git(f.radio, "remote", "add", "origin", "https://example.invalid/fiction/kite.git")
  f.git(f.radio, "config", "atelier.trust", "true")
  const config = parseConfig({ caller: "fixture", program_repos: [{ path: f.radio, branch: "main" }] }, join(f.outside, "desk.toml"))
  const summary = () => programs("project", f.radio, config.programRepos[0], "fixture")
  expect(await summary()).toMatchObject({ enabled: true, programs: [{ title: "Fictional radio" }] })
  const args = ["open", "atelier://kite/docs/Power%20plan.md", "--sources", f.sources]
  expect((await Effect.runPromise(run(args, {}))).code).toBe(0)
  f.bind([])
  expect(await Effect.runPromise(run(args, { ATELIER_TRUST_EXTENSIONS: "1" }))).toEqual({ code: 1, out: "Project document access is not granted." })
  const result = await Effect.runPromise(run([...args, "--json"], {}))
  expect(JSON.parse(result.out)).toEqual({ ok: false, kind: "denied", message: "Project document access is not granted." })
  expect(await summary()).toMatchObject({ enabled: true, programs: [{ title: "Fictional radio" }] })
})
