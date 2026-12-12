// `prune` in a disposable clone of a local bare remote: what it may remove
// (clean checkouts of landed Atelier branches, clean detached checkouts at
// commits the base holds, and the landed branches they free) and every
// checkout and branch it keeps, each with the reason it gives. Run
// `bun test/controls.ts` from packages/delivery to see each guard fail a
// test when removed.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { LOCK_FILE, type Pruned, afterMerge, prune, tryLock } from "../src/index.ts"
import { Fixture } from "../../core/test/fixture.ts"
import { type Clone, cli, cloneOf, gitIn, run } from "./clone.ts"
import { closeSync } from "node:fs"

const fixtures: Fixture[] = []
const sleepers: Bun.Subprocess[] = []
afterEach(() => {
  for (const p of sleepers.splice(0)) p.kill(9)
  for (const f of fixtures.splice(0)) f.dispose()
})

/** A clone whose base holds a done, a dropped, a started and an open item, and a done and an open mission. */
function landedClone(): Clone {
  const f = new Fixture()
  fixtures.push(f)
  f.item("t-done", { status: "done" })
  f.item("t-drop", { status: "dropped" })
  f.item("t-built", { status: "building" })
  f.item("t-open")
  f.mission("t-m", { status: "done" })
  f.mission("t-n")
  f.write(".gitignore", "target/\nartifacts/\n.env\n")
  f.commit("Records")
  const c = cloneOf(f)
  // A real, nonempty backlog branch that landed by a merge.
  c.git("switch", "-q", "-c", "backlog/landed")
  c.write(c.dir, "notes/landed.txt", "landed\n")
  c.git("add", "-A")
  c.git("commit", "-q", "-m", "Record changes")
  c.git("switch", "-q", "master")
  c.git("merge", "-q", "--no-ff", "-m", "Land records", "backlog/landed")
  c.git("push", "-q", "origin", "master")
  return c
}

const lines = (p: Pruned) => p.said.split("\n")
const keptAs = (p: Pruned, path: string) => p.worktrees.find((w) => w.path === path)?.kept
const branchKept = (p: Pruned, b: string) => p.branches.find((x) => x.branch === b)?.kept

describe("prune", () => {
  test("previews, then removes only clean checkouts of landed work and the branches they free, keeping every other kind", async () => {
    const c = landedClone()
    const home = `${c.dir}-home`
    mkdirSync(home, { recursive: true })
    for (const b of ["t-done", "t-drop", "t-built", "t-m", "t-open", "t-n", "backlog/active", "t3/in-use"]) c.git("branch", b, "master")
    // Git permits a symbolic branch; deleting the landed name must not follow it to the base.
    c.git("symbolic-ref", "refs/heads/t-alias", "refs/heads/master")
    // A done item's branch with a commit the base lacks.
    c.git("branch", "t-ahead", "master")
    const ahead = c.worktree("ahead", "t-ahead")
    c.gitIn(ahead, "commit", "-q", "--allow-empty", "-m", "Unmerged")
    c.gitIn(ahead, "switch", "-q", "--detach", "master")

    const done = c.worktree("done", "t-done")
    c.write(done, "target/debug/build", "output\n")
    const review = c.worktree("review")
    c.write(review, "target/debug/build", "output\n")
    c.write(review, "t3-extension/artifacts/trace", "trace\n")
    const env = c.worktree("env")
    c.write(env, ".env", "SECRET=1\n")
    const dirty = c.worktree("dirty")
    c.write(dirty, ".atelier/items/t-open/item.md", "changed\n")
    const hidden = c.worktree("hidden")
    c.gitIn(hidden, "update-index", "--assume-unchanged", ".atelier/items/t-open/item.md")
    c.write(hidden, ".atelier/items/t-open/item.md", "changed\n")
    const untracked = c.worktree("untracked")
    c.write(untracked, "notes.txt", "mine\n")
    const locked = c.worktree("locked")
    c.git("worktree", "lock", locked)
    const active = c.worktree("active", "backlog/active")
    const open = c.worktree("open", "t-open")
    const spike = c.worktree("spike", "-b", "spike/experiment", "master")
    c.gitIn(spike, "commit", "-q", "--allow-empty", "-m", "Unmerged")
    const loose = c.worktree("loose")
    c.gitIn(loose, "commit", "-q", "--allow-empty", "-m", "Unattached")
    const bisecting = c.worktree("bisecting")
    c.gitIn(bisecting, "bisect", "start")
    const busy = c.worktree("busy")
    sleepers.push(Bun.spawn(["sleep", "60"], { cwd: busy }))
    const here = c.worktree("here")
    const t3 = `${home}/.t3/worktrees/task`
    c.git("worktree", "add", "-q", "--detach", t3, "master")
    const cache = `${home}/.cache/review`
    c.git("worktree", "add", "-q", "--detach", cache, "master")
    const missing = c.worktree("missing")
    rmSync(missing, { recursive: true, force: true })
    const common = c.git("rev-parse", "--path-format=absolute", "--git-common-dir")
    const publish = join(common, "atelier-publish-x")
    c.git("worktree", "add", "-q", "--detach", publish, "master")
    // Give the process a moment to settle into its directory.
    await Bun.sleep(100)

    const preview = await run(prune(c.dir, { cwd: here, home }))
    expect(preview.applied).toBe(false)
    for (const p of [done, review]) expect(lines(preview)).toContain(`Would remove worktree ${p}.`)
    const kept: [string, string | RegExp][] = [
      [c.dir, "main checkout"],
      [here, "current checkout"],
      [env, "ignored local file .env"],
      [dirty, "uncommitted .atelier/items/t-open/item.md"],
      [hidden, "Git skips checking .atelier/items/t-open/item.md"],
      [untracked, "untracked notes.txt"],
      [locked, "locked worktree"],
      [active, "branch backlog/active has no landing evidence"],
      [open, "branch t-open has no landing evidence"],
      [spike, "branch spike/experiment has no landing evidence"],
      [loose, "HEAD is outside the base history"],
      [bisecting, "Git operation in progress (BISECT_START)"],
      [busy, /^in use by process \d+/],
      [t3, "protected checkout location"],
      [cache, "protected checkout location"],
      [missing, "unavailable checkout"],
      [publish, "a private checkout of another Atelier command"],
    ]
    for (const [path, why] of kept) {
      const reason = keptAs(preview, path)
      if (typeof why === "string") expect(`${path}: ${reason}`).toBe(`${path}: ${why}`)
      else expect(reason).toMatch(why)
    }
    for (const b of ["t-done", "t-drop", "t-built", "t-m", "backlog/landed"]) expect(lines(preview)).toContain(`Would delete landed local branch ${b}.`)
    expect(branchKept(preview, "t-ahead")).toBe("no evidence of a landed Atelier branch")
    expect(branchKept(preview, "master")).toBe("checked out")
    // The preview changed nothing.
    expect(existsSync(done) && existsSync(review)).toBe(true)
    expect(c.git("branch", "--list", "t-done")).not.toBe("")

    const applied = await run(prune(c.dir, { cwd: here, home, apply: true }))
    expect(applied.applied).toBe(true)
    for (const p of [done, review]) expect(lines(applied)).toContain(`Removed worktree ${p}.`)
    expect(existsSync(done) || existsSync(review)).toBe(false)
    for (const [path] of kept) if (path !== missing) expect(existsSync(path)).toBe(true)
    expect(c.git("worktree", "list")).toContain(missing)
    expect(c.git("worktree", "list")).toContain(publish)
    for (const b of ["t-done", "t-drop", "t-built", "t-m", "backlog/landed"]) expect(c.git("branch", "--list", b)).toBe("")
    for (const b of ["master", "t-alias", "t-open", "t-n", "backlog/active", "t3/in-use", "spike/experiment", "t-ahead"]) expect(c.git("branch", "--list", b)).not.toBe("")
    expect(c.git("symbolic-ref", "refs/heads/t-alias")).toBe("refs/heads/master")
    // What was kept still reads as it was.
    expect(c.gitIn(env, "status", "--porcelain", "--ignored")).toContain(".env")
    expect(c.gitIn(untracked, "status", "--porcelain")).toContain("notes.txt")

    const again = await run(prune(c.dir, { cwd: here, home }))
    expect(again.said).not.toContain("Would ")
  })

  test("a landed branch's checkout at another commit than the branch's tip is kept", async () => {
    const c = landedClone()
    c.git("branch", "t-done", "master")
    const wt = c.worktree("done", "t-done")
    // The checkout's branch moved ahead of the base: unmerged, so no landing evidence.
    c.gitIn(wt, "commit", "-q", "--allow-empty", "-m", "More")
    const p = await run(prune(c.dir, { cwd: c.dir, home: `${c.dir}-home` }))
    expect(keptAs(p, wt)).toBe("branch t-done has no landing evidence")
  })

  test("with no home directory every checkout outside the Git directory is protected", async () => {
    const c = landedClone()
    const review = c.worktree("review")
    const p = await run(prune(c.dir, { cwd: c.dir, home: undefined }))
    expect(keptAs(p, review)).toBe("protected checkout location")
  })

  test("a landed branch a rebase has reserved is kept, though no checkout has it out", async () => {
    const c = landedClone()
    c.git("switch", "-q", "-c", "side")
    c.write(c.dir, "x.txt", "side\n")
    c.git("add", "-A")
    c.git("commit", "-q", "-m", "Side")
    c.git("switch", "-q", "master")
    const wt = c.worktree("rebasing", "-b", "t-done", "master")
    c.write(wt, "x.txt", "done\n")
    c.gitIn(wt, "add", "-A")
    c.gitIn(wt, "commit", "-q", "-m", "Done")
    c.git("merge", "-q", "--no-ff", "-m", "Merge t-done", "t-done")
    // The rebase stops on the conflict with HEAD detached, and Git keeps the branch's name in its state.
    expect(Bun.spawnSync(["git", "rebase", "side"], { cwd: wt, stdout: "pipe", stderr: "pipe" }).success).toBe(false)
    expect(c.git("worktree", "list", "--porcelain")).toContain(`worktree ${wt}\nHEAD`)
    expect(branchKept(await run(prune(c.dir, { cwd: c.dir, home: `${c.dir}-home` })), "t-done")).toBe("checked out")
    const p = await run(prune(c.dir, { cwd: c.dir, home: `${c.dir}-home`, apply: true }))
    expect(branchKept(p, "t-done")).toBe("checked out")
    expect(c.git("branch", "--list", "t-done")).not.toBe("")
    expect(existsSync(wt)).toBe(true)
  })

  test("a checkout reached through a directory since replaced by a link is kept", async () => {
    const c = landedClone()
    const place = `${c.dir}-place`
    const wt = c.worktree("place/review")
    renameSync(place, `${place}2`)
    symlinkSync(`${place}2`, place)
    const p = await run(prune(c.dir, { cwd: c.dir, home: `${c.dir}-home` }))
    expect(keptAs(p, wt)).toBe("worktree path has moved")
  })

  test("the base is never deleted, even when its name is a done item's and no checkout has it out", async () => {
    const f = new Fixture('schema_version = 3\nslug = "t"\nbase_branch = "t-done"\n')
    fixtures.push(f)
    f.item("t-done", { status: "done" })
    f.commit("Records")
    f.git("branch", "-m", "master", "t-done")
    f.git("config", "atelier.base", "t-done")
    f.git("switch", "-q", "--detach", "t-done")
    const home = `${f.dir}-wt-home`
    expect(branchKept(await run(prune(f.dir, { cwd: f.dir, home })), "t-done")).toBe("no evidence of a landed Atelier branch")
    await run(prune(f.dir, { cwd: f.dir, home, apply: true }))
    expect(await run(afterMerge(f.dir))).toEqual([])
    expect(f.git("branch", "--list", "t-done")).not.toBe("")
  })

  test("the harness's t3/ branches are never deleted, even where the prefix makes them Atelier's", async () => {
    const f = new Fixture('schema_version = 3\nslug = "t"\nbase_branch = "master"\nbranch_prefix = "t3/"\n')
    fixtures.push(f)
    f.item("t-done", { status: "done" })
    f.commit("Records")
    const c = cloneOf(f)
    c.git("branch", "t3/t-done", "master")
    const p = await run(prune(c.dir, { cwd: c.dir, home: `${c.dir}-home`, apply: true }))
    expect(branchKept(p, "t3/t-done")).toBe("no evidence of a landed Atelier branch")
    expect(c.git("branch", "--list", "t3/t-done")).not.toBe("")
  })

  describe("what changes between the judgment and the removal", () => {
    const setup = () => {
      const c = landedClone()
      c.git("branch", "t-done", "master")
      return { c, wt: c.worktree("done", "t-done"), home: `${c.dir}-home` }
    }
    const applyWith = (c: Clone, home: string, opts: { beforeRemove?: (p: string) => void; beforeDelete?: (b: string) => void }) => run(prune(c.dir, { cwd: c.dir, home, apply: true, ...opts }))

    test("a checkout that moved to another commit is kept", async () => {
      const { c, wt, home } = setup()
      const p = await applyWith(c, home, { beforeRemove: (path) => path === wt && gitIn(wt, "switch", "-q", "--detach", "master~1") })
      expect(keptAs(p, wt)).toBe("checkout moved during inspection")
      expect(existsSync(wt)).toBe(true)
      // Its branch is kept with it, as judged.
      expect(branchKept(p, "t-done")).toBe("checked out")
    })

    test("a file written there meanwhile keeps it", async () => {
      const { c, wt, home } = setup()
      const p = await applyWith(c, home, { beforeRemove: (path) => path === wt && writeFileSync(join(wt, "late.txt"), "late\n") })
      expect(keptAs(p, wt)).toBe("untracked late.txt")
      expect(readFileSync(join(wt, "late.txt"), "utf8")).toBe("late\n")
      expect(c.git("branch", "--list", "t-done")).not.toBe("")
    })

    test("a process that started working there meanwhile keeps it", async () => {
      const { c, wt, home } = setup()
      const p = await applyWith(c, home, { beforeRemove: (path) => path === wt && sleepers.push(Bun.spawn(["sleep", "60"], { cwd: wt })) })
      expect(keptAs(p, wt)).toMatch(/^in use by process \d+/)
      expect(existsSync(wt)).toBe(true)
    })

    test("a branch checked out meanwhile is kept", async () => {
      const { c, home } = setup()
      c.git("branch", "t-drop", "master")
      let other = ""
      const p = await applyWith(c, home, { beforeDelete: (b) => void (b === "t-drop" && (other = c.worktree("late", "t-drop"))) })
      expect(branchKept(p, "t-drop")).toBe("checked out")
      expect(existsSync(other)).toBe(true)
      expect(c.git("branch", "--list", "t-drop")).not.toBe("")
    })

    test("a branch moved meanwhile is kept", async () => {
      const { c, home } = setup()
      c.git("branch", "t-built", "master")
      const p = await applyWith(c, home, { beforeDelete: (b) => b === "t-built" && c.git("branch", "-f", "t-built", "master~1") })
      expect(branchKept(p, "t-built")).toContain("t-built")
      expect(c.git("rev-parse", "t-built")).toBe(c.git("rev-parse", "master~1"))
    })
  })

  test("--apply is refused while nothing outside the branches names the base, and changes nothing", async () => {
    const f = new Fixture()
    fixtures.push(f)
    f.item("t-done", { status: "done" })
    f.commit("Records")
    f.git("branch", "t-done")
    const r = cli(f.dir, ["prune", "--apply"])
    expect(r.code).toBe(1)
    expect(r.out).toContain("git config atelier.base master")
    expect(f.git("branch", "--list", "t-done")).not.toBe("")
    // The preview still works.
    expect(cli(f.dir, ["prune"]).out).toContain("Would delete landed local branch t-done.")
  })

  test("--apply waits for a merge's lock, and gives up with exit 3, removing nothing", async () => {
    const c = landedClone()
    c.git("branch", "t-done", "master")
    const common = c.git("rev-parse", "--path-format=absolute", "--git-common-dir")
    const fd = tryLock(join(common, LOCK_FILE))!
    try {
      const r = await Effect.runPromise(Effect.result(prune(c.dir, { apply: true, lockWait: 300 })))
      expect(r._tag).toBe("Failure")
      expect(c.git("branch", "--list", "t-done")).not.toBe("")
    } finally {
      closeSync(fd)
    }
    expect((await run(prune(c.dir, { apply: true, home: `${c.dir}-home` }))).branches.find((b) => b.branch === "t-done")?.deleted).toBe(true)
  })

  test("the CLI previews by default and removes with --apply", () => {
    const c = landedClone()
    c.git("branch", "t-done", "master")
    const wt = c.worktree("done", "t-done")
    const home = `${c.dir}-home`
    const preview = cli(c.dir, ["prune"], { HOME: home })
    expect(preview.code).toBe(0)
    expect(preview.out).toContain(`Would remove worktree ${wt}.`)
    expect(preview.out).toContain("Run `atelier-next prune --apply` to remove them.")
    expect(existsSync(wt)).toBe(true)
    const applied = cli(c.dir, ["prune", "--apply", "--json"], { HOME: home })
    expect(applied.code).toBe(0)
    expect((JSON.parse(applied.out) as Pruned).worktrees.find((w) => w.path === wt)?.removed).toBe(true)
    expect(existsSync(wt)).toBe(false)
    expect(c.git("branch", "--list", "t-done")).toBe("")
  })
})

describe("after a merge", () => {
  test("only landed Atelier branches no checkout has out are deleted, and no checkout is touched", async () => {
    const c = landedClone()
    for (const b of ["t-done", "t-drop", "t-open", "backlog/active", "t3/task"]) c.git("branch", b, "master")
    const reviewing = c.worktree("reviewing", "t-drop")
    const review = c.worktree("review")
    const said = await run(afterMerge(c.dir))
    expect(said).toContain("Deleted landed local branch t-done.")
    expect(said).toContain("Deleted landed local branch backlog/landed.")
    expect(c.git("branch", "--list", "t-done")).toBe("")
    for (const b of ["t-drop", "t-open", "backlog/active", "t3/task", "master"]) expect(c.git("branch", "--list", b)).not.toBe("")
    expect(existsSync(reviewing) && existsSync(review)).toBe(true)
  })

  test("a failure is said, never thrown", async () => {
    const dir = `${process.env.TMPDIR ?? "/tmp"}/atelier-not-a-repo-${process.pid}`
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "x"), "")
    try {
      const said = await run(afterMerge(dir))
      expect(said[0]).toStartWith("Could not finish the local cleanup:")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
