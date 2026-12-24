// Delivery through a forge, against a controlled forge (`FakeGitHub`, a `gh`
// transport over a local bare repository) and never a live one: CI judged
// on the branch's head, the forge's merge and its refusals, and the clone
// brought up to date afterwards. Every refusal and wait leaves the base, here
// and on the forge, where it was, and a later attempt, once the cause is
// fixed, lands.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ForgeError, Git, GitHubForge, claim, close, drop, takeFinding, file, githubRepository, itemPath, openReview, submit, verdict } from "@atelier/core"
import { type Merged, catchUp, fetchBranches, judgeCi, merge, prune, pullRequestText, share } from "../src/index.ts"
import { Fixture } from "../../core/test/fixture.ts"
import { commitOn, detached, ok, writeFile, withBody } from "../../core/test/harness.ts"
import { FakeGitHub } from "./fake-forge.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

const IMPL = "impl-thread"
const REVIEWER = "reviewer-thread"
const LEAD = "lead-thread"
const summary = "## Summary\n\nI read the change and ran its tests.\n"
const body = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Scope\n\nThis.\n\n## Report\n\nIt works.\n"
const FORGE = '\n[forge]\nprovider = "github"\nremote = "origin"\nci_workflow = "ci.yml"\n'
const CHECK = '\n[[merge_check]]\nname = "has-ok"\nrun = "test -f ok.txt"\n'

/** A repository whose forge is a `FakeGitHub` over a bare repository, reached as https://github.com/t/t.git through `insteadOf`. */
function forged(forge = FORGE) {
  const f = new Fixture(`schema_version = 3\nslug = "t"\nbase_branch = "master"\n${CHECK}${forge}`)
  fixtures.push(f)
  f.git("config", "atelier.base", "master")
  f.mission("t-m", { lead: LEAD })
  f.commit("Agree t-m")
  const bare = `${f.dir}-origin.git`
  Bun.spawnSync(["git", "init", "-q", "--bare", "-b", "master", bare])
  const gh = new FakeGitHub(bare)
  f.git("remote", "add", "origin", gh.url)
  f.git("config", `url.${bare}.insteadOf`, gh.url)
  f.git("push", "-q", "origin", "master")
  f.git("fetch", "-q", "origin")
  return { f, gh }
}

function reviewPath(f: Fixture, id: string, round: number) {
  return f
    .git("log", "-1", "--format=", "--name-only", "--diff-filter=A", id, "--", `.atelier/items/${id}/reviews/`)
    .split("\n")
    .find((p) => p.includes(`/reviews/${round}-`))!
}

/** Files, claims, builds, submits and approves item `id`, with `files` committed on its branch. */
async function approved(f: Fixture, id: string, files: Record<string, string>, mission: string | null = "t-m") {
  f.item(id, { mission })
  f.commit(`File ${id}`)
  if (f.git("remote").split("\n").includes("origin")) f.git("push", "-q", "origin", "master")
  await ok(f.dir, IMPL, (s) => claim(s, id))
  const p = itemPath(id)
  commitOn(f, id, { ...files, [p]: withBody(f, id, p, body) }, `Build ${id}`)
  await ok(f.dir, IMPL, (s) => submit(s, id))
  const wt = detached(f, id)
  await ok(wt, REVIEWER, (s) => openReview(s, id))
  const r = reviewPath(f, id, 1)
  writeFile(wt, r, withBody(f, id, r, summary))
  await ok(wt, REVIEWER, (s) => verdict(s, id, "approve"))
  return f.git("rev-parse", id)
}

type Result = { ok: true; value: Merged } | { ok: false; tag: string; reasons: string[]; message: string }

const options = (gh: FakeGitHub, more: Parameters<typeof merge>[2] = {}): Parameters<typeof merge>[2] => ({ forge: new GitHubForge(gh.transport), ciWait: 200, ciPoll: 40, lockedAnswer: 5_000, ...more })

async function attempt(f: { readonly dir: string }, gh: FakeGitHub, caller: string, branch: string, more: Parameters<typeof merge>[2] = {}): Promise<Result> {
  const r = await Effect.runPromise(Effect.result(merge(f.dir, caller, { branch, ...options(gh, more) })))
  if (r._tag === "Success") return { ok: true, value: r.success }
  const e = r.failure as { _tag?: string; conditions?: readonly { kind: string; reason?: string }[]; message: string }
  return { ok: false, tag: e._tag ?? "", reasons: (e.conditions ?? []).map((c) => (c.kind === "refused" ? `refused:${c.reason}` : c.kind)), message: e.message }
}

/** Asserts the merge did not happen, with the base here and on the forge as it was, and returns why. */
async function held(f: Fixture, gh: FakeGitHub, caller: string, branch: string, tag: "Refused" | "NotYet", more: Parameters<typeof merge>[2] = {}) {
  const here = f.git("rev-parse", "master")
  const there = gh.tip("master")
  const r = await attempt(f, gh, caller, branch, more)
  if (r.ok) throw new Error(`expected ${tag}, but ${branch} merged`)
  expect([r.tag, r.message]).toEqual([tag, expect.any(String)])
  expect(f.git("rev-parse", "master")).toBe(here)
  expect(gh.tip("master")).toBe(there)
  return r
}

async function landed(f: Fixture, gh: FakeGitHub, caller: string, branch: string, more: Parameters<typeof merge>[2] = {}) {
  const r = await attempt(f, gh, caller, branch, more)
  if (!r.ok) throw new Error(`expected ${branch} to merge: ${r.message}`)
  // The forge made the merge, and this clone's base caught up to it.
  expect(f.git("rev-parse", "master")).toBe(gh.tip("master")!)
  expect(r.value.commit).toBe(gh.tip("master"))
  return r.value
}

describe("merging through the forge", () => {
  test("an approved item is pushed, gets a pull request, waits for CI on its head, and the forge merges it", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n", "a.txt": "A\n" })
    const base = f.git("rev-parse", "master")
    gh.run("t-a", head, "completed", "success")
    const said: string[] = []
    const m = await landed(f, gh, IMPL, "t-a", { say: (l) => said.push(l) })
    expect(m.checks.map((c) => [c.id, c.passed])).toEqual([["has-ok", true]])
    // The pull request was opened with the item's title, and merged by the forge with the merge's message.
    expect(gh.pulls.map((p) => [p.head, p.state, p.title])).toEqual([["t-a", "MERGED", "t-a: Item t-a"]])
    expect(m.pull?.number).toBe(1)
    expect(said.join("\n")).toContain("its pull request is #1")
    expect(gh.git("log", "-1", "--format=%P", "master")).toBe(`${base} ${head}`)
    const msg = gh.git("log", "-1", "--format=%B", "master")
    expect(msg).toStartWith("Merge t-a: Item t-a")
    expect(msg.trim().split("\n").at(-1)).toBe("Atelier-Merge: t-a")
    // The forge was asked to merge exactly the judged head.
    const asked = gh.calls.find((c) => c[0] === "pr" && c[1] === "merge")!
    expect(asked[asked.indexOf("--match-head-commit") + 1]).toBe(head)
    // The clone caught up, and the branch is gone here and on the forge.
    expect(existsSync(join(f.dir, "a.txt"))).toBe(true)
    expect(gh.tip("t-a")).toBeNull()
    expect(f.git("branch", "--list", "t-a")).toBe("")
    expect(f.git("for-each-ref", "refs/remotes/origin/t-a")).toBe("")
    expect(m.cleanup).toContain("Deleted t-a on origin.")
    expect(m.cleanup).toContain("Brought master up to origin/master at " + gh.tip("master")!.slice(0, 12) + ".")
  })

  test("CI counts only for the head: a failed run of the commit before a fix never fails it, and a missing run is waited for (atelier-hlvq)", async () => {
    const { f, gh } = forged()
    const h1 = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", h1, "completed", "failure")
    // CI is judged in the wait before the lock, so neither the lock nor the merge checks are reached.
    let checked = false
    const failed = await held(f, gh, IMPL, "t-a", "Refused", { afterChecks: () => void (checked = true) })
    expect(checked).toBe(false)
    expect(failed.reasons).toEqual(["refused:ci"])
    expect(failed.message).toContain(`failed on ${h1.slice(0, 12)}`)
    // The fix is pushed; the forge has not started a run of it yet.
    const h2 = commitOn(f, "t-a", { "fix.txt": "fixed\n" }, "Fix")
    const none = await held(f, gh, IMPL, "t-a", "NotYet", { afterChecks: () => void (checked = true) })
    expect(checked).toBe(false)
    expect(none.reasons).toEqual(["refused:ci"])
    expect(none.message).toContain(`no run on ${h2.slice(0, 12)}`)
    expect(gh.tip("t-a")).toBe(h2)
    const run = gh.run("t-a", h2, "in_progress", null)
    expect((await held(f, gh, IMPL, "t-a", "NotYet")).message).toContain("has not finished")
    ;(run as { status: string }).status = "completed"
    ;(run as { conclusion: string | null }).conclusion = "success"
    await landed(f, gh, IMPL, "t-a")
  })

  test("a run on an earlier commit counts only when the head differs from it in records alone", async () => {
    const f = new Fixture()
    fixtures.push(f)
    const g = new Git(f.dir)
    const code = f.write("a.txt", "a\n").commit("Code")
    const records = f.write(".atelier/items/t-x/notes.md", "n\n").commit("Records")
    const more = f.write("b.txt", "b\n").commit("More code")
    const at = (sha: string, conclusion: string | null, status = "completed", id = 1, createdAt = "2026-01-01T00:00:01Z") => ({ id, headSha: sha, status, conclusion, url: "", createdAt })
    const judge = (runs: Parameters<typeof judgeCi>[1], head: string) => Effect.runPromise(judgeCi(g, runs, head)).then((s) => s.kind)
    expect(await judge([at(code, "failure")], records)).toBe("failed")
    expect(await judge([at(code, "success")], records)).toBe("passed")
    expect(await judge([at(code, "success")], more)).toBe("pending")
    expect(await judge([at(code, "failure")], more)).toBe("pending")
    expect(await judge([at("f".repeat(40), "success")], code)).toBe("pending")
    // The latest finished run decides; one still running after a failure is waited for; a cancelled one decides nothing.
    expect(await judge([at(more, "success", "completed", 1), at(more, "failure", "completed", 2, "2026-01-01T00:00:02Z")], more)).toBe("failed")
    expect(await judge([at(more, "failure", "completed", 1), at(more, null, "in_progress", 2, "2026-01-01T00:00:02Z")], more)).toBe("pending")
    expect(await judge([at(more, "success", "completed", 1), at(more, "cancelled", "completed", 2, "2026-01-01T00:00:02Z")], more)).toBe("passed")
  })

  test("only the lead's reason naming the workflow passes failed CI, and an unreadable forge is waited on, whoever asks", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", head, "completed", "failure")
    expect((await held(f, gh, IMPL, "t-a", "Refused", { skip: "ci.yml: flaky" })).reasons).toContain("refused:not lead")
    expect((await held(f, gh, LEAD, "t-a", "Refused", { skip: "CI is flaky" })).reasons).toContain("refused:not a rule")
    gh.runsBroken = "HTTP 502: Bad Gateway"
    const broken = await held(f, gh, LEAD, "t-a", "NotYet", { skip: "ci.yml: the runner is down" })
    expect([broken.reasons, broken.message]).toEqual([["refused:forge"], expect.stringContaining("502")])
    gh.runsBroken = null
    const m = await landed(f, gh, LEAD, "t-a", { skip: "ci.yml: the runner is down" })
    expect(m.overridden?.rules).toEqual([`CI ci.yml failed on ${head.slice(0, 12)}`])
    expect(gh.git("log", "-1", "--format=%B", "master").trim().split("\n").slice(-2)).toEqual([`Atelier-Skip: CI ci.yml failed on ${head.slice(0, 12)}: ci.yml: the runner is down`, `Atelier-Skip-By: ${LEAD}`])
  })

  test("on an item in no mission, its holder's reason naming the workflow passes failed CI", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" }, null)
    gh.run("t-a", head, "completed", "failure")
    expect((await held(f, gh, IMPL, "t-a", "Refused", { skip: "CI is flaky" })).reasons).toContain("refused:not a rule")
    expect((await landed(f, gh, IMPL, "t-a", { skip: "ci.yml: the runner is down" })).overridden?.by).toBe(IMPL)
  })

  test("the forge's refusals: behind, blocked and unknown are waited on, a conflict refuses, and each leaves both bases; then it lands", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", head, "completed", "success")
    gh.holdup = { mergeStateStatus: "BEHIND" }
    expect((await held(f, gh, IMPL, "t-a", "NotYet")).reasons).toEqual(["refused:behind"])
    gh.holdup = { mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED" }
    expect((await held(f, gh, IMPL, "t-a", "NotYet")).message).toContain("a review the base's protection requires")
    gh.holdup = { mergeStateStatus: "UNKNOWN" }
    expect((await held(f, gh, IMPL, "t-a", "NotYet")).message).toContain("still working out")
    gh.holdup = { mergeStateStatus: "DIRTY" }
    expect((await held(f, gh, IMPL, "t-a", "Refused")).reasons).toEqual(["refused:conflict"])
    gh.holdup = { mergeStateStatus: "HAS_HOOKS" }
    expect((await held(f, gh, IMPL, "t-a", "Refused")).reasons).toEqual(["refused:forge"])
    expect(gh.pulls.map((p) => p.state)).toEqual(["OPEN"])
    gh.holdup = null
    await landed(f, gh, IMPL, "t-a")
  })

  test("a head pushed to the forge after it was judged refuses; the pushed commit is kept and, brought in, lands", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", head, "completed", "success")
    // Another clone pushes to the branch while this merge runs its checks.
    const tree = f.git("rev-parse", `${head}^{tree}`)
    const theirs = f.git("commit-tree", tree, "-p", head, "-m", "Theirs")
    const moved = await held(f, gh, IMPL, "t-a", "Refused", { beforeMove: () => void f.git("push", "-q", "origin", `${theirs}:refs/heads/t-a`) })
    expect(moved.reasons).toEqual(["refused:moved"])
    expect(gh.tip("t-a")).toBe(theirs)
    // Pushing never forces, so the next attempt is refused until the commit is brought in.
    expect((await held(f, gh, IMPL, "t-a", "Refused")).reasons).toEqual(["refused:behind"])
    expect(gh.tip("t-a")).toBe(theirs)
    f.git("fetch", "-q", "origin", "t-a")
    // No checkout has t-a out, so it fast-forwards to the forge's commit.
    f.git("update-ref", "refs/heads/t-a", "refs/remotes/origin/t-a", head)
    const now = f.git("rev-parse", "t-a")
    gh.run("t-a", now, "completed", "success")
    await landed(f, gh, IMPL, "t-a")
    expect(f.git("merge-base", "--is-ancestor", theirs, "master")).toBe("")
  })

  test("an answer that comes too late is read again: the forge merged, so the merge stands", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", head, "completed", "success")
    gh.lateAnswer = true
    const m = await landed(f, gh, IMPL, "t-a")
    expect(m.said).toContain("as it said once asked again")
    expect(gh.tip("t-a")).toBeNull()
  })

  test("killed after the forge merged, a merge run again reads the forge and only cleans up", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", head, "completed", "success")
    gh.holdup = { mergeStateStatus: "BLOCKED" }
    await held(f, gh, IMPL, "t-a", "NotYet")
    // The forge merges it after all, and nothing in this clone recorded that.
    gh.holdup = null
    const forgeMerge = gh.mergeNow(gh.pullOf("t-a")!, "Merge t-a by hand")
    const r = await attempt(f, gh, IMPL, "t-a")
    if (!r.ok) throw new Error(r.message)
    expect([r.value.commit, r.value.said]).toEqual([null, "t-a has already merged into master."])
    expect(f.git("rev-parse", "master")).toBe(forgeMerge)
    expect(gh.tip("t-a")).toBeNull()
    expect(f.git("branch", "--list", "t-a")).toBe("")
    expect(gh.calls.filter((c) => c[0] === "pr" && c[1] === "merge").length).toBe(1)
  })

  test("the branch on the forge is deleted only while it is still the merged head", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", head, "completed", "success")
    const late = f.git("commit-tree", f.git("rev-parse", `${head}^{tree}`), "-p", head, "-m", "Late")
    gh.afterMerge = () => void f.git("push", "-q", "origin", `${late}:refs/heads/t-a`)
    const m = await landed(f, gh, IMPL, "t-a")
    expect(gh.tip("t-a")).toBe(late)
    expect(m.cleanup.join("\n")).toContain("Kept t-a on origin")
  })

  test("a backlog branch that drops an item closes the item's pull request, with no CI wait", async () => {
    const { f, gh } = forged()
    f.item("t-b", { mission: "t-m" }).commit("File t-b")
    f.git("push", "-q", "origin", "master")
    const other = gh.open("t-b")
    f.git("branch", "backlog/drop-b")
    await ok(f.dir, LEAD, (s) => drop(s, "t-b", "Not needed", "backlog/drop-b"))
    // An item the branch files, whose branch some clone has a pull request of, is not dropped, so its pull request stays.
    const filed = await ok(f.dir, LEAD, (s) => file(s, { title: "Later", mission: "t-m", branch: "backlog/drop-b" }))
    const kept = gh.open(filed.id)
    const m = await landed(f, gh, LEAD, "backlog/drop-b")
    expect(kept.state).toBe("OPEN")
    expect(other.state).toBe("CLOSED")
    expect(other.comments).toEqual(["t-b was dropped on master by the merge of backlog/drop-b."])
    expect(m.cleanup).toContain("Closed pull request #1 of dropped t-b.")
    expect(gh.calls.some((c) => c[0] === "api" && c[5]!.includes("/runs"))).toBe(false)
  })

  test("a forge that cannot be named or reached refuses before anything is pushed", async () => {
    const gitlab = forged(FORGE.replace("github", "gitlab"))
    await approved(gitlab.f, "t-a", { "ok.txt": "ok\n" })
    expect((await held(gitlab.f, gitlab.gh, IMPL, "t-a", "Refused")).message).toContain("`gitlab`")

    const { f, gh } = forged()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.signedOut = true
    expect((await held(f, gh, IMPL, "t-a", "Refused")).message).toContain("gh auth login")
    expect(gh.tip("t-a")).toBeNull()
    gh.signedOut = false
    f.git("config", "remote.origin.url", `${f.dir}-origin.git`)
    expect((await held(f, gh, IMPL, "t-a", "Refused")).message).toContain("names no GitHub repository")
  })

  test("an item's gate holds before anything is pushed or a pull request opened", async () => {
    const { f, gh } = forged()
    f.item("t-a", { mission: "t-m" }).commit("File t-a")
    f.git("push", "-q", "origin", "master")
    await ok(f.dir, IMPL, (s) => claim(s, "t-a"))
    commitOn(f, "t-a", { "ok.txt": "ok\n" }, "Build")
    expect((await held(f, gh, IMPL, "t-a", "Refused")).reasons).toContain("no approval")
    expect([gh.tip("t-a"), gh.pulls.length]).toEqual([null, 0])
  })

  test("submit's share pushes the branch and opens its pull request once, and says why when it cannot", async () => {
    const { f, gh } = forged()
    f.item("t-a", { mission: "t-m" }).commit("File t-a")
    await ok(f.dir, IMPL, (s) => claim(s, "t-a"))
    const head = f.git("rev-parse", "t-a")
    const s = await Effect.runPromise(Effect.flatMap(Effect.succeed(new Git(f.dir)), (g) => share(g, { slug: "t", baseBranch: "master", branchPrefix: "", forgeRemote: "origin", forgeProvider: "github", ciWorkflow: "ci.yml" }, "t-a", head, pullRequestText("t-a", "t-a", "Item t-a", "master", "item"), new GitHubForge(gh.transport))))
    expect([s.pushed.pushed, s.pull?.number, s.problem]).toEqual([true, 1, null])
    expect(gh.tip("t-a")).toBe(head)
    const again = await Effect.runPromise(share(new Git(f.dir), { slug: "t", baseBranch: "master", branchPrefix: "", forgeRemote: "origin", forgeProvider: "github", ciWorkflow: null }, "t-a", head, { title: "x", body: "y" }, new GitHubForge(gh.transport)))
    expect([again.pull?.number, gh.pulls.length]).toEqual([1, 1])
    gh.signedOut = true
    const out = await Effect.runPromise(share(new Git(f.dir), { slug: "t", baseBranch: "master", branchPrefix: "", forgeRemote: "origin", forgeProvider: "github", ciWorkflow: null }, "t-a", head, { title: "x", body: "y" }, new GitHubForge(gh.transport)))
    expect([out.pushed.pushed, out.pull, out.problem]).toEqual([true, null, expect.stringContaining("gh auth login")])
  })
})

describe("what the forge's base is", () => {
  test("a local base ahead of the forge's is refused, since the forge merges onto its own; brought back, the branch lands", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", head, "completed", "success")
    const forgeBase = gh.tip("master")
    f.write("local.txt", "only here\n").commit("Local only")
    const r = await held(f, gh, IMPL, "t-a", "Refused")
    expect([r.reasons, r.message]).toEqual([["refused:moved"], expect.stringContaining("origin/master does not hold")])
    expect([gh.tip("master"), gh.tip("t-a"), gh.pulls.length]).toEqual([forgeBase, null, 0])
    f.git("reset", "-q", "--hard", "origin/master")
    await landed(f, gh, IMPL, "t-a")
  })

  test("a forge that says the pull request merged at another head is not taken as this merge; run again, it reads the forge's base", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", head, "completed", "success")
    const late = f.git("commit-tree", f.git("rev-parse", `${head}^{tree}`), "-p", head, "-m", "Late")
    gh.afterMerge = () => {
      f.git("push", "-q", "origin", `${late}:refs/heads/t-a`)
      gh.pulls[0]!.mergedAt = late
    }
    gh.lateAnswer = true
    const r = await attempt(f, gh, IMPL, "t-a")
    expect(r.ok ? [] : [r.tag, r.reasons]).toEqual(["Refused", ["refused:moved"]])
    gh.afterMerge = null
    gh.lateAnswer = false
    const again = await attempt(f, gh, IMPL, "t-a")
    if (!again.ok) throw new Error(again.message)
    expect(again.value.said).toBe("t-a has already merged into master.")
    expect(f.git("rev-parse", "master")).toBe(gh.tip("master")!)
    // The forge's copy moved past the merge, so it stays.
    expect(gh.tip("t-a")).toBe(late)
  })
})

describe("reading the forge again", () => {
  /** Lands a commit on the forge's base from another clone, as another merge would. */
  function elsewhere(f: Fixture, name: string) {
    const other = `${f.dir}-wt-${name}`
    if (!existsSync(other)) Bun.spawnSync(["git", "clone", "-q", `${f.dir}-origin.git`, other])
    const o = (...a: string[]) => Bun.spawnSync(["git", "-c", "user.name=O", "-c", "user.email=o@atelier.invalid", ...a], { cwd: other, stdout: "pipe", stderr: "pipe" })
    o("pull", "-q", "origin", "master")
    Bun.write(join(other, `${name}.txt`), "x\n")
    o("add", ".")
    o("commit", "-q", "-m", `Elsewhere ${name}`)
    o("push", "-q", "origin", "HEAD:master")
  }

  test("a base the forge moved while CI was waited for is read under the lock, so the merge lands on it in one attempt", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", head, "completed", "success")
    let once = true
    gh.onRuns = () => {
      if (once) elsewhere(f, "meanwhile")
      once = false
    }
    const before = gh.tip("master")
    await landed(f, gh, IMPL, "t-a")
    expect(gh.git("log", "-1", "--format=%P", "master").split(" ")[0]).not.toBe(before)
    expect(existsSync(join(f.dir, "meanwhile.txt"))).toBe(true)
  })

  test("a base the forge moved while the checks ran refuses, since the checks judged another tree; the next attempt lands", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", head, "completed", "success")
    const r = await attempt(f, gh, IMPL, "t-a", { afterChecks: () => elsewhere(f, "during") })
    expect(r.ok ? [] : [r.tag, r.reasons]).toEqual(["Refused", ["refused:moved"]])
    expect(gh.pulls[0]!.state).toBe("OPEN")
    await landed(f, gh, IMPL, "t-a")
  })

  test("CI is read again under the lock: a run that failed on the head since the wait refuses", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", head, "completed", "success")
    const r = await held(f, gh, IMPL, "t-a", "Refused", { afterChecks: () => void gh.run("t-a", head, "completed", "failure") })
    expect(r.reasons).toEqual(["refused:ci"])
    gh.run("t-a", head, "completed", "success")
    await landed(f, gh, IMPL, "t-a")
  })
})

describe("after the merge, and while it waits", () => {
  test("the forge's merge, first and when run again, ends by deleting every other landed local branch, after the base caught up (atelier-65c9)", async () => {
    const { f, gh } = forged()
    const b = await approved(f, "t-b", { "ok.txt": "ok\n", "b.txt": "B\n" })
    gh.run("t-b", b, "completed", "success")
    await landed(f, gh, IMPL, "t-b")
    // A local copy of the landed branch, as another clone's fetch or an older tool leaves it.
    f.git("branch", "t-b", b)
    const a = await approved(f, "t-a", { "ok.txt": "ok\n", "a.txt": "A\n" })
    gh.run("t-a", a, "completed", "success")
    const m = await landed(f, gh, IMPL, "t-a")
    expect(m.cleanup).toContain("Deleted landed local branch t-b.")
    expect(m.cleanup.at(-1)).toBe("Deleted landed local branch t-b.")
    expect(m.cleanup.indexOf("Brought master up to origin/master at " + gh.tip("master")!.slice(0, 12) + ".")).toBeGreaterThanOrEqual(0)
    expect(f.git("branch", "--list", "t-b")).toBe("")
    // Run again after the forge merged, the merge only cleans up, and that cleanup ends the same way.
    f.git("branch", "t-b", b)
    f.git("branch", "t-a", a)
    const r = await attempt(f, gh, IMPL, "t-a")
    if (!r.ok) throw new Error(r.message)
    expect(r.value.said).toBe("t-a has already merged into master.")
    expect(r.value.cleanup.at(-1)).toBe("Deleted landed local branch t-b.")
    expect(f.git("branch", "--list", "t-b")).toBe("")
    expect(f.git("rev-parse", "master")).toBe(gh.tip("master")!)
  })

  test("a branch that landed only in this clone is not deleted on the forge, and a local base with its own commits is never moved back", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    f.git("push", "-q", "origin", "t-a")
    // Landed here by hand, never on the forge: the forge's copy of the branch is all it has.
    f.merge("t-a")
    const local = f.git("rev-parse", "master")
    const r = await attempt(f, gh, IMPL, "t-a")
    if (!r.ok) throw new Error(r.message)
    expect(r.value.said).toBe("t-a has already merged into master.")
    expect(gh.tip("t-a")).toBe(head)
    expect(r.value.cleanup.join("\n")).toContain("Kept t-a on origin: origin/master does not hold")
    expect(r.value.cleanup.join("\n")).toContain("Left master where it was")
    expect(f.git("rev-parse", "master")).toBe(local)
  })

  test("work that moves this clone while CI is waited for is caught under the lock: the base gaining a local commit, or the branch a new head", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", head, "completed", "success")
    let once = true
    gh.onRuns = () => {
      if (once) f.write("local.txt", "x\n").commit("Local only")
      once = false
    }
    const ahead = await attempt(f, gh, IMPL, "t-a")
    expect(ahead.ok ? [] : [ahead.tag, ahead.message]).toEqual(["Refused", expect.stringContaining("origin/master (")])
    f.git("reset", "-q", "--hard", "origin/master")
    once = true
    let next = ""
    gh.onRuns = () => {
      if (once) {
        next = commitOn(f, "t-a", { "more.txt": "more\n" }, "More")
        gh.run("t-a", next, "completed", "success")
      }
      once = false
    }
    const moved = await attempt(f, gh, IMPL, "t-a")
    expect(moved.ok ? [] : [moved.tag, moved.reasons, moved.message]).toEqual(["Refused", ["refused:moved"], expect.stringContaining("while the merge waited for the forge")])
    gh.onRuns = null
    await landed(f, gh, IMPL, "t-a")
    expect(gh.git("log", "-1", "--format=%P", "master").split(" ")[1]).toBe(next)
  })
})

describe("the GitHub adapter", () => {
  test("remote URLs name the host and repository, and nothing else does", () => {
    for (const url of ["git@github.com:spadaval/atelier.git", "ssh://git@github.com/spadaval/atelier.git", "ssh://git@github.com:22/spadaval/atelier", "https://github.com/spadaval/atelier", "https://github.com/spadaval/atelier.git/", "https://user@github.com/spadaval/atelier.git"])
      expect(githubRepository(url)).toEqual({ host: "github.com", slug: "spadaval/atelier" })
    for (const url of ["/srv/git/atelier.git", "file:///srv/atelier", "https://github.com/spadaval", "./atelier"]) expect(githubRepository(url)).toBeNull()
  })

  test("a gh that needs a sign-in is told apart, and an answer missing what a decision needs is an error, not a default", async () => {
    const repo = { host: "github.com", slug: "t/t" }
    const answer = (code: number, stdout: string, stderr = "") => new GitHubForge(async () => ({ code, stdout, stderr }))
    const reason = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof ForgeError ? e.reason : `other: ${e}`))
    expect(await reason(answer(4, "", "To get started with GitHub CLI, please run the login command").signedIn(repo))).toBe("signed out")
    expect(await reason(answer(1, "", "HTTP 502").signedIn(repo))).toBe("unreachable")
    expect(await reason(answer(0, '{"workflow_runs":[{"id":1,"head_sha":"a","status":"completed","created_at":"2026-01-01T00:00:00Z"}]}').branchRuns(repo, "ci.yml", "b"))).toBe("ok")
    expect(await reason(answer(0, '{"workflow_runs":[{"id":1,"status":"completed","conclusion":"success"}]}').branchRuns(repo, "ci.yml", "b"))).toBe("unreachable")
    expect(await reason(answer(0, '{"runs":[]}').branchRuns(repo, "ci.yml", "b"))).toBe("unreachable")
    expect(await reason(answer(0, "not json").openPullRequest(repo, "b", "master"))).toBe("unreachable")
    expect(await reason(answer(0, '{"state":"OPEN","headRefOid":"a"}').mergeState(repo, 1))).toBe("unreachable")
    expect(await reason(new GitHubForge(async () => ({ code: 0, stdout: "[]", stderr: "" })).openPullRequest({ ...repo, deadline: Date.now() - 1 }, "b", "master"))).toBe("unreachable")
  })
})

describe("round 1's findings", () => {
  test("catching up never overwrites a file Git ignores where the merge brings a tracked one (1-2jte.1)", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n", "private.txt": "new tracked content\n" })
    gh.run("t-a", head, "completed", "success")
    writeFile(f.dir, ".git/info/exclude", "private.txt\n")
    writeFile(f.dir, "private.txt", "existing local data\n")
    const local = f.git("rev-parse", "master")
    const m = await attempt(f, gh, IMPL, "t-a")
    if (!m.ok) throw new Error(m.message)
    // The forge merged; this clone's base is left behind, and says why.
    expect(await Bun.file(join(f.dir, "private.txt")).text()).toBe("existing local data\n")
    expect(f.git("rev-parse", "master")).toBe(local)
    expect(m.value.cleanup.join("\n")).toContain("its checkout holds private.txt")
    // Moved aside, a rerun catches up.
    f.remove("private.txt")
    const again = await attempt(f, gh, IMPL, "t-a")
    expect(again.ok && f.git("rev-parse", "master")).toBe(gh.tip("master")!)
  })

  test("a branch the forge merged stays while the catch-up leaves the local base behind, so the rerun can finish; prune keeps it and a checkout of it too (atelier-65c9)", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n", "private.txt": "new tracked content\n" })
    gh.run("t-a", head, "completed", "success")
    writeFile(f.dir, ".git/info/exclude", "private.txt\n")
    writeFile(f.dir, "private.txt", "existing local data\n")
    const m = await attempt(f, gh, IMPL, "t-a")
    if (!m.ok) throw new Error(m.message)
    expect(m.value.cleanup.join("\n")).toContain("its checkout holds private.txt")
    expect(m.value.cleanup).not.toContain("Deleted landed local branch t-a.")
    expect(f.git("rev-parse", "t-a")).toBe(head)
    // The forge's base holds it, so the base every command reads does, but the local base does not yet.
    const wt = `${f.dir}-wt-at-head`
    f.git("worktree", "add", "-q", "--detach", wt, head)
    const p = await Effect.runPromise(prune(f.dir, { apply: true, home: `${f.dir}-home` }))
    expect(p.branches.find((b) => b.branch === "t-a")?.kept).toBe("no evidence of a landed Atelier branch")
    expect(p.worktrees.find((w) => w.path.endsWith("-wt-at-head"))?.kept).toBe("HEAD is outside the base history")
    expect(f.git("rev-parse", "t-a")).toBe(head)
    // Moved aside, the rerun catches up, and then the branch goes.
    f.remove("private.txt")
    const again = await attempt(f, gh, IMPL, "t-a")
    if (!again.ok) throw new Error(again.message)
    expect(f.git("rev-parse", "master")).toBe(gh.tip("master")!)
    expect(f.git("branch", "--list", "t-a")).toBe("")
    f.git("worktree", "remove", wt)
  })

  test("a merge without a forge never overwrites an ignored file either; moved aside, it lands (1-2jte.1)", async () => {
    const f = new Fixture(`schema_version = 3\nslug = "t"\nbase_branch = "master"\n${CHECK}`)
    fixtures.push(f)
    f.git("config", "atelier.base", "master")
    f.mission("t-m", { lead: LEAD }).commit("Agree t-m")
    f.item("t-a", { mission: "t-m" }).commit("File t-a")
    await ok(f.dir, IMPL, (s) => claim(s, "t-a"))
    commitOn(f, "t-a", { "ok.txt": "ok\n", "cache/private.txt": "tracked\n", [itemPath("t-a")]: withBody(f, "t-a", itemPath("t-a"), body) }, "Build t-a")
    await ok(f.dir, IMPL, (s) => submit(s, "t-a"))
    const wt = detached(f, "t-a")
    await ok(wt, REVIEWER, (s) => openReview(s, "t-a"))
    const r = reviewPath(f, "t-a", 1)
    writeFile(wt, r, withBody(f, "t-a", r, summary))
    await ok(wt, REVIEWER, (s) => verdict(s, "t-a", "approve"))
    // An ignored file where the merge needs a directory.
    writeFile(f.dir, ".git/info/exclude", "cache\n")
    writeFile(f.dir, "cache", "local cache\n")
    const before = f.git("rev-parse", "master")
    const no = await Effect.runPromise(Effect.result(merge(f.dir, IMPL, { branch: "t-a" })))
    expect(no._tag === "Failure" && (no.failure as Error).message).toContain("holds cache, untracked or ignored")
    expect([f.git("rev-parse", "master"), await Bun.file(join(f.dir, "cache")).text()]).toEqual([before, "local cache\n"])
    f.remove("cache")
    const yes = await Effect.runPromise(Effect.result(merge(f.dir, IMPL, { branch: "t-a" })))
    expect(yes._tag).toBe("Success")
  })

  test("a merge the forge only queued is not taken as merged, and closes nothing; once it lands, a rerun finishes (1-2jte.2)", async () => {
    const { f, gh } = forged()
    f.item("t-b", { mission: "t-m" }).commit("File t-b")
    f.git("push", "-q", "origin", "master")
    const other = gh.open("t-b")
    f.git("branch", "backlog/drop-b")
    await ok(f.dir, LEAD, (s) => drop(s, "t-b", "Not needed", "backlog/drop-b"))
    gh.queued = true
    const q = await held(f, gh, LEAD, "backlog/drop-b", "NotYet")
    expect(q.message).toContain("has not merged it yet")
    expect([other.state, gh.pullOf("backlog/drop-b")?.state]).toEqual(["OPEN", "OPEN"])
    // The queue merges it later.
    gh.mergeNow(gh.pullOf("backlog/drop-b")!, "Merge backlog/drop-b")
    gh.queued = false
    const r = await attempt(f, gh, LEAD, "backlog/drop-b")
    expect(r.ok && r.value.said).toBe("backlog/drop-b has already merged into master.")
    expect(other.state).toBe("CLOSED")
  })

  test("a CI workflow the forge's base starts requiring while the merge waits holds the merge (1-2jte.3)", async () => {
    const { f, gh } = forged()
    const head = await approved(f, "t-a", { "ok.txt": "ok\n" })
    gh.run("t-a", head, "completed", "success")
    let once = true
    gh.onRuns = () => {
      if (!once) return
      once = false
      f.write(".atelier/config.toml", f.config.replace("ci.yml", "strict.yml")).commit("Require strict.yml")
      f.git("push", "-q", "origin", "master")
    }
    const changed = await attempt(f, gh, IMPL, "t-a")
    expect(changed.ok ? [] : [changed.tag, changed.message]).toEqual(["Refused", expect.stringContaining("its CI workflow is now strict.yml")])
    // Judged again under the new policy, it waits for strict.yml, then lands once that passes.
    gh.onRuns = null
    const waits = await attempt(f, gh, IMPL, "t-a")
    expect(waits.ok ? [] : [waits.tag, waits.message]).toEqual(["NotYet", expect.stringContaining("CI strict.yml has no run")])
    // A policy this clone has not fetched yet is read from the forge before any wait, so the merge waits on it rather than being refused late.
    gh.run("t-a", head, "completed", "success", "strict.yml")
    const old = f.git("rev-parse", "master")
    f.write(".atelier/config.toml", f.config.replace("ci.yml", "stricter.yml")).commit("Require stricter.yml")
    f.git("push", "-q", "origin", "master")
    f.git("reset", "-q", "--hard", old)
    f.git("update-ref", "refs/remotes/origin/master", old)
    const unfetched = await attempt(f, gh, IMPL, "t-a")
    expect(unfetched.ok ? [] : [unfetched.tag, unfetched.message]).toEqual(["NotYet", expect.stringContaining("CI stricter.yml has no run")])
    gh.run("t-a", head, "completed", "success", "stricter.yml")
    await landed(f, gh, IMPL, "t-a")
    expect(gh.calls.filter((c) => c[0] === "api" && c[5]!.endsWith("/runs")).at(-1)![5]).toContain("/stricter.yml/")
  })

  test("a rerun after the forge merged a drop closes the dropped item's pull request (1-2jte.4)", async () => {
    const { f, gh } = forged()
    f.item("t-b", { mission: "t-m" }).commit("File t-b")
    f.git("push", "-q", "origin", "master")
    const other = gh.open("t-b")
    f.git("branch", "backlog/drop-b")
    await ok(f.dir, LEAD, (s) => drop(s, "t-b", "Not needed", "backlog/drop-b"))
    gh.holdup = { mergeStateStatus: "BLOCKED" }
    await held(f, gh, LEAD, "backlog/drop-b", "NotYet")
    gh.holdup = null
    gh.mergeNow(gh.pullOf("backlog/drop-b")!, "Merge backlog/drop-b")
    const r = await attempt(f, gh, LEAD, "backlog/drop-b")
    if (!r.ok) throw new Error(r.message)
    expect(other.state).toBe("CLOSED")
    expect(r.value.cleanup).toContain("Closed pull request #1 of dropped t-b.")
    expect(gh.tip("backlog/drop-b")).toBeNull()
  })

  test("a run without a readable time is an unreadable forge, so a failure cannot hide behind an earlier success (1-2jte.5)", async () => {
    const f = new Fixture()
    fixtures.push(f)
    const head = f.git("rev-parse", "HEAD")
    const runs = (second: Record<string, unknown>) =>
      new GitHubForge(async () => ({ code: 0, stderr: "", stdout: JSON.stringify({ workflow_runs: [{ id: 2, head_sha: head, status: "completed", conclusion: "failure", ...second }, { id: 1, head_sha: head, status: "completed", conclusion: "success", created_at: "2026-01-01T00:00:00Z" }] }) })).branchRuns({ host: "github.com", slug: "t/t" }, "ci.yml", "t-a")
    for (const bad of [{}, { created_at: "" }, { created_at: "yesterday" }, { created_at: 5 }]) await expect(runs(bad)).rejects.toBeInstanceOf(ForgeError)
    // Times compare as times, not as text: 00:30+01:00 is 23:30Z the day before, so the success at 00:00Z is the later run.
    const earlier = await runs({ created_at: "2026-01-01T00:30:00+01:00" })
    expect((await Effect.runPromise(judgeCi(new Git(f.dir), earlier, head))).kind).toBe("passed")
    const tie = await runs({ created_at: "2026-01-01T01:00:00+01:00" })
    expect((await Effect.runPromise(judgeCi(new Git(f.dir), tie, head))).kind).toBe("failed")
    expect((await Effect.runPromise(judgeCi(new Git(f.dir), [{ id: 3, headSha: head, status: "completed", conclusion: "success", url: "", createdAt: "" }], head))).kind).toBe("unreadable")
  })
})

describe("round 2's findings", () => {
  /** Commits on `branch` whatever `change` does to a checkout of it, and returns the new head. */
  function change(f: Fixture, branch: string, what: (wt: string) => void): string {
    const wt = `${f.dir}-wt-${Math.random().toString(36).slice(2, 8)}`
    f.git("worktree", "add", "-q", wt, branch)
    what(wt)
    const g = (...a: string[]) => Bun.spawnSync(["git", "-c", "user.name=F", "-c", "user.email=f@atelier.invalid", ...a], { cwd: wt })
    g("add", "-A")
    g("commit", "-q", "-m", "Change")
    g("switch", "-q", "--detach")
    return f.git("rev-parse", branch)
  }
  const odd = (dir: string) => Buffer.concat([Buffer.from(join(dir, "private-")), Buffer.from([0xff]), Buffer.from(".txt")])
  function local() {
    const f = new Fixture(`schema_version = 3\nslug = "t"\nbase_branch = "master"\n${CHECK}`)
    fixtures.push(f)
    f.git("config", "atelier.base", "master")
    f.mission("t-m", { lead: LEAD }).commit("Agree t-m")
    return f
  }
  const localMerge = (f: Fixture) => Effect.runPromise(Effect.result(merge(f.dir, IMPL, { branch: "t-a" })))

  test("an ignored file whose name is not UTF-8 is never overwritten, through the forge or without one (2-ntcc.1)", async () => {
    const { f, gh } = forged()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    const head = change(f, "t-a", (wt) => writeFileSync(odd(wt), "new tracked content\n"))
    gh.run("t-a", head, "completed", "success")
    writeFile(f.dir, ".git/info/exclude", "private-*\n")
    writeFileSync(odd(f.dir), "existing local data\n")
    const local0 = f.git("rev-parse", "master")
    const m = await attempt(f, gh, IMPL, "t-a")
    if (!m.ok) throw new Error(m.message)
    expect(readFileSync(odd(f.dir), "utf8")).toBe("existing local data\n")
    expect(f.git("rev-parse", "master")).toBe(local0)
    expect(m.value.cleanup.join("\n")).toContain("its checkout holds private-\\xff.txt")

    const l = local()
    await approved(l, "t-a", { "ok.txt": "ok\n" })
    change(l, "t-a", (wt) => writeFileSync(odd(wt), "new tracked content\n"))
    writeFile(l.dir, ".git/info/exclude", "private-*\n")
    writeFileSync(odd(l.dir), "existing local data\n")
    const before = l.git("rev-parse", "master")
    const no = await localMerge(l)
    expect(no._tag === "Failure" && (no.failure as Error).message).toContain("holds private-\\xff.txt, untracked or ignored")
    expect([l.git("rev-parse", "master"), readFileSync(odd(l.dir), "utf8")]).toEqual([before, "existing local data\n"])
    rmSync(odd(l.dir))
    expect((await localMerge(l))._tag).toBe("Success")
  })

  test("a clean tracked file replaced by a directory, and a directory by a file, land through both paths (2-ntcc.6)", async () => {
    for (const forge of [true, false]) {
      const { f, gh } = forge ? forged() : { f: local(), gh: null }
      f.write("cache", "tracked file\n").write("dir/a.txt", "tracked a\n").commit("Track cache and dir")
      if (gh) f.git("push", "-q", "origin", "master")
      await approved(f, "t-a", { "ok.txt": "ok\n" })
      const head = change(f, "t-a", (wt) => {
        rmSync(join(wt, "cache"))
        mkdirSync(join(wt, "cache"))
        writeFileSync(join(wt, "cache/part.txt"), "part\n")
        rmSync(join(wt, "dir"), { recursive: true })
        writeFileSync(join(wt, "dir"), "now a file\n")
      })
      if (gh) {
        gh.run("t-a", head, "completed", "success")
        await landed(f, gh, IMPL, "t-a")
      } else expect((await localMerge(f))._tag).toBe("Success")
      expect([readFileSync(join(f.dir, "cache/part.txt"), "utf8"), readFileSync(join(f.dir, "dir"), "utf8"), f.git("status", "--porcelain")]).toEqual(["part\n", "now a file\n", ""])
    }
  })

  test("an untracked file inside a directory the merge turns into a file is kept, and the move held (2-ntcc.6)", async () => {
    const f = local()
    f.write("dir/a.txt", "tracked a\n").commit("Track dir")
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    change(f, "t-a", (wt) => {
      rmSync(join(wt, "dir"), { recursive: true })
      writeFileSync(join(wt, "dir"), "now a file\n")
    })
    writeFile(f.dir, "dir/notes.txt", "mine\n")
    const no = await localMerge(f)
    expect(no._tag === "Failure" && (no.failure as Error).message).toContain("holds dir/notes.txt")
    expect(readFileSync(join(f.dir, "dir/notes.txt"), "utf8")).toBe("mine\n")
  })
})

describe("round 3's findings", () => {
  /** An ignored nested repository at `cache` in `dir`'s checkout, holding `a.txt`; Git lists it as `cache/`. */
  function nested(dir: string) {
    mkdirSync(join(dir, "cache"))
    Bun.spawnSync(["git", "init", "-q"], { cwd: join(dir, "cache") })
    writeFileSync(join(dir, "cache/a.txt"), "existing local data\n")
    writeFile(dir, ".git/info/exclude", "cache/\n")
  }

  test("an ignored nested repository where the merge brings files is never overwritten, through the forge or without one (3-xldu.3)", async () => {
    const { f, gh } = forged()
    await approved(f, "t-a", { "ok.txt": "ok\n", "cache/a.txt": "new tracked content\n" })
    gh.run("t-a", f.git("rev-parse", "t-a"), "completed", "success")
    nested(f.dir)
    expect(f.git("status", "--porcelain=v1", "--ignored=traditional", "--untracked-files=all")).toContain("!! cache/")
    const local0 = f.git("rev-parse", "master")
    const m = await attempt(f, gh, IMPL, "t-a")
    if (!m.ok) throw new Error(m.message)
    expect([readFileSync(join(f.dir, "cache/a.txt"), "utf8"), f.git("rev-parse", "master")]).toEqual(["existing local data\n", local0])
    expect(m.value.cleanup.join("\n")).toContain("its checkout holds cache")
    rmSync(join(f.dir, "cache"), { recursive: true })
    await Effect.runPromise(catchUp(new Git(f.dir), "origin", "master"))
    expect([f.git("rev-parse", "master"), readFileSync(join(f.dir, "cache/a.txt"), "utf8")]).toEqual([gh.tip("master")!, "new tracked content\n"])

    const l = new Fixture(`schema_version = 3\nslug = "t"\nbase_branch = "master"\n${CHECK}`)
    fixtures.push(l)
    l.git("config", "atelier.base", "master")
    l.mission("t-m", { lead: LEAD }).commit("Agree t-m")
    await approved(l, "t-a", { "ok.txt": "ok\n", "cache/a.txt": "new tracked content\n" })
    nested(l.dir)
    const before = l.git("rev-parse", "master")
    const no = await Effect.runPromise(Effect.result(merge(l.dir, IMPL, { branch: "t-a" })))
    expect(no._tag === "Failure" && (no.failure as Error).message).toContain("holds cache, untracked or ignored")
    expect([l.git("rev-parse", "master"), readFileSync(join(l.dir, "cache/a.txt"), "utf8")]).toEqual([before, "existing local data\n"])
    rmSync(join(l.dir, "cache"), { recursive: true })
    expect((await Effect.runPromise(Effect.result(merge(l.dir, IMPL, { branch: "t-a" }))))._tag).toBe("Success")
    expect(readFileSync(join(l.dir, "cache/a.txt"), "utf8")).toBe("new tracked content\n")
  })
})

// atelier-kv6l: two clones of one forge. The second clone is a plain `git
// clone` of the forge's bare repository, reached through the same URL.
describe("two clones of one forge", () => {
  /** A second clone of the forge `gh` stands for, configured as `f` is. */
  function secondClone(f: Fixture, gh: FakeGitHub) {
    const dir = `${f.dir}-wt-second`
    const run = (cwd: string, ...args: string[]) => {
      const p = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" })
      if (!p.success) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`)
      return p.stdout.toString().trim()
    }
    run(f.dir, "clone", "-q", "--config", `url.${gh.bare}.insteadOf=${gh.url}`, gh.url, dir)
    for (const [k, v] of [["user.name", "Second"], ["user.email", "second@atelier.invalid"], ["commit.gpgsign", "false"], ["atelier.base", "master"]]) run(dir, "config", k!, v!)
    return { dir, git: (...args: string[]) => run(dir, ...args) }
  }

  test("a close of an item another clone has started is refused, since merge reads the item's branch from the forge by name", async () => {
    const { f, gh } = forged()
    f.item("t-b", { mission: "t-m" }).commit("File t-b")
    f.git("push", "-q", "origin", "master")
    const second = secondClone(f, gh)
    await ok(second.dir, IMPL, (s) => claim(s, "t-b"))
    second.git("push", "-q", "origin", "t-b")
    // This clone has not fetched t-b, so close itself cannot see the claim.
    await ok(f.dir, LEAD, (s) => close(s, "t-b", "Not needed", "backlog/close-b"))
    const r = await held(f, gh, LEAD, "backlog/close-b", "Refused")
    expect(r.reasons).toEqual(["refused:started elsewhere"])
    expect(r.message).toContain(`held by ${IMPL}`)
    expect(gh.tip("backlog/close-b")).toBeNull()
  })

  test("a branch deleted on the forge no longer holds the close, and a branch the forge cannot serve holds it", async () => {
    const { f, gh } = forged()
    f.item("t-b", { mission: "t-m" }).commit("File t-b")
    f.git("push", "-q", "origin", "master")
    const second = secondClone(f, gh)
    await ok(second.dir, IMPL, (s) => claim(s, "t-b"))
    second.git("push", "-q", "origin", "t-b")
    await ok(f.dir, LEAD, (s) => close(s, "t-b", "Not needed", "backlog/close-b"))
    // This clone then saw t-b started, and the other clone gave it up and deleted its branch unmerged.
    f.git("fetch", "-q", "origin", "+refs/heads/t-b:refs/remotes/origin/t-b")
    second.git("push", "-q", "origin", "--delete", "t-b")
    // A forge branch whose commit the forge cannot serve is unreadable: the merge holds rather than judging the close without it.
    second.git("commit", "-q", "--allow-empty", "-m", "Lost")
    second.git("push", "-q", "origin", "HEAD:refs/heads/t-b")
    const lost = second.git("rev-parse", "HEAD")
    rmSync(join(gh.bare, "objects", lost.slice(0, 2), lost.slice(2)))
    const r = await held(f, gh, LEAD, "backlog/close-b", "Refused")
    expect(r.reasons).toEqual(["refused:forge"])
    expect(r.message).toContain("t-b")
    gh.git("update-ref", "-d", "refs/heads/t-b")
    await landed(f, gh, LEAD, "backlog/close-b")
    expect(f.git("for-each-ref", "refs/remotes/origin/t-b")).toBe("")
  })

  test("two clones that settle one deferred finding cannot both land it: the second conflicts, and keeping both settlements is unreadable", async () => {
    const { f, gh } = forged()
    const rv = ".atelier/items/t-d/reviews/1-rv.md"
    f.item("t-d", { status: "done", implementers: [IMPL] })
    f.review("t-d", "1-rv", { round: 1, reviewer: REVIEWER, verdict: "approve", body: "## Summary\n\nLooked.\n\n## Finding 1: Cache the index\nRecommendation: defer\n\nIt is slow.\n" })
    f.commit("Done t-d")
    f.git("push", "-q", "origin", "master")
    const second = secondClone(f, gh)
    // Each clone settles the finding before either lands, so neither sees the other's claim ref.
    const taken = await ok(f.dir, LEAD, (s) => takeFinding(s, "t-d/1-rv.1", { title: "Cache the index", branch: "backlog/take-cache" }))
    await ok(second.dir, LEAD, (s) => drop(s, "t-d/1-rv.1", "Fast enough", "backlog/drop-cache"))
    await landed(f, gh, LEAD, "backlog/take-cache")
    // The second clone's merge reads the forge's base, where the finding is settled, and its settlement line conflicts there.
    const tip = gh.tip("master")
    const r = await attempt(second, gh, LEAD, "backlog/drop-cache")
    expect(r.ok ? [] : r.reasons).toEqual(["refused:conflict"])
    expect(r.ok ? "" : r.message).toContain(rv)
    // Brought up to date by keeping both settlements, the review no longer reads, and the merge refuses it.
    second.git("checkout", "-q", "backlog/drop-cache")
    expect(Bun.spawnSync(["git", "merge", "-q", "origin/master"], { cwd: second.dir }).success).toBe(false)
    const both = second.git("show", `origin/master:${rv}`).replace(`Taken: ${taken.id} by ${LEAD}\n`, `Taken: ${taken.id} by ${LEAD}\nDropped by ${LEAD}: Fast enough\n`)
    writeFileSync(join(second.dir, rv), both + "\n")
    second.git("add", rv)
    second.git("commit", "-q", "--no-edit")
    const again = await attempt(second, gh, LEAD, "backlog/drop-cache")
    expect(again.ok ? [] : again.reasons).toEqual(["refused:invalid records"])
    // Keeping only its own settlement replaces the landed one, which refuses too.
    writeFileSync(join(second.dir, rv), both.replace(`Taken: ${taken.id} by ${LEAD}\n`, "") + "\n")
    second.git("commit", "-q", "-am", "Keep the drop")
    const replaced = await attempt(second, gh, LEAD, "backlog/drop-cache")
    expect(replaced.ok ? [] : replaced.reasons).toEqual(["refused:settled"])
    // So does removing the review that holds it.
    second.git("rm", "-q", rv)
    second.git("commit", "-q", "-m", "Remove the review")
    const removed = await attempt(second, gh, LEAD, "backlog/drop-cache")
    expect(removed.ok ? [] : removed.reasons).toEqual(["refused:settled"])
    expect(gh.tip("master")).toBe(tip)
  })

  test("an item another clone starts while the merge runs is read again under the lock, and the close refuses", async () => {
    const { f, gh } = forged()
    f.item("t-b", { mission: "t-m" }).commit("File t-b")
    f.git("push", "-q", "origin", "master")
    const second = secondClone(f, gh)
    await ok(f.dir, LEAD, (s) => close(s, "t-b", "Not needed", "backlog/close-b"))
    // A branch the forge cannot serve, pushed while the checks ran, holds the merge.
    const unread = await held(f, gh, LEAD, "backlog/close-b", "Refused", {
      afterChecks: () => {
        second.git("commit", "-q", "--allow-empty", "-m", "Lost")
        second.git("push", "-q", "origin", "HEAD:refs/heads/t-b")
        const lost = second.git("rev-parse", "HEAD")
        rmSync(join(gh.bare, "objects", lost.slice(0, 2), lost.slice(2)))
      },
    })
    expect(unread.reasons).toEqual(["refused:forge"])
    gh.git("update-ref", "-d", "refs/heads/t-b")
    second.git("update-ref", "-d", "refs/remotes/origin/t-b")
    second.git("reset", "-q", "--hard", "origin/master")
    const r = await held(f, gh, LEAD, "backlog/close-b", "Refused", {
      afterChecks: async () => {
        await ok(second.dir, IMPL, (s) => claim(s, "t-b"))
        second.git("push", "-q", "origin", "t-b")
      },
    })
    expect(r.reasons).toEqual(["refused:started elsewhere"])
  })

  test("fetchBranches fetches and removes only the named branches, and says when the remote cannot be read", async () => {
    const { f, gh } = forged()
    const second = secondClone(f, gh)
    second.git("push", "-q", "origin", "master:refs/heads/t-x", "master:refs/heads/t-y")
    f.git("update-ref", "refs/remotes/origin/t-gone", "master")
    f.git("update-ref", "refs/remotes/origin/t-kept", "master")
    const g = new Git(f.dir)
    expect(await Effect.runPromise(fetchBranches(g, "origin", ["t-x", "t-gone"]))).toBeNull()
    expect(f.git("for-each-ref", "--format=%(refname)", "refs/remotes/origin/t-*").split("\n")).toEqual(["refs/remotes/origin/t-kept", "refs/remotes/origin/t-x"])
    expect(await Effect.runPromise(fetchBranches(g, "nowhere", ["t-x"]))).toEqual(expect.stringContaining("nowhere"))
  })

  test("a diverged local copy of the owner branch that leaves the item open does not hide the other clone's claim (1-gexo.1)", async () => {
    const { f, gh } = forged()
    f.item("t-b", { mission: "t-m" }).commit("File t-b")
    f.git("push", "-q", "origin", "master")
    const second = secondClone(f, gh)
    await ok(f.dir, LEAD, (s) => close(s, "t-b", "Not needed", "backlog/close-b"))
    f.git("branch", "t-b", "master")
    commitOn(f, "t-b", { ".atelier/items/t-b/notes.md": "Local notes\n" }, "Notes on t-b")
    await ok(second.dir, IMPL, (s) => claim(s, "t-b"))
    second.git("push", "-q", "origin", "t-b")
    const r = await held(f, gh, LEAD, "backlog/close-b", "Refused")
    expect(r.reasons).toEqual(["refused:started elsewhere"])
    expect(r.message).toContain(`held by ${IMPL}`)
    expect(gh.tip("backlog/close-b")).toBeNull()
  })

  test("an owner branch whose record does not read holds the close, on the forge already or pushed while the checks run (1-gexo.2)", async () => {
    const { f, gh } = forged()
    f.item("t-b", { mission: "t-m" }).commit("File t-b")
    f.git("push", "-q", "origin", "master")
    const second = secondClone(f, gh)
    await ok(f.dir, LEAD, (s) => close(s, "t-b", "Not needed", "backlog/close-b"))
    await ok(second.dir, IMPL, (s) => claim(s, "t-b"))
    const breakOwner = () => {
      second.git("checkout", "-q", "t-b")
      writeFileSync(join(second.dir, itemPath("t-b")), second.git("show", `HEAD:${itemPath("t-b")}`).replace("status: building", "status: broken") + "\n")
      second.git("commit", "-q", "-am", "Unreadable")
      second.git("push", "-q", "origin", "t-b")
    }
    // Pushed while the checks run, before which the forge had no t-b.
    const during = await held(f, gh, LEAD, "backlog/close-b", "Refused", { afterChecks: breakOwner })
    expect(during.reasons).toEqual(["refused:invalid records"])
    // Already on the forge: refused before the close's branch moves again.
    const before = await held(f, gh, LEAD, "backlog/close-b", "Refused")
    expect(before.reasons).toEqual(["refused:invalid records"])
    expect(before.message).toContain("does not read")
  })

  test("a take that lost the conflict cannot land its item by keeping the winning line (1-gexo.3)", async () => {
    const { f, gh } = forged()
    const rv = ".atelier/items/t-d/reviews/1-rv.md"
    f.item("t-d", { status: "done", implementers: [IMPL] })
    f.review("t-d", "1-rv", { round: 1, reviewer: REVIEWER, verdict: "approve", body: "## Summary\n\nLooked.\n\n## Finding 1: Cache the index\nRecommendation: defer\n\nIt is slow.\n" })
    f.commit("Done t-d")
    f.git("push", "-q", "origin", "master")
    const second = secondClone(f, gh)
    await ok(f.dir, LEAD, (s) => takeFinding(s, "t-d/1-rv.1", { title: "Cache once", branch: "backlog/take-one" }))
    const two = await ok(second.dir, LEAD, (s) => takeFinding(s, "t-d/1-rv.1", { title: "Cache twice", branch: "backlog/take-two" }))
    await landed(f, gh, LEAD, "backlog/take-one")
    const tip = gh.tip("master")
    second.git("fetch", "-q", "origin")
    second.git("checkout", "-q", "backlog/take-two")
    expect(Bun.spawnSync(["git", "merge", "-q", "origin/master"], { cwd: second.dir }).success).toBe(false)
    writeFileSync(join(second.dir, rv), second.git("show", `origin/master:${rv}`) + "\n")
    second.git("add", rv)
    second.git("commit", "-q", "--no-edit")
    const r = await attempt(second, gh, LEAD, "backlog/take-two")
    expect(r.ok ? [] : r.reasons).toEqual(["refused:settled"])
    expect(r.ok ? "" : r.message).toContain(`remove ${two.id}`)
    expect(gh.tip("master")).toBe(tip)
    // With its item removed, the branch has nothing left to bring, and lands.
    second.git("rm", "-q", "-r", `.atelier/items/${two.id}`)
    second.git("commit", "-q", "-m", `Remove ${two.id}`)
    const after = await attempt(second, gh, LEAD, "backlog/take-two")
    expect(after.ok).toBe(true)
    expect(gh.git("ls-tree", "--name-only", "master", `.atelier/items/${two.id}`)).toBe("")
  })

  test("a merged local copy of the owner branch hides no unmerged claim on the forge, before the gate or pushed while the checks run (2-ezac.1)", async () => {
    for (const during of [false, true]) {
      const { f, gh } = forged()
      f.item("t-b", { mission: "t-m" }).commit("File t-b")
      f.git("push", "-q", "origin", "master")
      const second = secondClone(f, gh)
      await ok(second.dir, IMPL, (s) => claim(s, "t-b"))
      if (!during) second.git("push", "-q", "origin", "t-b")
      // This clone's own t-b is the base itself, so merged; the forge's copy diverges from it.
      f.write(".atelier/items/t-b/notes.md", "Base notes\n").commit("Notes on the base")
      f.git("push", "-q", "origin", "master")
      f.git("branch", "t-b", "master")
      await ok(f.dir, LEAD, (s) => close(s, "t-b", "Not needed", "backlog/close-b"))
      const r = await held(f, gh, LEAD, "backlog/close-b", "Refused", during ? { afterChecks: () => void second.git("push", "-q", "origin", "t-b") } : {})
      expect(r.reasons).toEqual(["refused:started elsewhere"])
      expect(r.message).toContain(`held by ${IMPL}`)
      if (!during) expect(gh.tip("backlog/close-b")).toBeNull()
    }
  })

  test("an ordinary item that quotes the taken-from line in a code example or another section is not a take (2-ezac.4)", async () => {
    const { f, gh } = forged()
    const line = "Taken from deferred finding t-d/1-rv.1, in .atelier/items/t-d/reviews/1-rv.md:"
    f.git("branch", "backlog/document-parser")
    await ok(f.dir, LEAD, (s) => file(s, { title: "Document the syntax", mission: "t-m", branch: "backlog/document-parser" }))
    const fenced = await ok(f.dir, LEAD, (s) => file(s, { title: "Document the parser", mission: "t-m", branch: "backlog/document-parser" }))
    const elsewhere = await ok(f.dir, LEAD, (s) => file(s, { title: "Note the source", mission: "t-m", branch: "backlog/document-parser" }))
    const goal = (id: string, text: string) => {
      const p = itemPath(id)
      return { [p]: f.git("show", `backlog/document-parser:${p}`).replace("## Goal\n", `## Goal\n\n${text}\n`) + "\n" }
    }
    commitOn(f, "backlog/document-parser", { ...goal(fenced.id, `\`\`\`md\n${line}\n\`\`\``), ...goal(elsewhere.id, `Read the source.\n\n${line}`) }, "Examples")
    await landed(f, gh, LEAD, "backlog/document-parser")
  })
})
