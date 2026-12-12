// Checkouts left by commands that were killed: a merge killed while its
// checks ran, a `git worktree add` that never finished, and a removal killed
// part way. Each is recognised from what Git shows of it now, with no record
// of what the killed command meant to do, and removed only when nothing in
// it is unsaved; otherwise it is kept and the reason said.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Git, claim, itemPath, openReview, submit, verdict } from "@atelier/core"
import { merge, prune, sweep } from "../src/index.ts"
import { Fixture } from "../../core/test/fixture.ts"
import { commitOn, detached, ok, withBody, writeFile } from "../../core/test/harness.ts"
import { CLI, cli, cloneOf, gitIn, run } from "./clone.ts"

const fixtures: Fixture[] = []
const pids: number[] = []
afterEach(() => {
  for (const pid of pids.splice(0))
    try {
      process.kill(pid, 9)
    } catch {}
  for (const f of fixtures.splice(0)) f.dispose()
})

const IMPL = "impl-thread"
const REVIEWER = "reviewer-thread"
const body = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Scope\n\nThis.\n\n## Report\n\nIt works.\n"

/** A repository whose one merge check sleeps while the file `hold` beside it exists, after noting its process in ignored build output. */
function fixture() {
  const f = new Fixture()
  const hold = `${f.dir}-wt-hold`
  f.write(".atelier/config.toml", `schema_version = 3\nslug = "t"\nbase_branch = "master"\n\n[[merge_check]]\nname = "slow"\nrun = "mkdir -p target && echo $$ > target/pid && if [ -f ${hold} ]; then exec sleep 60; fi"\n`)
  f.write(".gitignore", "target/\n")
  f.commit("Configure checks")
  fixtures.push(f)
  f.git("config", "atelier.base", "master")
  return { f, hold }
}

async function approved(f: Fixture, id: string) {
  f.item(id)
  f.commit(`File ${id}`)
  await ok(f.dir, IMPL, (s) => claim(s, id))
  const p = itemPath(id)
  commitOn(f, id, { "a.txt": "A\n", [p]: withBody(f, id, p, body) }, `Build ${id}`)
  await ok(f.dir, IMPL, (s) => submit(s, id))
  const wt = detached(f, id)
  await ok(wt, REVIEWER, (s) => openReview(s, id))
  const r = f.git("log", "-1", "--format=", "--name-only", "--diff-filter=A", id, "--", `.atelier/items/${id}/reviews/`).split("\n").find((x) => x.includes("/reviews/1-"))!
  writeFile(wt, r, withBody(f, id, r, "## Summary\n\nI read it.\n"))
  await ok(wt, REVIEWER, (s) => verdict(s, id, "approve"))
  f.git("worktree", "remove", "--force", wt)
}

const common = (dir: string) => gitIn(dir, "rev-parse", "--path-format=absolute", "--git-common-dir")
const registered = (dir: string) => gitIn(dir, "worktree", "list", "--porcelain")

/** Runs `merge` in another process and kills it once its check is running; returns the checkout it left and the check's own process. */
async function killedMerge(f: Fixture, hold: string, id: string) {
  writeFileSync(hold, "")
  const p = Bun.spawn(["bun", CLI, "merge", id, "--repo", f.dir, "--thread", IMPL], { stdout: "ignore", stderr: "ignore" })
  const left = join(common(f.dir), `atelier-next-merge-${p.pid}`)
  const pidFile = join(left, "target/pid")
  for (let i = 0; i < 300 && !existsSync(pidFile); i++) await Bun.sleep(100)
  expect(existsSync(pidFile)).toBe(true)
  p.kill(9)
  await p.exited
  rmSync(hold)
  const check = Number(readFileSync(pidFile, "utf8").trim())
  pids.push(check)
  return { left, check }
}

const gone = async (pid: number) => {
  for (let i = 0; i < 50; i++) {
    try {
      process.kill(pid, 0)
    } catch {
      return
    }
    await Bun.sleep(50)
  }
  throw new Error(`process ${pid} is still alive`)
}

describe("a merge killed while its checks ran", () => {
  test("leaves the base as it was and its checkout, which is kept while in use or holding work, and removed once nothing in it is unsaved", async () => {
    const { f, hold } = fixture()
    await approved(f, "t-a")
    const before = f.git("rev-parse", "master")
    const { left, check } = await killedMerge(f, hold, "t-a")
    expect(f.git("rev-parse", "master")).toBe(before)
    expect(registered(f.dir)).toContain(`worktree ${left}\n`)

    // The check the merge started outlived it, and still works there.
    const home = `${f.dir}-wt-home`
    const preview = await run(prune(f.dir, { home }))
    expect(preview.worktrees.find((w) => w.path === left)?.kept).toMatch(new RegExp(`^in use by process ${check}`))
    const busy = await run(prune(f.dir, { home, apply: true }))
    expect(busy.said).toContain(`Kept ${left}, which a killed merge left: in use by process ${check}`)
    expect(existsSync(left)).toBe(true)
    process.kill(check, 9)
    await gone(check)

    // Something no commit holds: kept by prune and by the next merge's sweep alike.
    writeFileSync(join(left, "notes.txt"), "mine\n")
    expect((await run(prune(f.dir, { home, apply: true }))).said).toContain(`Kept ${left}, which a killed merge left: untracked notes.txt.`)
    expect(existsSync(join(left, "notes.txt"))).toBe(true)
    rmSync(join(left, "notes.txt"))

    // A commit made there that no branch has.
    gitIn(left, "-c", "user.name=X", "-c", "user.email=x@x.invalid", "commit", "-q", "--allow-empty", "-m", "Mine")
    const mine = gitIn(left, "rev-parse", "HEAD")
    expect((await run(prune(f.dir, { home }))).worktrees.find((w) => w.path === left)?.kept).toBe(`it holds a commit no branch has (${mine.slice(0, 12)})`)
    // Moved off it, the commit is still only in the checkout's reflog, which its removal would delete.
    gitIn(left, "switch", "-q", "--detach", "HEAD~1")
    expect((await run(prune(f.dir, { home }))).worktrees.find((w) => w.path === left)?.kept).toBe(`it holds a commit no branch has (${mine.slice(0, 12)})`)
    // Saved on a branch, nothing is lost.
    gitIn(left, "branch", "saved", mine)

    // Nothing unsaved is left but the check's ignored output: the next merge removes it and lands.
    expect((await run(prune(f.dir, { home }))).said).toContain(`Would remove worktree ${left}, which a killed merge left.`)
    // A landed branch from earlier work, which the merge's cleanup also deletes.
    f.item("t-old", { status: "done" })
    f.commit("File t-old")
    f.git("branch", "t-old")
    const m = await Effect.runPromise(merge(f.dir, IMPL, { branch: "t-a" }))
    expect(m.commit).toBe(f.git("rev-parse", "master"))
    expect(m.cleanup).toContain("Deleted landed local branch t-old.")
    expect(f.git("branch", "--list", "t-old")).toBe("")
    expect(existsSync(left)).toBe(false)
    expect(registered(f.dir)).not.toContain(left)
  }, 60_000)
})

describe("a checkout Git never finished making", () => {
  test("a merge's checkout still locked `initializing` is removed when clean, by either tool's name; any other lock is respected", async () => {
    const f = new Fixture()
    fixtures.push(f)
    f.git("config", "atelier.base", "master")
    const dir = common(f.dir)
    // What Git leaves when `worktree add` is killed: the checkout registered and locked `initializing`.
    const ours = join(dir, "atelier-next-merge-4242")
    const rusts = join(dir, "atelier-merge-4243")
    const kept = join(dir, "atelier-next-merge-4244")
    f.git("worktree", "add", "-q", "--lock", "--reason", "initializing", "--detach", ours, "master")
    f.git("worktree", "add", "-q", "--lock", "--reason", "initializing", "--detach", rusts, "master")
    f.git("worktree", "add", "-q", "--lock", "--reason", "debugging", "--detach", kept, "master")
    const p = await run(prune(f.dir, { apply: true, home: `${f.dir}-wt-home` }))
    expect(p.said).toContain(`Removed ${ours}, which a killed merge left.`)
    expect(p.said).toContain(`Removed ${rusts}, which a killed merge left.`)
    expect(p.said).toContain(`Kept ${kept}, which a killed merge left: locked (debugging).`)
    expect(existsSync(ours) || existsSync(rusts)).toBe(false)
    expect(existsSync(kept)).toBe(true)
    expect(registered(f.dir)).not.toContain(ours)
  })

  test("a merge's checkout whose link to the repository is gone, or with a Git operation under way, is kept", async () => {
    const f = new Fixture()
    fixtures.push(f)
    f.git("config", "atelier.base", "master")
    const dir = common(f.dir)
    const unlinked = join(dir, "atelier-next-merge-4246")
    const bisecting = join(dir, "atelier-next-merge-4247")
    f.git("worktree", "add", "-q", "--detach", unlinked, "master")
    f.git("worktree", "add", "-q", "--detach", bisecting, "master")
    rmSync(join(unlinked, ".git"))
    gitIn(bisecting, "bisect", "start")
    const p = await run(prune(f.dir, { apply: true, home: `${f.dir}-wt-home` }))
    expect(p.said).toContain(`Kept ${unlinked}, which a killed merge left: its link to the repository is gone`)
    expect(p.said).toContain(`Kept ${bisecting}, which a killed merge left: a Git operation is under way there (BISECT_START)`)
    expect(existsSync(unlinked) && existsSync(bisecting)).toBe(true)
  })

  test("a merge commit amended with other content is kept, and an unchanged trial merge no branch holds may go", async () => {
    const f = new Fixture()
    fixtures.push(f)
    f.git("config", "atelier.base", "master")
    f.write("answer.txt", "base\n").commit("Base")
    f.git("switch", "-q", "-c", "side")
    f.write("side.txt", "side\n").commit("Side")
    f.git("switch", "-q", "master")
    // A trial merge as `merge` makes it: on no branch, its tree the clean merge of its parents.
    const tree = f.git("merge-tree", "--write-tree", "master", "side")
    const trial = f.git("commit-tree", tree, "-p", "master", "-p", "side", "-m", "Merge side (checks)")
    const dir = common(f.dir)
    const clean = join(dir, "atelier-next-merge-4250")
    const amended = join(dir, "atelier-next-merge-4251")
    f.git("worktree", "add", "-q", "--detach", clean, trial)
    f.git("worktree", "add", "-q", "--detach", amended, trial)
    writeFileSync(join(amended, "answer.txt"), "recovered\n")
    gitIn(amended, "-c", "user.name=X", "-c", "user.email=x@x.invalid", "commit", "-q", "-a", "--amend", "-m", "Recovered resolution")
    expect(gitIn(amended, "rev-list", "--parents", "-n", "1", "HEAD").split(" ").length).toBe(3)
    const p = await run(prune(f.dir, { apply: true, home: `${f.dir}-wt-home` }))
    expect(p.said).toContain(`Removed ${clean}, which a killed merge left.`)
    expect(p.said).toContain(`Kept ${amended}, which a killed merge left: it holds a commit no branch has (${gitIn(amended, "rev-parse", "HEAD").slice(0, 12)})`)
    expect(readFileSync(join(amended, "answer.txt"), "utf8")).toBe("recovered\n")
  })

  test("a directory with a merge checkout's name that Git has not registered is kept, in the preview and by the sweep", async () => {
    const f = new Fixture()
    fixtures.push(f)
    f.git("config", "atelier.base", "master")
    const left = join(common(f.dir), "atelier-next-merge-424242")
    mkdirSync(left)
    writeFileSync(join(left, "notes.txt"), "recovery notes\n")
    const home = `${f.dir}-wt-home`
    expect((await run(prune(f.dir, { home }))).worktrees.find((w) => w.path === left)?.kept).toBe("Git has not registered it, so nothing says what in it is saved")
    expect((await run(prune(f.dir, { home, apply: true }))).said).toContain(`Kept ${left}, which a killed merge left: Git has not registered it`)
    expect((await run(sweep(new Git(f.dir), common(f.dir))))[0]).toStartWith(`Kept ${left}`)
    expect(readFileSync(join(left, "notes.txt"), "utf8")).toBe("recovery notes\n")
  })

  test("prune run from inside a merge's checkout keeps it", async () => {
    const f = new Fixture()
    fixtures.push(f)
    f.git("config", "atelier.base", "master")
    const left = join(common(f.dir), "atelier-next-merge-424244")
    f.git("worktree", "add", "-q", "--detach", left, "master")
    const r = cli(left, ["prune", "--apply", "--repo", f.dir], { HOME: `${f.dir}-wt-home` })
    expect(r.code).toBe(0)
    expect(r.out).toContain(`Kept ${left}, which a killed merge left: current checkout.`)
    expect(existsSync(left)).toBe(true)
    // And so does a merge's sweep run from there.
    expect((await run(sweep(new Git(f.dir), common(f.dir), [left])))[0]).toContain("current checkout")
  })

  test("work begun in a leftover after it was judged keeps it, while unchanged ones still go", async () => {
    const f = new Fixture()
    f.write(".gitignore", ".env\n").commit("Ignore .env")
    fixtures.push(f)
    f.git("config", "atelier.base", "master")
    const dir = common(f.dir)
    const [env, commit, clean] = [4200, 4201, 4202].map((n) => join(dir, `atelier-next-merge-${n}`)) as [string, string, string]
    for (const p of [env, commit, clean]) f.git("worktree", "add", "-q", "--detach", p, "master")
    let recovered = ""
    // Run after every candidate was judged, just before each goes: recovery begun meanwhile.
    const meanwhile = (path: string) => {
      if (path === env) writeFileSync(join(env, ".env"), "RECOVERY=unsaved\n")
      if (path === commit) {
        writeFileSync(join(commit, "recovered.txt"), "recovered\n")
        gitIn(commit, "add", "recovered.txt")
        gitIn(commit, "-c", "user.name=X", "-c", "user.email=x@x.invalid", "commit", "-q", "-m", "Recovered")
        recovered = gitIn(commit, "rev-parse", "HEAD")
      }
    }
    const said = await run(sweep(new Git(f.dir), dir, [f.dir], meanwhile))
    expect(said).toContain(`Kept ${env}, which a killed merge left: ignored local file .env. Remove it by hand once nothing there is wanted.`)
    expect(said).toContain(`Kept ${commit}, which a killed merge left: it holds a commit no branch has (${recovered.slice(0, 12)}). Remove it by hand once nothing there is wanted.`)
    expect(said).toContain(`Removed ${clean}, which a killed merge left.`)
    expect(readFileSync(join(env, ".env"), "utf8")).toBe("RECOVERY=unsaved\n")
    expect(gitIn(commit, "rev-parse", "HEAD")).toBe(recovered)
    expect(existsSync(clean)).toBe(false)
  })

  test("the last read alone decides: an ignored file, or a missing tracked file beside untracked work, keeps a leftover and is never forced away", async () => {
    const f = new Fixture()
    f.write(".gitignore", ".env\n").write("saved.txt", "saved\n").commit("Ignore .env")
    fixtures.push(f)
    f.git("config", "atelier.base", "master")
    const dir = common(f.dir)
    const [env, mixed, missing] = [4300, 4301, 4302].map((n) => join(dir, `atelier-next-merge-${n}`)) as [string, string, string]
    for (const p of [env, mixed, missing]) f.git("worktree", "add", "-q", "--detach", p, "master")
    const meanwhile = (path: string) => {
      if (path === env) writeFileSync(join(env, ".env"), "RECOVERY=unsaved\n")
      if (path === mixed) {
        rmSync(join(mixed, "saved.txt"))
        writeFileSync(join(mixed, "recovery.txt"), "recovery\n")
      }
      if (path === missing) rmSync(join(missing, "saved.txt"))
    }
    const said = await run(sweep(new Git(f.dir), dir, [f.dir], meanwhile))
    expect(said).toContain(`Kept ${env}, which a killed merge left: ignored local file .env. Remove it by hand once nothing there is wanted.`)
    expect(said).toContain(`Kept ${mixed}, which a killed merge left: untracked recovery.txt. Remove it by hand once nothing there is wanted.`)
    expect(readFileSync(join(env, ".env"), "utf8")).toBe("RECOVERY=unsaved\n")
    expect(readFileSync(join(mixed, "recovery.txt"), "utf8")).toBe("recovery\n")
    // Only missing tracked files, whose content the commit holds: forced away.
    expect(said).toContain(`Removed ${missing}, which a killed merge left.`)
    expect(existsSync(missing)).toBe(false)
  })

  test("a leftover someone switched to a branch after it was judged is kept", async () => {
    const f = new Fixture()
    fixtures.push(f)
    f.git("config", "atelier.base", "master")
    const left = join(common(f.dir), "atelier-next-merge-4310")
    f.git("worktree", "add", "-q", "--detach", left, "master")
    const said = await run(sweep(new Git(f.dir), common(f.dir), [f.dir], (path) => path === left && gitIn(left, "switch", "-q", "-c", "rescue")))
    expect(said[0]).toBe(`Kept ${left}, which a killed merge left: its registration changed while it was judged. Remove it by hand once nothing there is wanted.`)
    expect(existsSync(left)).toBe(true)
  })

  test("prune --apply judges a leftover again before removing it", async () => {
    const f = new Fixture()
    f.write(".gitignore", ".env\n").commit("Ignore .env")
    fixtures.push(f)
    f.git("config", "atelier.base", "master")
    const left = join(common(f.dir), "atelier-next-merge-4203")
    f.git("worktree", "add", "-q", "--detach", left, "master")
    const p = await run(prune(f.dir, { apply: true, home: `${f.dir}-wt-home`, beforeRemove: (path) => path === left && writeFileSync(join(left, ".env"), "X=1\n") }))
    expect(p.said).toContain(`Kept ${left}, which a killed merge left: ignored local file .env.`)
    expect(existsSync(join(left, ".env"))).toBe(true)
  })

  test("only a merge's registration whose directory is gone is dropped; a user's stays registered", async () => {
    const f = new Fixture()
    fixtures.push(f)
    f.git("config", "atelier.base", "master")
    const left = join(common(f.dir), "atelier-next-merge-4245")
    f.git("worktree", "add", "-q", "--detach", left, "master")
    const user = `${f.dir}-wt-offline`
    f.git("worktree", "add", "-q", "--detach", user, "master")
    rmSync(left, { recursive: true, force: true })
    rmSync(user, { recursive: true, force: true })
    await run(prune(f.dir, { apply: true, home: `${f.dir}-wt-home` }))
    expect(registered(f.dir)).not.toContain(left)
    expect(registered(f.dir)).toContain(user)
  })
})

describe("a removal killed part way", () => {
  /** A clone with a landed item branch t-done in a checkout of its own. */
  function landed() {
    const f = new Fixture()
    fixtures.push(f)
    f.item("t-done", { status: "done" })
    f.write("src/one.txt", "1\n").write("src/two.txt", "2\n")
    f.commit("Records")
    const c = cloneOf(f)
    c.git("branch", "t-done", "master")
    return { c, wt: c.worktree("done", "t-done"), home: `${c.dir}-home` }
  }

  test("a checkout missing tracked files, whose content its commit holds, is recognised and removed with its branch", async () => {
    const { c, wt, home } = landed()
    // Git removes the working tree before its registration; killed meanwhile, some files are gone.
    rmSync(join(wt, "src"), { recursive: true })
    const p = await run(prune(c.dir, { apply: true, home }))
    expect(p.said).toContain(`Removed worktree ${wt}.`)
    expect(existsSync(wt)).toBe(false)
    expect(c.git("branch", "--list", "t-done")).toBe("")
  })

  test("one that also holds a change is kept", async () => {
    const { c, wt, home } = landed()
    rmSync(join(wt, "src/one.txt"))
    writeFileSync(join(wt, "src/two.txt"), "changed\n")
    const p = await run(prune(c.dir, { apply: true, home }))
    expect(p.worktrees.find((w) => w.path === wt)?.kept).toBe("uncommitted src/two.txt")
    expect(readFileSync(join(wt, "src/two.txt"), "utf8")).toBe("changed\n")
  })

  test("a missing tracked file and untracked work appearing just before the removal keep it", async () => {
    const { c, wt, home } = landed()
    const p = await run(
      prune(c.dir, {
        apply: true,
        home,
        beforeRemove: (path) => {
          if (path !== wt) return
          rmSync(join(wt, "src/one.txt"))
          writeFileSync(join(wt, "recovery.txt"), "recovery\n")
        },
      }),
    )
    expect(p.worktrees.find((w) => w.path === wt)?.kept).toBe("untracked recovery.txt")
    expect(readFileSync(join(wt, "recovery.txt"), "utf8")).toBe("recovery\n")
  })

  test("one whose link to the repository is already gone is kept, since nothing says what in it is saved", async () => {
    const { c, wt, home } = landed()
    rmSync(join(wt, ".git"))
    writeFileSync(join(wt, "notes.txt"), "mine\n")
    const p = await run(prune(c.dir, { apply: true, home }))
    expect(p.worktrees.find((w) => w.path === wt)?.kept).toBe("registration does not match checkout")
    expect(existsSync(join(wt, "notes.txt"))).toBe(true)
  })
})
