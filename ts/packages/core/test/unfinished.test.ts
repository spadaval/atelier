// A record operation never moves a branch underneath an unfinished Git
// operation in the checkout that has it out (atelier-g9pl). Found in
// atelier-vl73, where `close` committed onto a branch whose checkout was
// resolving a merge conflict.
import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, writeFileSync } from "node:fs"
import { close, file } from "../src/index.ts"
import { Fixture } from "./fixture.ts"
import { commitOn, ok, run } from "./harness.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

const PLANNER = "planner-thread"
const LEAD = "lead-thread"
const BRANCH = "backlog/a-proposal"
const PLAN = `
## Why

The human asked for X on 2026-12-11.

## Outcome

X works.

## Success criteria

- X is tested.

## Scope

Only X.

## Authority

The lead decides the order.

## Result
`

/**
 * An item filed on BRANCH, which a checkout `wt` has out, and commits on
 * either side that conflict: `theirs` on the base, `mine` then `mine2` on the
 * branch.
 */
async function setup() {
  const f = new Fixture()
  fixtures.push(f)
  f.mission("t-m", { planners: [PLANNER], lead: LEAD, body: PLAN }).commit()
  f.git("branch", BRANCH)
  const id = (await ok(f.dir, PLANNER, (s) => file(s, { title: "Maybe", mission: "t-m", branch: BRANCH }))).id
  const theirs = f.write("conflict.txt", "base\n").commit("Base side")
  const wt = `${f.dir}-wt-unfinished`
  f.git("worktree", "add", "-q", wt, BRANCH)
  const mine = commitOn(f, BRANCH, { "conflict.txt": "branch\n" }, "Branch side")
  commitOn(f, BRANCH, { "conflict.txt": "branch, again\n" }, "Branch side again")
  const extra = commitOn(f, BRANCH, { "extra.txt": "extra\n" }, "Extra on the branch")
  const theirs2 = f.write("other.txt", "other\n").commit("Base side again")
  const g = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: wt, stdout: "pipe", stderr: "pipe" })
  return { f, id, wt, theirs, theirs2, mine, extra, g }
}

async function closeRefused(dir: string, id: string) {
  const r = await run(dir, PLANNER, (s) => close(s, id, "No work required.", BRANCH))
  if (r.ok) throw new Error("expected a refusal, but close committed")
  return r.error as unknown as { _tag: string; reason: string; message: string }
}

describe("an unfinished Git operation in the checkout of the branch", () => {
  const cases: { what: string; start: (s: Awaited<ReturnType<typeof setup>>) => void; finish: string; abort: string; held?: string }[] = [
    { what: "a merge", start: ({ g }) => g("merge", "master"), finish: "git commit", abort: "git merge --abort" },
    { what: "a rebase", start: ({ g }) => g("rebase", "master"), finish: "git rebase --continue", abort: "git rebase --abort" },
    { what: "a cherry-pick", start: ({ g, theirs }) => g("cherry-pick", theirs), finish: "git cherry-pick --continue", abort: "git cherry-pick --abort" },
    { what: "a revert", start: ({ g, mine }) => g("revert", "--no-edit", mine), finish: "git revert --continue", abort: "git revert --abort" },
    // Held only in sequencer/: neither CHERRY_PICK_HEAD nor REVERT_HEAD exists.
    {
      what: "a cherry-pick",
      held: " sequence held only in sequencer/",
      start: ({ g, theirs, theirs2 }) => {
        g("cherry-pick", "--no-commit", theirs, theirs2)
        expect(g("rev-parse", "-q", "--verify", "CHERRY_PICK_HEAD").success).toBe(false)
      },
      finish: "git cherry-pick --continue",
      abort: "git cherry-pick --abort",
    },
    {
      what: "a revert",
      held: " sequence held only in sequencer/",
      start: ({ g, wt, mine, extra }) => {
        g("revert", "--no-edit", mine, extra)
        writeFileSync(`${wt}/conflict.txt`, "resolved\n")
        g("add", "conflict.txt")
        expect(g("commit", "--no-edit").success).toBe(true)
        expect(g("rev-parse", "-q", "--verify", "REVERT_HEAD").success).toBe(false)
        expect(g("status", "--porcelain").stdout.toString()).toBe("")
      },
      finish: "git revert --continue",
      abort: "git revert --abort",
    },
    {
      what: "a `git am`",
      start: ({ f, g, wt, theirs }) => {
        const patch = `${wt}.patch`
        writeFileSync(patch, f.git("format-patch", "-1", "--stdout", theirs) + "\n")
        g("am", patch)
      },
      finish: "git am --continue",
      abort: "git am --abort",
    },
  ]

  for (const c of cases)
    test(`refuses before writing while the checkout is in the middle of ${c.what}${c.held ?? ""}, and writes once it is aborted`, async () => {
      const s = await setup()
      const { f, id, wt, g } = s
      c.start(s)
      const before = f.git("rev-parse", BRANCH)
      const status = g("status", "--porcelain").stdout.toString()
      const e = await closeRefused(f.dir, id)
      expect(e._tag).toBe("WriteRefused")
      expect(e.reason).toBe("unfinished")
      expect(e.message).toBe(`${wt} has ${BRANCH} in the middle of ${c.what}, so nothing was written; finish it with \`${c.finish}\` or abort it with \`${c.abort}\`, then repeat the command`)
      expect(f.git("rev-parse", BRANCH)).toBe(before)
      expect(g("status", "--porcelain").stdout.toString()).toBe(status)
      expect(g(...c.abort.split(" ").slice(1)).success).toBe(true)
      await ok(f.dir, PLANNER, (s) => close(s, id, "No work required.", BRANCH))
      expect(f.git("rev-parse", BRANCH)).not.toBe(before)
    })

  test("refuses while the checkout is bisecting the branch, though its HEAD is detached", async () => {
    const { f, id, wt, g } = await setup()
    g("bisect", "start")
    g("bisect", "bad")
    g("bisect", "good", f.git("rev-list", "--max-parents=0", "master"))
    expect(g("symbolic-ref", "-q", "HEAD").success).toBe(false)
    const before = f.git("rev-parse", BRANCH)
    const e = await closeRefused(f.dir, id)
    expect(e.reason).toBe("unfinished")
    expect(e.message).toBe(`${wt} has ${BRANCH} in the middle of a bisect, so nothing was written; end it with \`git bisect reset\`, then repeat the command`)
    expect(f.git("rev-parse", BRANCH)).toBe(before)
  })

  test("a cherry-pick held only in sequencer/ on the bisect's detached HEAD does not hide the bisect", async () => {
    const { f, id, wt, g, theirs, mine } = await setup()
    g("bisect", "start")
    g("bisect", "bad")
    g("bisect", "good", f.git("rev-list", "--max-parents=0", "master"))
    expect(g("symbolic-ref", "-q", "HEAD").success).toBe(false)
    // One of the two picks conflicts whichever commit the bisect stopped at.
    expect(g("cherry-pick", "--no-commit", theirs, mine).success).toBe(false)
    const dir = g("rev-parse", "--absolute-git-dir").stdout.toString().trim()
    expect(existsSync(`${dir}/sequencer/todo`)).toBe(true)
    expect(existsSync(`${dir}/CHERRY_PICK_HEAD`)).toBe(false)
    const before = f.git("rev-parse", BRANCH)
    const status = g("status", "--porcelain").stdout.toString()
    const e = await closeRefused(f.dir, id)
    expect(e.reason).toBe("unfinished")
    expect(e.message).toBe(`${wt} has ${BRANCH} in the middle of a bisect, so nothing was written; end it with \`git bisect reset\`, then repeat the command`)
    expect(f.git("rev-parse", BRANCH)).toBe(before)
    expect(g("status", "--porcelain").stdout.toString()).toBe(status)
    expect(g("cherry-pick", "--abort").success).toBe(true)
    expect(g("bisect", "reset").success).toBe(true)
    await ok(f.dir, PLANNER, (s) => close(s, id, "No work required.", BRANCH))
    expect(f.git("rev-parse", BRANCH)).not.toBe(before)
  })

  test("a checkout mid-merge on another branch does not hold up a branch no checkout has out", async () => {
    const { f, wt, g } = await setup()
    g("merge", "master")
    expect(g("rev-parse", "-q", "--verify", "MERGE_HEAD").success).toBe(true)
    f.git("branch", "backlog/other")
    const other = (await ok(f.dir, PLANNER, (s) => file(s, { title: "Other", mission: "t-m", branch: "backlog/other" }))).id
    const before = f.git("rev-parse", "backlog/other")
    await ok(f.dir, PLANNER, (s) => close(s, other, "No work required.", "backlog/other"))
    expect(f.git("rev-parse", "backlog/other")).not.toBe(before)
  })
})
