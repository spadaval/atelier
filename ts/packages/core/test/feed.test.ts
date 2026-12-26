// Text given to Git on its stdin: it arrives whole, and leaves no descriptor
// open behind it. One left for the garbage collector closes at any later
// time, which failed another file's test of its own descriptors.
import { afterEach, expect, test } from "bun:test"
import { Effect } from "effect"
import { readdirSync } from "node:fs"
import { Git } from "../src/git.ts"
import { git as boundedGit } from "../src/project-source.ts"
import { Fixture } from "./fixture.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})
function fixture() {
  const f = new Fixture()
  fixtures.push(f)
  f.write("a.txt", "one\n").commit("Add a.txt")
  return f
}

const runners = (dir: string) => ({
  "Git.text": (args: string[], input: string) => Effect.runPromise(new Git(dir).text(args, input)),
  "the bounded read": async (args: string[], input: string) => new TextDecoder().decode(await boundedGit(dir, args, 64 * 1024 * 1024, input)),
})

for (const name of ["Git.text", "the bounded read"] as const) {
  test.skipIf(process.platform !== "linux")(`${name} leaves no descriptor open once Git has exited`, async () => {
    const run = runners(fixture().dir)[name]
    const open = () => readdirSync("/proc/self/fd").length
    await run(["cat-file", "--batch-check"], "HEAD\n")
    const before = open()
    for (let i = 0; i < 10; i++) await run(["cat-file", "--batch-check"], "HEAD\n")
    expect(open()).toBe(before)
  })

  test(`${name} takes more input than a pipe holds while Git answers it, and none`, async () => {
    const run = runners(fixture().dir)[name]
    const lines = 10_000
    const answers = (await run(["cat-file", "--batch-check"], "HEAD:a.txt\n".repeat(lines))).split("\n")
    expect(answers).toHaveLength(lines + 1)
    expect(new Set(answers.slice(0, -1)).size).toBe(1)
    expect(await run(["cat-file", "--batch-check"], "")).toBe("")
  })

  test(`${name} judges Git by its status when it exits without reading its input`, async () => {
    const run = runners(fixture().dir)[name]
    const long = "x\n".repeat(1024 * 1024)
    expect(await run(["rev-parse", "--is-inside-work-tree"], long)).toBe("true\n")
    await expect(run(["no-such-command"], long)).rejects.toThrow()
  })
}
