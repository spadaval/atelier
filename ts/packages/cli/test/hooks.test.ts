// The pre-commit hook's record rules, ported from the Rust tool's
// (crates/atelier-cli/src/check.rs): staged records read, a status changes
// only as an action changes it, and no commit on the base changes a record.
import { afterAll, expect, test } from "bun:test"
import { Effect } from "effect"
import { Fixture, reviewText } from "../../core/test/fixture.ts"
import { run } from "../src/main.ts"

const f = new Fixture()
afterAll(() => f.dispose())
f.item("t-a").item("t-b").commit()

const hook = async (env: Record<string, string> = {}) => {
  const r = await Effect.runPromise(Effect.result(run(["check", "--hook", "pre-commit", "--repo", f.dir], { T3CODE_THREAD_ID: "me", ...env })))
  if (r._tag === "Failure") throw r.failure
  return r.success
}
const stage = (id: string, status: string) => {
  f.item(id, { status, implementers: status === "open" ? [] : ["me"] })
  f.git("add", "-A")
}
const reset = () => f.git("reset", "-q", "--hard")

test("a status changed as an action changes it passes, and one changed as none does is refused unless passed on purpose", async () => {
  f.git("switch", "-q", "-c", "t-a")
  try {
    stage("t-a", "building")
    expect(await hook()).toEqual({ out: "", code: 0 })
    f.git("commit", "-qm", "Start t-a")
    stage("t-a", "in_review")
    expect(await hook()).toEqual({ out: "", code: 0 })
    reset()

    stage("t-a", "approved")
    const r = await hook()
    expect(r.code).toBe(1)
    expect(r.out).toContain("Rule: a status changes only as an action of the lifecycle changes it.")
    expect(r.out).toContain(".atelier/items/t-a/item.md: status: building to approved.")
    expect(r.out).toContain('ATELIER_SKIP="<reason>"')
    expect(await hook({ ATELIER_SKIP: "fixing a hand edit" })).toEqual({ out: "", code: 0 })
    reset()
  } finally {
    f.git("switch", "-q", "master")
  }
})

test("a staged record that does not read is refused, whatever the reason given", async () => {
  f.git("switch", "-q", "-c", "unread")
  try {
    f.item("t-b", { priority: "urgent" })
    f.git("add", "-A")
    for (const env of [{}, { ATELIER_SKIP: "on purpose" }] as Record<string, string>[]) {
      const r = await hook(env)
      expect(r.code).toBe(1)
      expect(r.out).toContain("These staged records do not read:")
      expect(r.out).toContain(".atelier/items/t-b/item.md")
    }
    reset()
    // A configuration that does not read is refused too.
    f.write(".atelier/config.toml", 'schema_version = 3.0\nslug = "t"\nbase_branch = "master"\n')
    f.git("add", "-A")
    expect((await hook()).out).toContain("schema version 3.0 is not 3")
    reset()
  } finally {
    f.git("switch", "-q", "master")
  }
})

test("a staged record is judged against the others, as Rust's validate judges it, and only staged records' problems refuse", async () => {
  f.git("switch", "-q", "-c", "invalid")
  try {
    f.item("t-b", { body: "## Ready for review\n\n- [ ] It works.\n" })
    f.git("add", "-A")
    let r = await hook()
    expect(r.code).toBe(1)
    expect(r.out).toContain("Rule: a record is valid against the others the index holds. These staged records are not:\n  .atelier/items/t-b/item.md: Goal: the item has no `## Goal` section")
    // As in the Rust hook, a reason passes it on purpose.
    expect(await hook({ ATELIER_SKIP: "on purpose" })).toEqual({ out: "", code: 0 })
    reset()

    f.item("t-b", { blocked_by: ["t-missing"] })
    f.git("add", "-A")
    r = await hook()
    expect(r.out).toContain(".atelier/items/t-b/item.md: blocked_by: `t-missing` names no item")
    // A blocker added in the same commit counts.
    f.item("t-missing")
    f.git("add", "-A")
    expect(await hook()).toEqual({ out: "", code: 0 })
    reset()
    f.git("clean", "-qfd")

    // A conditional plan review is refused, and a mission holding one is still judged, even beside an unchanged review that does not read.
    const outcome = "## Outcome\n\nDone.\n"
    f.mission("t-m", { body: outcome })
    f.write(".atelier/missions/t-m/reviews/1-bad0.md", reviewText({ round: 1, reviewer: "r", verdict: "changes" }).replace("schema_version: 3", "schema_version: bad"))
    f.git("add", "-A")
    f.git("commit", "-qm", "A mission and a review that does not read", "--no-verify")
    f.planReview("t-m", "2-abcd", { round: 2, reviewer: "r", verdict: "conditional" })
    f.git("add", "-A")
    r = await hook()
    expect(r.code).toBe(1)
    expect(r.out).toContain(".atelier/missions/t-m/reviews/2-abcd.md: verdict: conditional, which only an item's review gives")
    expect(r.out).not.toContain("1-bad0")
    f.git("commit", "-qm", "A conditional plan review", "--no-verify")
    f.mission("t-m", { body: "## Why\n\nBecause.\n" })
    f.git("add", "-A")
    r = await hook()
    expect(r.code).toBe(1)
    expect(r.out).toContain(".atelier/missions/t-m/mission.md: Outcome: the mission has no `## Outcome` section")
    expect(r.out).not.toContain("2-abcd")
    expect(r.out).not.toContain("1-bad0")
    reset()

    // A record the commit leaves alone is not this commit's problem, even when a staged one is judged against it.
    f.item("t-a", { blocked_by: ["t-gone"] })
    f.git("add", "-A")
    f.git("commit", "-qm", "An invalid record", "--no-verify")
    f.item("t-b", { priority: "high" })
    f.git("add", "-A")
    expect(await hook()).toEqual({ out: "", code: 0 })
    reset()
  } finally {
    f.git("switch", "-q", "master")
  }
})

test("a commit on the base that changes a record is refused, and passes on purpose", async () => {
  stage("t-b", "dropped")
  const r = await hook()
  expect(r.code).toBe(1)
  expect(r.out).toContain("Rule: only a merge writes the base branch master, so no record changes in a commit on it. This commit changes:\n  .atelier/items/t-b/item.md")
  expect(await hook({ ATELIER_SKIP: "repairing the base" })).toEqual({ out: "", code: 0 })
  reset()
  // A commit on the base that changes no record is not Atelier's to judge.
  f.write("README.md", "hello\n")
  f.git("add", "-A")
  expect(await hook()).toEqual({ out: "", code: 0 })
  reset()
  f.git("clean", "-qfd")
})

test("taking the base in may bring a record as the base has it, and nothing else", async () => {
  f.git("switch", "-q", "-c", "catch-up")
  f.write("notes.txt", "mine\n")
  f.commit("Work on the branch")
  f.git("switch", "-q", "master")
  // The base finished t-b since: its record reads approved there.
  f.item("t-b", { status: "approved", implementers: ["them"] })
  f.commit("Merge t-b")
  f.git("switch", "-q", "catch-up")
  try {
    f.git("merge", "-q", "--no-commit", "--no-ff", "master")
    expect(await hook()).toEqual({ out: "", code: 0 })
    // The same status, but not as the base has it, is the branch's own change.
    f.item("t-b", { status: "approved", implementers: ["them"], title: "Changed here" })
    f.git("add", "-A")
    expect((await hook()).out).toContain(".atelier/items/t-b/item.md: status: open to approved.")
    f.git("merge", "--abort")
    // Without a merge of the base under way, the change is refused.
    f.git("checkout", "-q", "master", "--", ".atelier/items/t-b/item.md")
    expect((await hook()).out).toContain(".atelier/items/t-b/item.md: status: open to approved.")
    reset()
  } finally {
    f.git("switch", "-q", "master")
  }
})
