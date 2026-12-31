// The `[snapshots] command`: which repositories it is started for and when,
// against a stand-in receiver that this file starts on loopback, and what
// becomes of a sender that fails or never ends (atelier-u50w). Each wait is for
// an event, a request that arrives or a sender that ended, and never for a time.
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import type { RepositorySnapshot } from "@atelier/core"
import { Fixture, missionText } from "../../core/test/fixture.ts"
import { commitOn } from "../../core/test/harness.ts"
import { parseConfig } from "../src/config.ts"
import type { Forge } from "../src/forge.ts"
import { Senders } from "../src/senders.ts"
import { Desk, keepFetching } from "../src/server.ts"

setDefaultTimeout(60_000)

const CLI = join(import.meta.dir, "../../cli/src/main.ts")
const forge: Forge = { listPullRequests: async () => [], checks: async () => [] }

const cleanup: (() => unknown)[] = []
afterEach(async () => {
  for (const c of cleanup.splice(0).reverse()) await c()
})
function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), "senders-"))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function fixture(): Fixture {
  const f = new Fixture()
  cleanup.push(() => f.dispose())
  f.mission("t-m1", { lead: "lead" }).commit("Plan t-m1")
  return f
}
/** What is logged while the test runs. */
function logged(): string[] {
  const lines: string[] = []
  const was = console.error
  console.error = (...a: unknown[]) => void lines.push(a.join(" "))
  cleanup.push(() => void (console.error = was))
  return lines
}

/** A receiver that keeps the contract, but answers a request with what `instead` gives for it, by its number from 1. */
function receiver(instead: (n: number) => Promise<Response | void> | Response | void = () => {}) {
  const got: RepositorySnapshot[] = []
  const waiters: { n: number; ready: () => void }[] = []
  const state = { open: 0, most: 0 }
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    fetch: async (request) => {
      state.most = Math.max(state.most, ++state.open)
      try {
        const s = (await request.json()) as RepositorySnapshot
        const n = got.push(s)
        for (const w of waiters) if (n >= w.n) w.ready()
        return (await instead(n)) ?? Response.json({ slug: s.slug, revision: s.revision, received_at: new Date().toISOString() })
      } finally {
        state.open--
      }
    },
  })
  cleanup.push(() => server.stop(true))
  const file = join(temp(), "receiver.toml")
  writeFileSync(file, `url = "http://127.0.0.1:${server.port}/snapshots"\n`, { mode: 0o600 })
  return {
    got,
    state,
    /** Resolves once `n` requests have arrived. */
    arrived: (n: number) => (got.length >= n ? Promise.resolve() : new Promise<void>((ready) => waiters.push({ n, ready }))),
    command: ["env", `ATELIER_SNAPSHOT_RECEIVER_FILE=${file}`, process.execPath, CLI, "snapshot", "--send"],
  }
}

function desk(repos: readonly string[], command?: readonly string[]): Desk {
  const d = new Desk(parseConfig({ caller: "human", repos, fetch_seconds: 0, state: temp(), ...(command ? { snapshots: { command } } : {}) }, "/nowhere/config.toml"), { forge, builtFrom: "test" })
  cleanup.push(() => d.senders.stop())
  return d
}
/** One round of fetches, and then the end of every sender it started. */
async function round(d: Desk) {
  await d.fetchAll()
  await d.senders.idle()
}
const titles = (s: RepositorySnapshot | undefined) => s?.missions.first.map((m) => m.title).sort()

describe("sending on change", () => {
  test("a repository never sent is sent when the server starts", async () => {
    const [r, f] = [receiver(), fixture()]
    const d = desk([f.dir], r.command)
    cleanup.push(keepFetching(d))
    await r.arrived(1)
    expect([r.got[0]!.slug, r.got[0]!.revision]).toEqual(["t", f.git("rev-parse", "master")])
  })

  test("a moved ref starts the sender once, whether the base or another branch moved, and a fetch that finds nothing new starts none", async () => {
    const [r, f] = [receiver(), fixture()]
    const d = desk([f.dir], r.command)
    await round(d)
    await round(d)
    expect(r.got.length).toBe(1)
    f.mission("t-m2", { title: "Glaze" }).commit("Plan t-m2")
    await round(d)
    await round(d)
    expect(r.got.length).toBe(2)
    expect(r.got[1]!.revision).toBe(f.git("rev-parse", "master"))
    f.onBranch("t-p3", (x) => x.mission("t-p3", { title: "Fire" }))
    await round(d)
    await round(d)
    expect(r.got.length).toBe(3)
    expect([r.got[2]!.revision, titles(r.got[2])]).toEqual([r.got[1]!.revision, ["Fire", "Glaze", "Mission t-m1"]])
  })

  test("a send that fails is tried again at the next fetch, with no change to the repository, and then succeeds", async () => {
    const log = logged()
    const [r, f] = [receiver((n) => (n <= 2 ? new Response("no", { status: 503 }) : undefined)), fixture()]
    const d = desk([f.dir], r.command)
    for (const sent of [1, 2, 3, 3]) {
      await round(d)
      expect(r.got.length).toBe(sent)
    }
    const name = basename(f.dir)
    expect(log).toEqual([expect.stringMatching(new RegExp(`the snapshot of ${name} was not sent, .*exited with status 1: .*status 503$`)), `atelier-server: the snapshot of ${name} was sent, after 2 failed tries`])
  })

  test("a branch moved again while the first request is held open is sent after it, by one sender at a time", async () => {
    let release = () => {}
    const held = new Promise<void>((ready) => (release = ready))
    const [r, f] = [receiver((n) => (n === 1 ? held : undefined)), fixture()]
    f.onBranch("t-p2", (x) => x.mission("t-p2", { title: "First plan" }))
    const d = desk([f.dir], r.command)
    // This returns while the request is open, so the server does not wait for its sender.
    await d.fetchAll()
    await r.arrived(1)
    commitOn(f, "t-p2", { ".atelier/missions/t-p2/mission.md": missionText("t-p2", { title: "Second plan" }) })
    await d.fetchAll()
    await d.fetchAll()
    release()
    await d.senders.idle()
    expect(r.got.length).toBe(1)
    // The next fetch, with no third change.
    await round(d)
    expect(r.got.map(titles)).toEqual([["First plan", "Mission t-m1"], ["Mission t-m1", "Second plan"]])
    // Only the branch tells them apart.
    expect(r.got[1]!.revision).toBe(r.got[0]!.revision)
    expect(r.state.most).toBe(1)
    await round(d)
    expect(r.got.length).toBe(2)
  })

  test("without the table nothing is started, and a directory that is no repository stops no other one's send", async () => {
    const log = logged()
    const [r, f] = [receiver(), fixture()]
    const off = desk([f.dir])
    expect(off.config.snapshots).toBeNull()
    await round(off)
    expect([r.got.length, log]).toEqual([0, []])
    const gone = join(temp(), "gone")
    const d = desk([gone, f.dir], r.command)
    await round(d)
    await round(d)
    expect(r.got.length).toBe(1)
    expect(log.filter((l) => l.includes("the snapshot of gone was not sent")).length).toBe(1)
  })
})

describe("a sender", () => {
  const sh = (script: string) => ["sh", "-c", script, "sender"]
  const lines = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [])
  function senders(command: readonly string[], limit?: number): Senders {
    const s = new Senders(command, limit)
    cleanup.push(() => s.stop())
    return s
  }

  test("runs one at a time across repositories, each once, and is told which by --repo", async () => {
    const dir = temp()
    // Each holds a directory for a while, in which any other that runs beside it finds it.
    const s = senders(sh(`echo "$@" >> '${dir}/ran'; mkdir '${dir}/lock' || echo two >> '${dir}/overlap'; sleep 0.3; rmdir '${dir}/lock'`))
    for (const name of ["a", "b", "c"]) s.look(name, `/r/${name}`, "refs")
    // Looked at again while it waits, it is still sent once.
    s.look("c", "/r/c", "refs")
    await s.idle()
    expect(lines(join(dir, "ran"))).toEqual(["--repo /r/a", "--repo /r/b", "--repo /r/c"])
    expect(lines(join(dir, "overlap"))).toEqual([])
  })

  test("that never ends is ended at the limit and counts as failed, so its repository is tried again and another is sent", async () => {
    const log = logged()
    const dir = temp()
    const s = senders(sh(`[ "$2" = /r/b ] || [ -e '${dir}/mended' ] || sleep 1000; echo "$2" >> '${dir}/ran'`), 200)
    s.look("a", "/r/a", "refs")
    // For the first alone, so that no other sender has to be quick.
    s.limit = 60_000
    s.look("b", "/r/b", "refs")
    await s.idle()
    expect(lines(join(dir, "ran"))).toEqual(["/r/b"])
    expect(log.splice(0)).toEqual(["atelier-server: the snapshot of a was not sent, and each fetch tries again without logging this reason twice: it was still running after 0.2 seconds and was ended"])
    writeFileSync(join(dir, "mended"), "")
    s.look("a", "/r/a", "refs")
    s.look("b", "/r/b", "refs")
    await s.idle()
    expect(lines(join(dir, "ran"))).toEqual(["/r/b", "/r/a"])
    expect(log).toEqual(["atelier-server: the snapshot of a was sent, after 1 failed try"])
  }, 20_000)

  test("is ended with the processes it started when the server stops, and none is started after", async () => {
    const dir = temp()
    const log = logged()
    // The background process holds the sender's standard error, so the send is over only once that one has ended too.
    const s = senders(sh(`sleep 1000 & echo started > '${dir}/started.part'; mv '${dir}/started.part' '${dir}/started'; wait`))
    s.look("a", "/r/a", "refs")
    s.look("b", "/r/b", "refs")
    while (!existsSync(join(dir, "started"))) await Bun.sleep(10)
    rmSync(join(dir, "started"))
    s.stop()
    await s.idle()
    s.look("a", "/r/a", "refs")
    await s.idle()
    expect([existsSync(join(dir, "started")), log]).toEqual([false, []])
  }, 20_000)

  test("that fails each time is logged once for each reason, on one short line, until one succeeds", async () => {
    const log = logged()
    const dir = temp()
    const why = join(dir, "why")
    const s = senders(sh(`[ -s '${why}' ] || exit 0; cat '${why}' >&2; exit 3`))
    const look = async (text: string) => {
      writeFileSync(why, text)
      s.look("a", "/r/a", "refs")
      await s.idle()
    }
    const line = (text: string) => `atelier-server: the snapshot of a was not sent, and each fetch tries again without logging this reason twice: it exited with status 3: ${text}`
    for (const text of ["not\n trusted\n", "not\n trusted\n", "offline", "not\n trusted\n", "offline"]) await look(text)
    expect(log).toEqual([line("not trusted"), line("offline")])
    await look("")
    expect(log.splice(0)).toEqual([line("not trusted"), line("offline"), "atelier-server: the snapshot of a was sent, after 5 failed tries"])
    // It was sent, so nothing more is tried until its refs differ.
    await look("offline")
    expect(log).toEqual([])
    // A reason that is new each time does not fill the log either.
    for (let n = 0; n < 15; n++) {
      writeFileSync(why, `${n} ${"x".repeat(5000)}`)
      s.look("a", "/r/a", `refs ${n}`)
      await s.idle()
    }
    expect(log.length).toBe(10)
    expect(Math.max(...log.map((l) => l.length))).toBeLessThan(700)
  })

  test("that cannot be run is a failed send", async () => {
    const log = logged()
    const s = senders([join(temp(), "none")])
    s.look("a", "/r/a", "refs")
    await s.idle()
    expect(log).toEqual([expect.stringMatching(/none cannot be run: ENOENT$/)])
  })
})
