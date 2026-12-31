// Text given to Git on its stdin: it arrives whole, and leaves no descriptor
// open behind it. One left for the garbage collector closes at any later
// time, which failed another file's test of its own descriptors. Where it
// cannot be written, the child must neither wait for the rest nor take what
// it has for the whole.
import { afterEach, expect, spyOn, test } from "bun:test"
import { Effect } from "effect"
import { readdirSync } from "node:fs"
import { type Fed, feed } from "../src/feed.ts"
import { Git } from "../src/git.ts"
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

const runner = (dir: string) => (args: string[], input: string) => Effect.runPromise(new Git(dir).text(args, input))

test.skipIf(process.platform !== "linux")("Git.text leaves no descriptor open once Git has exited", async () => {
  const run = runner(fixture().dir)
  const open = () => readdirSync("/proc/self/fd").length
  await run(["cat-file", "--batch-check"], "HEAD\n")
  const before = open()
  for (let i = 0; i < 10; i++) await run(["cat-file", "--batch-check"], "HEAD\n")
  // No more: what an earlier test left may close meanwhile.
  expect(open()).toBeLessThanOrEqual(before)
})

test("Git.text takes more input than a pipe holds while Git answers it, and none", async () => {
  const run = runner(fixture().dir)
  const lines = 10_000
  const answers = (await run(["cat-file", "--batch-check"], "HEAD:a.txt\n".repeat(lines))).split("\n")
  expect(answers).toHaveLength(lines + 1)
  expect(new Set(answers.slice(0, -1)).size).toBe(1)
  expect(await run(["cat-file", "--batch-check"], "")).toBe("")
})

test("Git.text judges Git by its status when it exits without reading its input", async () => {
  const run = runner(fixture().dir)
  const long = "x\n".repeat(1024 * 1024)
  expect(await run(["rev-parse", "--is-inside-work-tree"], long)).toBe("true\n")
  await expect(run(["no-such-command"], long)).rejects.toThrow()
})

const failure = (code: string) => Object.assign(new Error(`the write failed with ${code}`), { code })

/** A child whose stdin does what is given, and what was done to it, in order. */
function standIn(write: () => number, end: () => number = () => 0) {
  const done: string[] = []
  const child: Fed = {
    stdin: { write: () => (done.push("write"), write()), end: () => (done.push("end"), end()) },
    kill: () => void done.push("kill"),
  }
  return { child, done }
}
const throwing = (e: unknown) => () => {
  throw e
}

test.each([["an error", failure("EIO")], ["text", "no"], ["undefined", undefined], ["null", null]])("a write that throws %s kills the child, then closes its stdin, and is thrown", async (_, thrown) => {
  for (const end of [undefined, throwing(failure("EPIPE")), throwing(failure("ENOSPC"))]) {
    const { child, done } = standIn(throwing(thrown), end)
    const got = await feed(child, "x").then(() => ({ fed: true }), (error: unknown) => ({ error }))
    expect(got).toEqual({ error: thrown })
    expect(done.slice(0, 3)).toEqual(["write", "kill", "end"])
  }
})

test("a child that stopped reading is not killed, and its stdin is closed", async () => {
  const { child, done } = standIn(throwing(failure("EPIPE")), throwing(failure("EPIPE")))
  await feed(child, "x")
  expect(done).toEqual(["write", "end"])
})

type Sink = { write(chunk: Uint8Array): number | Promise<number>; end(): number | Promise<number> }
type Change = (stdin: Sink, child: Bun.Subprocess) => Partial<Sink>

/** Runs `run` with what `change` gives in place of that part of the stdin of the one child it starts, and gives the child. */
async function withStdin(change: Change, run: () => unknown): Promise<Bun.Subprocess> {
  const children: Bun.Subprocess[] = []
  const real = Bun.spawn as (...args: unknown[]) => Bun.Subprocess
  const spawn = spyOn(Bun, "spawn").mockImplementation(((...args: unknown[]) => {
    const child = real(...args)
    const stdin = child.stdin as unknown as Sink
    Object.defineProperty(child, "stdin", { value: { write: (chunk: Uint8Array) => stdin.write(chunk), end: () => stdin.end(), ...change(stdin, child) } })
    children.push(child)
    return child
  }) as unknown as typeof Bun.spawn)
  try {
    await run()
  } finally {
    spawn.mockRestore()
  }
  expect(children).toHaveLength(1)
  return children[0]!
}
const failing: Change = () => ({ write: throwing(failure("EIO")) })

test("Git.text fails with a write that failed, and leaves no Git running", async () => {
  const run = runner(fixture().dir)
  const child = await withStdin(failing, () => expect(run(["cat-file", "--batch-check"], "HEAD\n")).rejects.toThrow("the write failed with EIO"))
  expect(child.signalCode).toBe("SIGTERM")
})

test("Git.text leaves no Git running when its output cannot be read", async () => {
  const run = runner(fixture().dir)
  const broken: Change = (_, child) => {
    Object.defineProperty(child, "stdout", { value: new ReadableStream({ start: (c) => c.error(new Error("the read failed")) }) })
    // Git waits for input that never ends, so only a kill ends it.
    return { end: () => 0 }
  }
  const child = await withStdin(broken, () => expect(run(["cat-file", "--batch-check"], "HEAD\n")).rejects.toThrow("the read failed"))
  expect(child.signalCode).toBe("SIGTERM")
})

test("a list of refs that is cut short moves none of them", async () => {
  const f = fixture()
  const tip = f.git("rev-parse", "HEAD")
  const [one, two] = ["one", "two"].map((name) => `create refs/heads/${name} ${tip}\n`)
  // The first line is written, and the rest fails. Closing then waits for Git to exit, as long as Git takes to use what it has.
  const cut: Change = (stdin, child) => ({
    write: async (chunk) => {
      await stdin.write(chunk.subarray(0, one!.length))
      throw failure("EIO")
    },
    end: async () => {
      await stdin.end()
      await child.exited
      return 0
    },
  })
  await withStdin(cut, () => expect(runner(f.dir)(["update-ref", "--stdin"], one! + two!)).rejects.toThrow("the write failed with EIO"))
  expect(f.git("for-each-ref", "--format=%(refname)", "refs/heads")).toBe("refs/heads/master")
})
