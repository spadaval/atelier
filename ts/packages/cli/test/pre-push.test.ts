// The pre-push hook on a base whose remote is a plain Git repository and
// whose configuration names no forge (atelier-09av): `merge` moves only the
// local base, so a push of the base passes when it brings only the merges
// this clone's `merge` made, and is refused when it brings anything else,
// a merge made by hand with Atelier's message included. Each push is a real
// `git push` to a bare repository, through the pre-push hook.
import { afterEach, expect, test } from "bun:test"
import { Effect } from "effect"
import { chmodSync, existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, readlinkSync } from "node:fs"
import { join } from "node:path"
import { claim, itemPath, openReview, submit, verdict } from "@atelier/core"
import { LANDED_FILE, merge } from "@atelier/delivery"
import { Fixture } from "../../core/test/fixture.ts"
import { commitOn, detached, ok, withBody, writeFile } from "../../core/test/harness.ts"
import { run } from "../src/main.ts"

const IMPL = "impl-thread"
const REVIEWER = "reviewer-thread"
const MAIN = join(import.meta.dir, "../src/main.ts")

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

/** A repository with no forge whose `origin` is a bare repository holding its base, with Atelier's hooks running this checkout's CLI. */
async function plain() {
  const f = new Fixture()
  fixtures.push(f)
  const bare = f.dir + "-origin.git"
  Bun.spawnSync(["git", "init", "-q", "--bare", "-b", "master", bare])
  f.git("remote", "add", "origin", bare)
  f.git("push", "-q", "origin", "master")
  f.git("fetch", "-q", "origin")
  // `setup` writes `exec atelier check --hook pre-push "$@"`; this runs this build in its place, and no other hook.
  const hook = join(f.git("rev-parse", "--path-format=absolute", "--git-path", "hooks"), "pre-push")
  writeFileSync(hook, `#!/bin/sh\nexec "${process.execPath}" "${MAIN}" check --hook pre-push "$@"\n`)
  chmodSync(hook, 0o755)
  return { f, bare }
}

const tip = (bare: string) => Bun.spawnSync(["git", "rev-parse", "master"], { cwd: bare, stdout: "pipe" }).stdout.toString().trim()

/** `git push origin <ref>` from the checkout, through the hook. */
function push(f: Fixture, args: string[], env: Record<string, string> = {}) {
  const p = Bun.spawnSync(["git", "push", "origin", ...args], { cwd: f.dir, stdout: "pipe", stderr: "pipe", env: { ...process.env, T3CODE_THREAD_ID: IMPL, ...env } })
  return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() }
}

const body = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Scope\n\nThis.\n\n## Report\n\nIt works.\n"

/** Files, builds and submits item `id` with `files` on its branch, and has another thread approve it unless `approve` is false. */
async function built(f: Fixture, id: string, files: Record<string, string>, approve = true) {
  f.item(id, { mission: null })
  f.commit(`File ${id}`)
  await ok(f.dir, IMPL, (s) => claim(s, id))
  const p = itemPath(id)
  commitOn(f, id, { ...files, [p]: withBody(f, id, p, body) }, `Build ${id}`)
  await ok(f.dir, IMPL, (s) => submit(s, id))
  if (!approve) return
  const wt = detached(f, id)
  await ok(wt, REVIEWER, (s) => openReview(s, id))
  const r = f
    .git("log", "-1", "--format=", "--name-only", "--diff-filter=A", id, "--", `.atelier/items/${id}/reviews/`)
    .split("\n")
    .find((x) => x.includes("/reviews/1-"))!
  writeFile(wt, r, withBody(f, id, r, "## Summary\n\nI read it.\n"))
  await ok(wt, REVIEWER, (s) => verdict(s, id, "approve"))
}

async function merged(f: Fixture, id: string) {
  const m = await Effect.runPromise(merge(f.dir, IMPL, { branch: id }))
  expect(f.git("rev-parse", "master")).toBe(m.commit!)
  return m.commit!
}

/** Lands the filing commits the fixture made on master, so the base matches origin before the work under test. */
function published(f: Fixture, bare: string) {
  f.git("push", "-q", "--no-verify", "origin", "master")
  expect(tip(bare)).toBe(f.git("rev-parse", "master"))
}

test("after an approved item merges, pushing the base publishes it; a second merge on top publishes too", async () => {
  const { f, bare } = await plain()
  await built(f, "t-a", { "a.txt": "A\n" })
  published(f, bare)
  const commit = await merged(f, "t-a")
  const pushed = push(f, ["master"])
  expect(pushed.code, pushed.out).toBe(0)
  expect(tip(bare)).toBe(commit)

  await built(f, "t-b", { "b.txt": "B\n" })
  // Filing t-b committed on master, outside a merge, so this push is refused until that lands some other way.
  expect(push(f, ["master"]).code).toBe(1)
  f.git("push", "-q", "--no-verify", "origin", "master")
  const second = await merged(f, "t-b")
  const again = push(f, ["master"])
  expect(again.code, again.out).toBe(0)
  expect(tip(bare)).toBe(second)
})

test("two merges pushed at once pass, from a linked worktree too", async () => {
  const { f, bare } = await plain()
  await built(f, "t-a", { "a.txt": "A\n" })
  await built(f, "t-b", { "b.txt": "B\n" })
  published(f, bare)
  await merged(f, "t-a")
  const second = await merged(f, "t-b")
  const wt = detached(f, "master")
  const p = Bun.spawnSync(["git", "push", "origin", "master"], { cwd: wt, stdout: "pipe", stderr: "pipe", env: { ...process.env, T3CODE_THREAD_ID: IMPL } })
  expect(p.exitCode, p.stderr.toString()).toBe(0)
  expect(tip(bare)).toBe(second)
})

test("a commit outside an Atelier merge is refused, alone or under a merge, and passes on purpose", async () => {
  const { f, bare } = await plain()
  const before = tip(bare)
  f.write("x.txt", "by hand\n")
  f.commit("Change it by hand")
  const refused = push(f, ["master"])
  expect(refused.code).toBe(1)
  expect(refused.out).toContain("Change it by hand, which is no merge `atelier merge` made here")
  expect(tip(bare)).toBe(before)

  // An approved merge on top does not carry the hand commit under it.
  await built(f, "t-a", { "a.txt": "A\n" })
  await merged(f, "t-a")
  const under = push(f, ["master"])
  expect(under.code).toBe(1)
  expect(under.out).toContain("Change it by hand")
  expect(under.out).not.toContain("Merge t-a")
  expect(tip(bare)).toBe(before)

  const skipped = push(f, ["master"], { ATELIER_SKIP: "the human said so" })
  expect(skipped.code, skipped.out).toBe(0)
  expect(tip(bare)).toBe(f.git("rev-parse", "master"))
})

test("a merge made by hand with Atelier's message is refused, with an approved review behind it or none", async () => {
  const { f, bare } = await plain()
  // A real merge's message, to copy: it lands and is published.
  await built(f, "t-a", { "a.txt": "A\n" })
  published(f, bare)
  const real = await merged(f, "t-a")
  expect(push(f, ["master"]).code).toBe(0)
  const message = f.git("log", "-1", "--format=%B", real)
  expect(message).toContain("Atelier-Merge: t-a")

  for (const [id, approve] of [["t-b", false], ["t-c", true]] as const) {
    await built(f, id, { [`${id}.txt`]: "x\n" }, approve)
    f.git("push", "-q", "--no-verify", "origin", "master")
    const before = tip(bare)
    f.git("merge", "-q", "--no-ff", "--no-verify", "-m", message.replaceAll("t-a", id), id)
    expect(f.git("log", "-1", "--format=%(trailers:key=Atelier-Merge,valueonly)").trim()).toBe(id)
    const refused = push(f, ["master"])
    expect(refused.code).toBe(1)
    expect(refused.out).toContain(`Merge ${id}`)
    expect(tip(bare)).toBe(before)
    f.git("reset", "-q", "--hard", before)
  }
})

test("a push that drops commits the remote's base holds is refused, even when it brings only merges", async () => {
  const { f, bare } = await plain()
  await built(f, "t-a", { "a.txt": "A\n" })
  published(f, bare)
  const first = await merged(f, "t-a")
  expect(push(f, ["master"]).code).toBe(0)
  f.git("update-ref", "refs/heads/master", `${first}^1`)
  f.git("reset", "-q", "--hard")
  const forced = push(f, ["--force", "master"])
  expect(forced.code).toBe(1)
  expect(forced.out).toContain(`it drops ${first.slice(0, 12)}`)
  expect(tip(bare)).toBe(first)
})

test("in a shallow clone a push of the base is refused, so a boundary cannot hide a commit outside a merge", async () => {
  // From the round-1 review: a hand commit H under two recorded merges, with the first merge made a shallow boundary.
  const { f, bare } = await plain()
  await built(f, "t-a", { "a.txt": "A\n" })
  await built(f, "t-b", { "b.txt": "B\n" })
  published(f, bare)
  const before = tip(bare)
  f.write("h.txt", "by hand\n")
  f.commit("Change it by hand")
  const first = await merged(f, "t-a")
  await merged(f, "t-b")
  expect(push(f, ["master"]).code).toBe(1)
  expect(push(f, [`${first}:refs/heads/archive`]).code).toBe(0)
  f.git("fetch", "-q", "--depth=1", "origin", "archive")
  expect(f.git("rev-parse", "--is-shallow-repository")).toBe("true")
  const refused = push(f, ["master"])
  expect(refused.code).toBe(1)
  expect(refused.out).toContain("this clone is shallow")
  expect(tip(bare)).toBe(before)
})

test("a push over a remote tip this clone does not hold is refused, forced or not", async () => {
  const { f, bare } = await plain()
  await built(f, "t-a", { "a.txt": "A\n" })
  published(f, bare)
  await merged(f, "t-a")
  // Another clone moves the remote's base; this one never fetches it.
  const other = f.dir + "-other"
  Bun.spawnSync(["git", "clone", "-q", bare, other])
  const g = (...args: string[]) => Bun.spawnSync(["git", "-c", "user.name=O", "-c", "user.email=o@atelier.invalid", ...args], { cwd: other, stdout: "pipe", stderr: "pipe" })
  writeFileSync(join(other, "o.txt"), "other\n")
  g("add", "o.txt")
  g("commit", "-q", "--no-verify", "-m", "Elsewhere")
  expect(g("push", "-q", "--no-verify", "origin", "master").exitCode).toBe(0)
  const theirs = tip(bare)
  const forced = push(f, ["--force", "master"])
  expect(forced.code).toBe(1)
  expect(forced.out).toContain(`at ${theirs.slice(0, 12)}, which this clone does not hold`)
  expect(tip(bare)).toBe(theirs)
  Bun.spawnSync(["rm", "-rf", other])
})

test("a replacement ref or a grafts file that hides a commit outside a merge does not pass it", async () => {
  // From the round-2 review: a hand commit H under a recorded merge M, hidden by grafting M onto the published base.
  const { f, bare } = await plain()
  await built(f, "t-a", { "a.txt": "A\n" })
  published(f, bare)
  const before = tip(bare)
  f.write("h.txt", "by hand\n")
  f.commit("Change it by hand")
  const m = await merged(f, "t-a")
  expect(push(f, ["master"]).code).toBe(1)
  f.git("replace", "--graft", m, before, `${m}^2`)
  const replaced = push(f, ["master"])
  expect(replaced.code).toBe(1)
  expect(replaced.out).toContain("Change it by hand")
  expect(tip(bare)).toBe(before)
  f.git("replace", "-d", m)
  const grafts = join(f.git("rev-parse", "--path-format=absolute", "--git-common-dir"), "info", "grafts")
  writeFileSync(grafts, `${m} ${before} ${f.git("rev-parse", `${m}^2`)}\n`)
  const grafted = push(f, ["master"])
  expect(grafted.code).toBe(1)
  expect(grafted.out).toContain("which changes how its history reads")
  expect(tip(bare)).toBe(before)
})

test("a merge that does not land leaves no record of its commit", async () => {
  const { f } = await plain()
  await built(f, "t-a", { "a.txt": "A\n" })
  const file = join(f.git("rev-parse", "--path-format=absolute", "--git-common-dir"), LANDED_FILE)
  const before = existsSync(file) ? readFileSync(file, "utf8") : ""
  // The base moves under the merge just before it would move the base itself.
  const r = await Effect.runPromise(Effect.result(merge(f.dir, IMPL, { branch: "t-a", beforeMove: () => void f.git("commit", "-q", "--allow-empty", "--no-verify", "-m", "Meanwhile") })))
  expect(r._tag).toBe("Failure")
  expect(existsSync(file) ? readFileSync(file, "utf8") : "").toBe(before)
})

test("with a forge named, every push that moves the base is refused, as the forge makes the merges", async () => {
  const f = Fixture.withOrigin()
  fixtures.push(f)
  const from = f.git("rev-parse", "master")
  f.write("x.txt", "x\n")
  f.commit("Change it")
  const to = f.git("rev-parse", "master")
  const r = await Effect.runPromise(run(["check", "--hook", "pre-push", "--repo", f.dir, "origin", "x"], { T3CODE_THREAD_ID: IMPL }, { stdin: async () => `refs/heads/master ${to} refs/heads/master ${from}\n` }))
  expect(r.code).toBe(1)
  expect(r.out).toContain("which only `atelier merge` moves, through the forge")
})

test("the clone's own pre-push hook gets Git's input, may leave it unread, and leaves no descriptor open", async () => {
  const f = Fixture.withOrigin()
  fixtures.push(f)
  const hooks = join(f.git("rev-parse", "--path-format=absolute", "--git-common-dir"), "hooks")
  mkdirSync(hooks, { recursive: true })
  const own = (script: string) => writeFileSync(join(hooks, "pre-push.local"), `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  const tip = f.git("rev-parse", "HEAD")
  const pushing = (branches: number) => {
    const moves = Array.from({ length: branches }, (_, i) => `refs/heads/b${i} ${tip} refs/heads/b${i} ${"0".repeat(40)}\n`).join("")
    return { moves, ran: Effect.runPromise(run(["check", "--hook", "pre-push", "--repo", f.dir, "origin", "x"], { T3CODE_THREAD_ID: IMPL }, { stdin: async () => moves })) }
  }
  const got = join(f.dir, "got")
  own(`cat > '${got}'`)
  // More than a pipe holds.
  const read = pushing(2000)
  expect((await read.ran).code).toBe(0)
  expect(readFileSync(got, "utf8") === read.moves).toBe(true)
  own("exit 0")
  expect((await pushing(2000).ran).code).toBe(0)
  own("exit 3")
  expect((await pushing(2000).ran).code).toBe(1)

  if (process.platform !== "linux") return
  own("cat > /dev/null")
  // Bun holds bytes given as stdin in a memory file, until it is collected: looked for after each run, before that can happen.
  const held = () =>
    readdirSync("/proc/self/fd").filter((fd) => {
      try {
        return readlinkSync(`/proc/self/fd/${fd}`).includes("memfd:")
      } catch {
        return false
      }
    }).length
  const after: number[] = []
  for (let i = 0; i < 5; i++) {
    await pushing(1).ran
    after.push(held())
  }
  expect(after).toEqual([0, 0, 0, 0, 0])
})
