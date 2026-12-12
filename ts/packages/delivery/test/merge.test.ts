// Delivery without a forge, in disposable repositories: the merge gate over
// what a branch changes, the base's checks on the merged tree, and the merge
// and its cleanup. Every refusal leaves the base where it was, and a later
// attempt, once the cause is fixed, lands.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { closeSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Git, branchChanges, claim, close, drop, file, itemPath, openReview, openSession, recordGoAhead, plan, submit, verdict } from "@atelier/core"
import { JOURNAL_FILE, LOCK_FILE, type Merged, merge, pushBranch, tryLock, withLock } from "../src/index.ts"
import { Fixture } from "../../core/test/fixture.ts"
import { commitOn, detached, ok, writeFile, withBody, work } from "../../core/test/harness.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

const CHECKS = `
[[merge_check]]
name = "has-ok"
run = "test -f ok.txt"

[[merge_check]]
name = "docs"
run = "false"
paths = ["docs/**"]
`

/** A repository whose base is named outside the branches, with one agreed mission led by LEAD. */
function fixture(checks = CHECKS) {
  const f = new Fixture(`schema_version = 3\nslug = "t"\nbase_branch = "master"\n${checks}`)
  fixtures.push(f)
  f.git("config", "atelier.base", "master")
  f.mission("t-m", { lead: LEAD })
  f.commit("Agree t-m")
  return f
}

const IMPL = "impl-thread"
const REVIEWER = "reviewer-thread"
const LEAD = "lead-thread"
const OTHER = "other-thread"
const summary = "## Summary\n\nI read the change and ran its tests.\n"
const body = (goal = "Do it.") => `## Goal\n\n${goal}\n\n## Ready for review\n\n- [x] It works.\n\n## Scope\n\nThis.\n\n## Report\n\nIt works.\n`

function reviewPath(f: Fixture, id: string, round: number) {
  return f
    .git("log", "-1", "--format=", "--name-only", "--diff-filter=A", id, "--", `.atelier/items/${id}/reviews/`)
    .split("\n")
    .find((p) => p.includes(`/reviews/${round}-`))!
}

/** Files, claims, builds, submits and approves item `id`, with `files` committed on its branch. */
async function approved(f: Fixture, id: string, files: Record<string, string>, opts: { mission?: string | null; finding?: boolean } = {}) {
  f.item(id, { mission: opts.mission === undefined ? "t-m" : opts.mission })
  f.commit(`File ${id}`)
  await ok(f.dir, IMPL, (s) => claim(s, id))
  const p = itemPath(id)
  commitOn(f, id, { ...files, [p]: withBody(f, id, p, body()) }, `Build ${id}`)
  await ok(f.dir, IMPL, (s) => submit(s, id))
  const wt = detached(f, id)
  await ok(wt, REVIEWER, (s) => openReview(s, id))
  const r = reviewPath(f, id, 1)
  writeFile(wt, r, withBody(f, id, r, summary + (opts.finding ? "\n## Finding 1: Name the constant\nRecommendation: fix now\n\nCall it Y.\n" : "")))
  await ok(wt, REVIEWER, (s) => verdict(s, id, opts.finding ? "conditional" : "approve"))
  return r
}

type Result = { ok: true; value: Merged } | { ok: false; reasons: string[]; message: string; tag: string }

async function attempt(f: Fixture, caller: string, branch: string, options: Parameters<typeof merge>[2] = {}, dir = f.dir): Promise<Result> {
  const r = await Effect.runPromise(Effect.result(merge(dir, caller, { branch, ...options })))
  if (r._tag === "Success") return { ok: true, value: r.success }
  const e = r.failure as { _tag?: string; conditions?: readonly { kind: string; reason?: string }[]; message: string }
  return { ok: false, tag: e._tag ?? "", reasons: (e.conditions ?? []).map((c) => (c.kind === "refused" ? `refused:${c.reason}` : c.kind)), message: e.message }
}

/** Asserts a refusal, with the base left as it was, and returns its reasons. */
async function refusedLeaving(f: Fixture, caller: string, branch: string, options: Parameters<typeof merge>[2] = {}, dir = f.dir) {
  const before = f.git("rev-parse", "master")
  const r = await attempt(f, caller, branch, options, dir)
  if (r.ok) throw new Error(`expected a refusal, but ${branch} merged`)
  expect(f.git("rev-parse", "master")).toBe(before)
  return r
}

async function landed(f: Fixture, caller: string, branch: string, options: Parameters<typeof merge>[2] = {}, dir = f.dir) {
  const r = await attempt(f, caller, branch, options, dir)
  if (!r.ok) throw new Error(`expected ${branch} to merge: ${r.message}`)
  expect(f.git("rev-parse", "master")).toBe(r.value.commit!)
  return r.value
}

describe("merging an item", () => {
  test("its checks run on the merged tree from the base's policy, the base moves, and its branch goes", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n", "a.txt": "A\n" })
    const base = f.git("rev-parse", "master")
    const head = f.git("rev-parse", "t-a")
    const m = await landed(f, IMPL, "t-a")
    expect(m.kind).toBe("item")
    expect(m.checks.map((c) => [c.id, c.passed])).toEqual([["has-ok", true]])
    expect(m.skipped).toEqual(["docs"])
    expect(f.git("log", "-1", "--format=%P", "master")).toBe(`${base} ${head}`)
    const msg = f.git("log", "-1", "--format=%B", "master")
    expect(msg).toStartWith("Merge t-a: Item t-a")
    expect(msg).toContain("- has-ok")
    expect(msg.trim().split("\n").at(-1)).toBe("Atelier-Merge: t-a")
    // The base's checkout was fast-forwarded, and the branch is gone.
    expect(existsSync(join(f.dir, "a.txt"))).toBe(true)
    expect(f.git("branch", "--list", "t-a")).toBe("")
    expect(m.cleanup).toContain("Deleted t-a.")
    expect((await work(f.dir)).item("t-a")!.dir.item.status).toBe("done")
    expect(f.git("worktree", "list").split("\n").filter((l) => l.includes("atelier-next-merge"))).toEqual([])
  })

  test("a failed check refuses, only the lead's reason that names it passes it, and the fixed branch lands", async () => {
    const f = fixture()
    await approved(f, "t-a", { "a.txt": "A\n" })
    const plain = await refusedLeaving(f, IMPL, "t-a")
    expect(plain.reasons).toContain("refused:check failed")
    expect(plain.message).toContain("test -f ok.txt")
    // The implementer cannot pass it, and the lead's reason must name the check.
    expect((await refusedLeaving(f, IMPL, "t-a", { skip: "has-ok: flaky" })).reasons).toContain("refused:not lead")
    expect((await refusedLeaving(f, LEAD, "t-a", { skip: "the checks are flaky" })).reasons).toContain("refused:not a rule")
    const past = await landed(f, LEAD, "t-a", { skip: "has-ok: the file lands in t-b" })
    expect(past.overridden?.rules).toEqual(["merge check `has-ok` failed"])
    const msg = f.git("log", "-1", "--format=%B", "master").trim().split("\n")
    expect(msg.slice(-3)).toEqual(["Atelier-Merge: t-a", "Atelier-Skip: merge check `has-ok` failed: has-ok: the file lands in t-b", `Atelier-Skip-By: ${LEAD}`])

    await approved(f, "t-b", { "b.txt": "B\n" })
    await refusedLeaving(f, IMPL, "t-b")
    commitOn(f, "t-b", { "ok.txt": "ok\n" }, "Add ok.txt")
    await landed(f, IMPL, "t-b")
  })

  test("a branch that rewrites the checks or names another base is judged by the base's own", async () => {
    const f = fixture()
    await approved(f, "t-a", { "a.txt": "A\n" })
    const cfg = f.git("show", "master:.atelier/config.toml") + "\n"
    commitOn(f, "t-a", { ".atelier/config.toml": cfg.replace('run = "test -f ok.txt"', 'run = "true"').replace('base_branch = "master"', 'base_branch = "t-a"') }, "Relax the checks")
    const r = await refusedLeaving(f, IMPL, "t-a")
    expect(r.reasons).toContain("refused:check failed")
    // Every check runs when the configuration changes, the docs check included.
    expect(r.message).toContain("`docs`")
    // An unreadable base policy refuses rather than running nothing.
    f.write(".atelier/config.toml", cfg + '\n[[merge_check]]\nrun = "true"\nretries = 3\n').commit("Break the checks")
    expect((await refusedLeaving(f, IMPL, "t-a")).message).toContain("retries")
  })

  test("the base's validators judge the approval: a branch that deletes the policy does not escape them, an untrusted one refuses", async () => {
    const f = fixture()
    f.write(".atelier/workflow.toml", 'extension = ".atelier/extension.ts"\n')
    f.write(".atelier/extension.ts", 'export default { validate: (t) => (t.review.includes("Transcript:") ? {} : { problems: ["an approval needs a transcript"] }) }\n')
    f.commit("Add a validator")
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    commitOn(f, "t-a", { ".atelier/workflow.toml": "" }, "Drop the validator")
    const trusted = { ATELIER_TRUST_EXTENSIONS: "1" }
    const r = await refusedLeaving(f, LEAD, "t-a", { env: trusted, skip: "has-ok: fine" })
    expect(r.reasons).toEqual(["refused:validator"])
    expect(r.message).toContain("an approval needs a transcript")
    // A clone that has not trusted the extension cannot run it, so nothing merges.
    expect((await refusedLeaving(f, IMPL, "t-a", { env: {} })).message).toContain("not trusted")
    // Fixed where the validator looks, it lands.
    f.write(".atelier/extension.ts", "export default { validate: () => ({}) }\n").commit("Relax the validator on the base")
    await landed(f, IMPL, "t-a", { env: trusted })
  })

  test("changed requirements and an unfixed condition hold it until they are dealt with", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    const p = itemPath("t-a")
    const now = f.git("show", `t-a:${p}`) + "\n"
    commitOn(f, "t-a", { [p]: now.replace("Do it.", "Do more.") }, "Widen the goal")
    expect((await refusedLeaving(f, IMPL, "t-a")).reasons).toContain("requirements changed")
    commitOn(f, "t-a", { [p]: now }, "Restore the goal")
    await landed(f, IMPL, "t-a")

    await approved(f, "t-c", { "c.txt": "C\n" }, { finding: true })
    expect((await refusedLeaving(f, IMPL, "t-c")).reasons).toContain("unfixed")
  })

  test("a conflict with the base refuses, and lands once the branch catches up", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n", "a.txt": "A\n" })
    f.write("a.txt", "base\n").commit("The base writes a.txt")
    const r = await refusedLeaving(f, IMPL, "t-a")
    expect(r.reasons).toEqual(["refused:conflict"])
    expect(r.message).toContain("a.txt")
    const wt = `${f.dir}-wt-fix`
    f.git("worktree", "add", "-q", wt, "t-a")
    const g = (...a: string[]) => Bun.spawnSync(["git", ...a], { cwd: wt })
    g("merge", "-q", "master")
    writeFileSync(join(wt, "a.txt"), "both\n")
    g("add", "a.txt")
    g("commit", "-q", "--no-edit")
    await landed(f, IMPL, "t-a")
    // Its checkout was clean at the merged head, so it was left detached and the branch deleted.
    expect(f.git("branch", "--list", "t-a")).toBe("")
  })

  test("a head or base that moves while the checks run refuses, and the next attempt lands", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    const moved = await refusedLeaving(f, IMPL, "t-a", { afterChecks: () => void commitOn(f, "t-a", { "late.txt": "late\n" }, "A late commit") })
    expect(moved.reasons).toEqual(["refused:moved"])
    const landedA = await landed(f, IMPL, "t-a")
    expect(f.git("show", `${landedA.commit}:late.txt`)).toBe("late")

    await approved(f, "t-b", { "ok.txt": "ok\n", "b.txt": "B\n" })
    const r = await attempt(f, IMPL, "t-b", {
      afterChecks: () => {
        f.write("other.txt", "x\n").commit("Someone moves the base")
      },
    })
    expect(new Set(r.ok ? [] : r.reasons)).toEqual(new Set(["refused:moved"]))
    // The reread names it, before any merge commit is made.
    expect(r.ok ? "" : r.message).toContain("after the merge was built on")
    await landed(f, IMPL, "t-b")

    // With no checkout of the base, its ref alone moves.
    await approved(f, "t-c", { "ok.txt": "ok\n", "c.txt": "C\n" })
    f.git("switch", "-q", "--detach")
    const before = f.git("rev-parse", "master")
    const elsewhere = f.git("commit-tree", `${before}^{tree}`, "-p", before, "-m", "Elsewhere")
    const c = await attempt(f, IMPL, "t-c", { afterChecks: () => void f.git("update-ref", "refs/heads/master", elsewhere, before) })
    expect(c.ok ? [] : c.reasons).toEqual(["refused:moved"])
    expect(f.git("rev-parse", "master")).toBe(elsewhere)
    await landed(f, IMPL, "t-c")
  })

  test("uncommitted work in the branch's checkout holds it", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    const wt = `${f.dir}-wt-impl`
    f.git("worktree", "add", "-q", wt, "t-a")
    writeFileSync(join(wt, "ok.txt"), "changed\n")
    let checked = false
    expect((await refusedLeaving(f, IMPL, "t-a", { afterChecks: () => void (checked = true) })).reasons).toEqual(["refused:dirty"])
    // Refused before any check ran.
    expect(checked).toBe(false)
    Bun.spawnSync(["git", "checkout", "--", "ok.txt"], { cwd: wt })
    await landed(f, IMPL, "t-a", {}, wt)
    // Merged from its own checkout, which is left detached at the merged head.
    expect(Bun.spawnSync(["git", "symbolic-ref", "-q", "HEAD"], { cwd: wt }).exitCode).toBe(1)
  })

  test("an item's branch changes no plan, and only its holder or lead merges it", async () => {
    const f = fixture()
    const mp = ".atelier/missions/t-m/mission.md"
    await approved(f, "t-a", { "ok.txt": "ok\n", [mp]: (f.git("show", `master:${mp}`) + "\n").replace("Because.", "Because, and more.") })
    const amends = await refusedLeaving(f, IMPL, "t-a")
    expect(amends.reasons).toEqual(["refused:branch"])
    expect(amends.message).toContain("an amendment goes on a backlog branch")
    expect((await refusedLeaving(f, REVIEWER, "t-a")).reasons).toContain("refused:not holder")
    // Nor does it propose a plan.
    await approved(f, "t-b", { "ok.txt": "ok\n", ".atelier/missions/t-n/mission.md": f.git("show", `master:${mp}`).replace("id: t-m", "id: t-n").replace("status: open", "status: draft") + "\n" })
    const proposes = await refusedLeaving(f, IMPL, "t-b")
    expect(proposes.reasons).toEqual(["refused:plan change"])
    expect(proposes.message).toContain("an item's branch changes no plan")
  })

  test("a file name that is not UTF-8 merges with an item, and is named when it refuses (atelier-cpfn)", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    const wt = `${f.dir}-wt-bytes`
    f.git("worktree", "add", "-q", wt, "t-a")
    mkdirSync(join(wt, "api"))
    writeFileSync(Buffer.concat([Buffer.from(join(wt, "api/bad-")), Buffer.from([0xff]), Buffer.from("-name")]), "x\n")
    Bun.spawnSync(["git", "add", "-A"], { cwd: wt })
    Bun.spawnSync(["git", "commit", "-q", "-m", "An odd name"], { cwd: wt })
    Bun.spawnSync(["git", "switch", "-q", "--detach"], { cwd: wt })
    const changes = await Effect.runPromise(Effect.flatMap(openSession(f.dir, IMPL), (s) => branchChanges(s.git, s.view, "t-a", f.git("rev-parse", "t-a"))))
    expect(changes.code).toContainEqual({ path: "api/bad-\\xff-name", utf8: false })
    await landed(f, IMPL, "t-a")

    f.git("switch", "-q", "-c", "backlog/odd")
    writeFileSync(Buffer.concat([Buffer.from(join(f.dir, "odd-")), Buffer.from([0xfe])]), "x\n")
    f.commit("An odd name on a backlog branch")
    f.git("switch", "-q", "master")
    const r = await refusedLeaving(f, IMPL, "backlog/odd")
    expect(r.reasons).toEqual(["refused:code"])
    expect(r.message).toContain("odd-\\xfe")
  })
})

describe("the final move", () => {
  test("a base that moves after the final reread refuses, and its commit stays on the base", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    f.git("switch", "-q", "--detach")
    const before = f.git("rev-parse", "master")
    f.write("concurrent.txt", "N\n")
    f.git("add", "concurrent.txt")
    const tree = f.git("write-tree")
    f.git("reset", "-q", "--hard")
    const concurrent = f.git("commit-tree", tree, "-p", before, "-m", "Concurrent")
    const r = await attempt(f, IMPL, "t-a", { beforeMove: () => void f.git("update-ref", "refs/heads/master", concurrent, before) })
    expect(r.ok ? [] : r.reasons).toEqual(["refused:moved"])
    expect(f.git("rev-parse", "master")).toBe(concurrent)
    const a = await landed(f, IMPL, "t-a")
    expect(f.git("merge-base", "--is-ancestor", concurrent, a.commit!)).toBe("")
    expect(f.git("show", `${a.commit}:concurrent.txt`)).toBe("N")
  })

  test("a checkout that switches away from the base just before it moves keeps its branch; only the base moves", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    const before = f.git("rev-parse", "master")
    f.git("branch", "notes", before)
    const a = await landed(f, IMPL, "t-a", { beforeMove: () => void f.git("switch", "-q", "notes") })
    expect(f.git("rev-parse", "notes")).toBe(before)
    expect(f.git("symbolic-ref", "HEAD")).toBe("refs/heads/notes")
    expect(f.git("status", "--porcelain")).toBe("")
    expect(existsSync(join(f.dir, "ok.txt"))).toBe(false)
    expect(a.cleanup.join("\n")).toContain("no longer has master out")

    // A checkout that keeps the base out takes the new files.
    f.git("switch", "-q", "master")
    await approved(f, "t-b", { "ok.txt": "ok\n", "b.txt": "B\n" })
    await landed(f, IMPL, "t-b")
    expect(existsSync(join(f.dir, "b.txt"))).toBe(true)
    expect(f.git("status", "--porcelain")).toBe("")
  })

  test("the base's checkout cannot switch branches while it takes the merge's files, and one that switched first is left as it was", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    const before = f.git("rev-parse", "master")
    f.git("branch", "notes", before)
    let tried: { code: number; err: string } | undefined
    const a = await landed(f, IMPL, "t-a", {
      whileCheckoutLocked: () => {
        const r = Bun.spawnSync(["git", "switch", "-q", "notes"], { cwd: f.dir })
        tried = { code: r.exitCode, err: r.stderr.toString() }
      },
    })
    expect(tried!.code).not.toBe(0)
    expect(tried!.err).toContain("index.lock")
    expect(f.git("symbolic-ref", "HEAD")).toBe("refs/heads/master")
    expect(f.git("rev-parse", "HEAD")).toBe(a.commit!)
    expect(f.git("status", "--porcelain")).toBe("")
    expect(existsSync(join(f.dir, "ok.txt"))).toBe(true)
    expect(f.git("rev-parse", "notes")).toBe(before)

    // Switched once the ref moved but before the checkout was locked: the checkout keeps its branch, index and files.
    await approved(f, "t-b", { "ok.txt": "ok\n", "b.txt": "B\n" })
    const mid = f.git("rev-parse", "master")
    f.git("branch", "-f", "notes", mid)
    const b = await landed(f, IMPL, "t-b", { afterBaseMoved: () => void f.git("switch", "-q", "notes") })
    expect(f.git("symbolic-ref", "HEAD")).toBe("refs/heads/notes")
    expect(f.git("rev-parse", "notes")).toBe(mid)
    expect(f.git("status", "--porcelain")).toBe("")
    expect(existsSync(join(f.dir, "b.txt"))).toBe(false)
    expect(b.cleanup.join("\n")).toContain("no longer has master out")
    expect(existsSync(join(f.git("rev-parse", "--path-format=absolute", "--git-common-dir"), JOURNAL_FILE))).toBe(false)
  })

  test("a merge killed after the base ref moved is finished by the next, keeping work done since", async () => {
    const f = fixture()
    f.write("notes.md", "mine\n").commit("A file someone edits")
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    const journal = join(f.git("rev-parse", "--path-format=absolute", "--git-common-dir"), JOURNAL_FILE)
    const killed = await Effect.runPromise(Effect.exit(merge(f.dir, IMPL, { branch: "t-a", afterBaseMoved: () => { throw new Error("killed") } })))
    expect(killed._tag).toBe("Failure")
    const moved = f.git("rev-parse", "master")
    expect(f.git("show", `${moved}:ok.txt`)).toBe("ok")
    // The checkout has the new HEAD but the old index and files: ok.txt reads as a staged deletion.
    expect(f.git("status", "--porcelain")).toContain("D  ok.txt")
    expect(existsSync(journal)).toBe(true)

    // Work in the way holds the merge, and the journal stays.
    writeFileSync(join(f.dir, "ok.txt"), "in the way\n")
    const blocked = await refusedLeaving(f, IMPL, "t-a")
    expect(blocked.reasons).toEqual(["refused:dirty"])
    expect(blocked.message).toContain("interrupted merge")
    expect(existsSync(journal)).toBe(true)
    expect(f.git("branch", "--list", "t-a")).not.toBe("")

    Bun.spawnSync(["rm", join(f.dir, "ok.txt")])
    writeFileSync(join(f.dir, "notes.md"), "mine, edited since\n")
    const again = await attempt(f, IMPL, "t-a")
    if (!again.ok) throw new Error(again.message)
    expect(again.value.commit).toBe(null)
    expect(again.value.cleanup.join("\n")).toContain("Finished an interrupted merge")
    expect(f.git("rev-parse", "master")).toBe(moved)
    expect(readFileSync(join(f.dir, "ok.txt"), "utf8")).toBe("ok\n")
    expect(f.git("status", "--porcelain")).toBe("M notes.md")
    expect(readFileSync(join(f.dir, "notes.md"), "utf8")).toBe("mine, edited since\n")
    expect(existsSync(journal)).toBe(false)
    expect(f.git("branch", "--list", "t-a")).toBe("")
  })

  test("a commit on the base after an interrupted move is kept, and the stale checkout refuses until it is settled", async () => {
    const f = fixture()
    f.write("notes.md", "mine\n").commit("A file someone edits")
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    const journal = join(f.git("rev-parse", "--path-format=absolute", "--git-common-dir"), JOURNAL_FILE)
    const killed = await Effect.runPromise(Effect.exit(merge(f.dir, IMPL, { branch: "t-a", afterBaseMoved: () => { throw new Error("killed") } })))
    expect(killed._tag).toBe("Failure")
    // Someone commits one file on the base, carrying the stale index: ok.txt is still staged as deleted.
    writeFileSync(join(f.dir, "notes.md"), "mine, committed since\n")
    f.git("commit", "-q", "--only", "-m", "Edit notes", "--", "notes.md")
    const since = f.git("rev-parse", "master")
    expect(f.git("show", `${since}:ok.txt`)).toBe("ok")
    expect(f.git("status", "--porcelain")).toContain("D  ok.txt")
    const r = await refusedLeaving(f, IMPL, "t-a")
    expect(r.reasons).toEqual(["refused:dirty"])
    expect(r.message).toContain("not settled")
    expect(existsSync(journal)).toBe(true)
    expect(f.git("branch", "--list", "t-a")).not.toBe("")
    expect(f.git("status", "--porcelain")).toContain("D  ok.txt")
    // The command the refusal names settles it, and the next merge only cleans up.
    const fix = /`(git restore [^`]+)`/.exec(r.message)![1]!
    expect(Bun.spawnSync(["sh", "-c", fix], { cwd: f.dir }).exitCode).toBe(0)
    const again = await attempt(f, IMPL, "t-a")
    if (!again.ok) throw new Error(again.message)
    expect(again.value.commit).toBe(null)
    expect(f.git("rev-parse", "master")).toBe(since)
    expect(f.git("status", "--porcelain")).toBe("")
    expect(readFileSync(join(f.dir, "ok.txt"), "utf8")).toBe("ok\n")
    expect(existsSync(journal)).toBe(false)
    expect(f.git("branch", "--list", "t-a")).toBe("")
  })

  test("a merge killed after the checkout took the files never replays them over work staged since", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    const journal = join(f.git("rev-parse", "--path-format=absolute", "--git-common-dir"), JOURNAL_FILE)
    const kill = { afterIndexInstalled: () => { throw new Error("killed") } }
    expect((await Effect.runPromise(Effect.exit(merge(f.dir, IMPL, { branch: "t-a", ...kill }))))._tag).toBe("Failure")
    expect(existsSync(journal)).toBe(true)
    expect(f.git("status", "--porcelain")).toBe("")
    // Left alone, the retry sees nothing staged and only cleans up.
    const clean = await attempt(f, IMPL, "t-a")
    if (!clean.ok) throw new Error(clean.message)
    expect(clean.value.commit).toBe(null)
    expect(existsSync(journal)).toBe(false)

    await approved(f, "t-b", { "ok.txt": "ok\n", "b.txt": "B\n" })
    expect((await Effect.runPromise(Effect.exit(merge(f.dir, IMPL, { branch: "t-b", ...kill }))))._tag).toBe("Failure")
    // The user deliberately stages a deletion of a merged file.
    f.git("rm", "-q", "b.txt")
    const r = await refusedLeaving(f, IMPL, "t-b")
    expect(r.reasons).toEqual(["refused:dirty"])
    expect(f.git("status", "--porcelain")).toBe("D  b.txt")
    expect(existsSync(join(f.dir, "b.txt"))).toBe(false)
    expect(existsSync(journal)).toBe(true)
    // Committing it settles the checkout; the retry keeps that commit.
    f.git("commit", "-q", "-m", "Remove b.txt")
    const kept = f.git("rev-parse", "master")
    const again = await attempt(f, IMPL, "t-b")
    if (!again.ok) throw new Error(again.message)
    expect(f.git("rev-parse", "master")).toBe(kept)
    expect(existsSync(join(f.dir, "b.txt"))).toBe(false)
    expect(existsSync(journal)).toBe(false)

    // A reversal of the whole merge, staged after the new index was in place, looks just like a move never made: it refuses, and stays.
    await approved(f, "t-c", { "ok.txt": "ok\n", "c.txt": "C\n" })
    expect((await Effect.runPromise(Effect.exit(merge(f.dir, IMPL, { branch: "t-c", ...kill }))))._tag).toBe("Failure")
    f.git("restore", "--source=master^1", "--staged", "--worktree", "--", ".")
    const staged = f.git("status", "--porcelain")
    expect(staged).toContain("c.txt")
    const reversed = await refusedLeaving(f, IMPL, "t-c")
    expect(reversed.reasons).toEqual(["refused:dirty"])
    expect(f.git("status", "--porcelain")).toBe(staged)
    expect(existsSync(join(f.dir, "c.txt"))).toBe(false)
  })

  test("a checkout with the base in the middle of a Git operation holds the merge, and no override passes it", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    f.git("bisect", "start")
    let checked = false
    const r = await refusedLeaving(f, "human", "t-a", { skip: "land it anyway", afterChecks: () => void (checked = true) })
    expect(r.reasons).toContain("refused:unfinished")
    // Held by the gate, before any check ran.
    expect(checked).toBe(false)
    expect(r.message).toContain("git bisect reset")
    f.git("bisect", "reset")
    // One started while the checks ran holds it at the reread.
    const late = await refusedLeaving(f, IMPL, "t-a", { afterChecks: () => void f.git("bisect", "start") })
    expect(late.reasons).toEqual(["refused:unfinished"])
    f.git("bisect", "reset")
    await landed(f, IMPL, "t-a")
  })

  test("a file the move would overwrite in the base's checkout refuses before the base moves", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n", "b.txt": "B\n" })
    const r = await refusedLeaving(f, IMPL, "t-a", { afterChecks: () => void writeFileSync(join(f.dir, "b.txt"), "mine\n") })
    expect(r.reasons).toEqual(["refused:dirty"])
    expect(r.message).toContain("b.txt")
    expect(existsSync(join(f.dir, "b.txt")) && Bun.file(join(f.dir, "b.txt")).size).toBe(5)
  })

  test("a branch that is not Atelier's is never cleaned up, even when the base holds it", async () => {
    const f = fixture()
    const tip = f.git("rev-parse", "master")
    f.git("branch", "release-snapshot", tip)
    const named = await refusedLeaving(f, IMPL, "release-snapshot")
    expect(named.reasons).toEqual(["refused:branch"])
    expect(f.git("rev-parse", "release-snapshot")).toBe(tip)
    const wt = `${f.dir}-wt-scratch`
    f.git("worktree", "add", "-q", "-b", "scratch", wt, tip)
    const current = await refusedLeaving(f, IMPL, undefined as unknown as string, {}, wt)
    expect(current.reasons).toEqual(["refused:branch"])
    expect(f.git("rev-parse", "scratch")).toBe(tip)
    expect(new TextDecoder().decode(Bun.spawnSync(["git", "symbolic-ref", "HEAD"], { cwd: wt }).stdout).trim()).toBe("refs/heads/scratch")
  })

  test("a conflict in a file name that is not UTF-8 names its bytes", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    const odd = (dir: string) => Buffer.concat([Buffer.from(join(dir, "bad-")), Buffer.from([0xff])])
    const wt = `${f.dir}-wt-odd`
    f.git("worktree", "add", "-q", wt, "t-a")
    writeFileSync(odd(wt), "branch\n")
    Bun.spawnSync(["git", "add", "-A"], { cwd: wt })
    Bun.spawnSync(["git", "commit", "-q", "-m", "An odd name"], { cwd: wt })
    writeFileSync(odd(f.dir), "base\n")
    f.git("add", "-A")
    f.git("commit", "-q", "-m", "The base's odd name")
    const r = await refusedLeaving(f, IMPL, "t-a")
    expect(r.reasons).toEqual(["refused:conflict"])
    expect(r.message).toContain("bad-\\xff")
  })
})

describe("records branches", () => {
  test("a backlog branch may file, close and drop, never bring code or a started item, and not even the human passes code", async () => {
    const f = fixture()
    f.item("t-o", { mission: "t-m" }).item("t-p", { mission: "t-m" }).commit("File two")
    f.git("branch", "backlog/tidy")
    await ok(f.dir, LEAD, (s) => file(s, { title: "New work", mission: "t-m", branch: "backlog/tidy" }))
    await ok(f.dir, LEAD, (s) => close(s, "t-o", "Covered elsewhere.", "backlog/tidy"))
    await ok(f.dir, LEAD, (s) => drop(s, "t-p", "Not needed.", "backlog/tidy"))
    const m = await landed(f, LEAD, "backlog/tidy")
    expect(m.kind).toBe("backlog")
    expect(m.checks).toEqual([])
    const w = await work(f.dir)
    expect([w.item("t-o")!.dir.item.status, w.item("t-p")!.dir.item.status]).toEqual(["done", "dropped"])

    f.git("branch", "backlog/code")
    commitOn(f, "backlog/code", { "x.ts": "x\n" })
    expect((await refusedLeaving(f, "human", "backlog/code", { skip: "it is tiny" })).reasons).toContain("refused:not a rule")

    // An edit of an open copy the base has since finished is stale.
    f.item("t-s", { mission: "t-m" }).commit("File t-s")
    f.git("branch", "backlog/stale")
    commitOn(f, "backlog/stale", { [itemPath("t-s")]: (f.git("show", `master:${itemPath("t-s")}`) + "\n").replace("priority: medium", "priority: high") })
    f.item("t-s", { mission: "t-m", status: "done" }).commit("Finish t-s")
    expect((await refusedLeaving(f, LEAD, "backlog/stale")).reasons).toEqual(["refused:finished on base"])

    f.item("t-q", { mission: "t-m" }).commit("File t-q")
    f.git("branch", "backlog/start")
    commitOn(f, "backlog/start", { [itemPath("t-q")]: (f.git("show", `master:${itemPath("t-q")}`) + "\n").replace("status: open", "status: building") })
    expect((await refusedLeaving(f, LEAD, "backlog/start")).reasons).toEqual(["refused:started elsewhere"])
  })

  test("plans change only through their own review, missions are never deleted, and merged records must read", async () => {
    const f = fixture()
    const mp = ".atelier/missions/t-m/mission.md"
    f.git("branch", "backlog/amend")
    commitOn(f, "backlog/amend", { [mp]: (f.git("show", `master:${mp}`) + "\n").replace("Because.", "Because, and more.") })
    expect((await refusedLeaving(f, LEAD, "backlog/amend")).reasons).toEqual(["refused:too few plan reviews", "refused:no go-ahead"])
    f.git("branch", "backlog/propose")
    commitOn(f, "backlog/propose", { ".atelier/missions/t-n/mission.md": f.git("show", `master:${mp}`).replace("id: t-m", "id: t-n").replace("status: open", "status: draft") + "\n" })
    expect((await refusedLeaving(f, LEAD, "backlog/propose")).reasons).toEqual(["refused:branch"])
    f.git("branch", "backlog/delete")
    f.git("switch", "-q", "backlog/delete")
    f.remove(mp).commit("Delete the mission")
    f.git("switch", "-q", "master")
    expect((await refusedLeaving(f, LEAD, "backlog/delete")).reasons).toContain("refused:branch")
    f.git("branch", "backlog/bad")
    commitOn(f, "backlog/bad", { [itemPath("t-z")]: "---\nnot: a record\n---\n" })
    expect((await refusedLeaving(f, LEAD, "backlog/bad")).reasons).toEqual(["refused:invalid records"])
    // The base's checkout must be clean, since the merge moves it.
    f.git("branch", "backlog/fine")
    await ok(f.dir, LEAD, (s) => file(s, { title: "Fine", mission: "t-m", branch: "backlog/fine" }))
    f.write("scratch.txt", "x\n")
    f.git("add", "scratch.txt")
    expect((await refusedLeaving(f, LEAD, "backlog/fine")).reasons).toEqual(["refused:branch"])
    f.git("rm", "-q", "--cached", "scratch.txt")
    await landed(f, LEAD, "backlog/fine")
  })

  test("an amendment of an agreed plan lands once planGate passes: one independent verdict and the human's go-ahead", async () => {
    const f = fixture("")
    const mp = ".atelier/missions/t-m/mission.md"
    const B = "backlog/amend-why"
    f.git("branch", B)
    commitOn(f, B, { [mp]: (f.git("show", `master:${mp}`) + "\n").replace("Because.", "Because, and more.") })
    expect((await refusedLeaving(f, LEAD, B)).reasons).toEqual(["refused:too few plan reviews", "refused:no go-ahead"])
    const wt = detached(f, B)
    const opened = await ok(wt, REVIEWER, (s) => openReview(s, "t-m", B))
    const r = f.git("show", "--name-only", "--format=", opened.written!.commit).split("\n").find((x) => x.includes("/reviews/"))!
    writeFile(wt, r, withBody(f, B, r, summary))
    await ok(wt, REVIEWER, (s) => verdict(s, "t-m", "approve", undefined, B))
    expect((await refusedLeaving(f, LEAD, B)).reasons).toEqual(["refused:no go-ahead"])
    // The go-ahead is the human's: the lead's override cannot stand in for it.
    expect((await refusedLeaving(f, LEAD, B, { skip: "I approve" })).reasons).toContain("refused:no go-ahead")
    await ok(f.dir, LEAD, (s) => recordGoAhead(s, { mission: "t-m", from: "human", direction: "Say more.", branch: B }))
    await landed(f, LEAD, B)
    expect(f.git("show", `master:${mp}`)).toContain("Because, and more.")
  })

  test("a branch cannot close an item claimed since, or one claimed while its checks ran", async () => {
    const f = fixture()
    f.item("t-o", { mission: "t-m" }).item("t-r", { mission: "t-m" }).commit("File two")
    f.git("branch", "backlog/close-o")
    await ok(f.dir, LEAD, (s) => close(s, "t-o", "Covered.", "backlog/close-o"))
    await ok(f.dir, IMPL, (s) => claim(s, "t-o"))
    const r = await refusedLeaving(f, LEAD, "backlog/close-o")
    expect(r.reasons).toEqual(["refused:started elsewhere"])
    expect(r.message).toContain("started since on t-o")

    f.git("branch", "backlog/close-r")
    await ok(f.dir, LEAD, (s) => close(s, "t-r", "Covered.", "backlog/close-r"))
    const during = await refusedLeaving(f, LEAD, "backlog/close-r", { afterChecks: () => Effect.runPromise(Effect.asVoid(Effect.flatMap(openSession(f.dir, IMPL), (s) => claim(s, "t-r")))) })
    expect(during.reasons).toEqual(["refused:started elsewhere"])
  })

  test("a proposed plan merges from its own branch only once its standing passes, the human's go-ahead included", async () => {
    const f = fixture("")
    const planned = await ok(f.dir, "planner", (s) => plan(s, "Ship X"))
    const M = planned.id
    const first = await refusedLeaving(f, "planner", M)
    expect(first.reasons).toEqual(expect.arrayContaining(["refused:too few plan reviews", "refused:no go-ahead"]))
    expect((await refusedLeaving(f, OTHER, M)).reasons).toContain("refused:not holder")
    // No mission lead yet, so only the human may pass it.
    expect((await refusedLeaving(f, "planner", M, { skip: "trust me" })).reasons).toContain("refused:not lead")
    for (const reviewer of ["plan-reviewer-1", "plan-reviewer-2"]) {
      const wt = detached(f, M)
      await ok(wt, reviewer, (s) => openReview(s, M))
      const r = f.git("log", "-1", "--format=", "--name-only", "--diff-filter=A", M, "--", `.atelier/missions/${M}/reviews/`).split("\n").find(Boolean)!
      writeFile(wt, r, withBody(f, M, r, summary))
      await ok(wt, reviewer, (s) => verdict(s, M, "approve"))
    }
    expect((await refusedLeaving(f, "planner", M)).reasons).toEqual(["refused:no go-ahead"])
    await ok(f.dir, "human", (s) => recordGoAhead(s, { mission: M, from: "human", direction: "Go." }))
    const m = await landed(f, "planner", M)
    expect(m.kind).toBe("mission")
    expect((await work(f.dir)).mission(M)!.proposed).toBe(false)
  })
})

describe("interruptions and the base", () => {
  test("a killed merge's lock and checkout are cleared, a live lock waits, and a landed branch is cleaned up", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    const common = f.git("rev-parse", "--path-format=absolute", "--git-common-dir")
    const lock = join(common, LOCK_FILE)
    // A merge checkout a killed merge left, named for a process ID no live process has.
    const dead = 4_000_000
    f.git("worktree", "add", "-q", "--detach", join(common, `atelier-next-merge-${dead}`), "master")
    // A live holder keeps every other merge out, whatever the file says: empty, garbled, or naming a dead process.
    const holder = tryLock(lock)!
    expect(holder).toBeNumber()
    for (const text of ["", "garbled", String(dead)]) {
      writeFileSync(lock, text)
      const held = await attempt(f, IMPL, "t-a", { lockWait: 300 })
      expect(held.ok ? "" : held.message).toContain("holds")
      expect(f.git("branch", "--list", "t-a")).not.toBe("")
    }
    closeSync(holder)
    // A holder that was killed holds nothing: the system released its lock.
    const child = Bun.spawn(["bun", "-e", `import { tryLock } from ${JSON.stringify(join(import.meta.dir, "../src/lock.ts"))}; if (tryLock(${JSON.stringify(lock)}) === undefined) process.exit(2); process.kill(process.pid, "SIGKILL")`])
    expect(await child.exited).not.toBe(2)
    expect(child.signalCode).toBe("SIGKILL")
    await landed(f, IMPL, "t-a", { lockWait: 300 })
    expect(existsSync(join(common, `atelier-next-merge-${dead}`))).toBe(false)

    // Landed by hand, as when a merge was killed after moving the base: run again, it only cleans up.
    await approved(f, "t-b", { "ok.txt": "ok\n", "b.txt": "B\n" })
    f.merge("t-b")
    const again = await attempt(f, IMPL, "t-b")
    expect(again.ok && again.value.commit).toBe(null)
    expect(f.git("branch", "--list", "t-b")).toBe("")
  })

  test("two merges' locked sections never overlap", async () => {
    const f = fixture()
    const spans: [number, number][] = []
    const body = Effect.promise(async () => {
      const start = performance.now()
      await Bun.sleep(150)
      spans.push([start, performance.now()])
    })
    await Promise.all([1, 2, 3].map(() => Effect.runPromise(withLock(new Git(f.dir), body, 5_000))))
    spans.sort((x, y) => x[0] - y[0])
    expect(spans.length).toBe(3)
    for (let i = 1; i < spans.length; i++) expect(spans[i]![0]).toBeGreaterThanOrEqual(spans[i - 1]![1])
  })

  test("a base nothing outside the branches names, or one merged through a forge, refuses", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    f.git("branch", "backlog/file")
    await ok(f.dir, LEAD, (s) => file(s, { title: "More", mission: "t-m", branch: "backlog/file" }))
    f.git("config", "--unset", "atelier.base")
    const unanchored = await refusedLeaving(f, LEAD, "backlog/file")
    expect(unanchored.reasons).toEqual(["refused:branch"])
    expect(unanchored.message).toContain("git config atelier.base")
    f.git("config", "atelier.base", "master")
    await landed(f, LEAD, "backlog/file")
    const cfg = f.git("show", "master:.atelier/config.toml") + "\n"
    f.write(".atelier/config.toml", cfg + '\n[forge]\nprovider = "github"\nremote = "origin"\n').commit("Adopt a forge")
    expect((await refusedLeaving(f, IMPL, "t-a")).message).toContain("forge")
  })

  test("with a shared remote and no forge, a merge moves only the local base, and pushing it never overwrites another clone's work", async () => {
    const f = fixture()
    const bare = `${f.dir}-origin.git`
    Bun.spawnSync(["git", "init", "-q", "--bare", bare])
    f.git("remote", "add", "origin", bare)
    f.git("push", "-q", "origin", "master")
    const other = `${f.dir}-wt-clone`
    Bun.spawnSync(["git", "clone", "-q", bare, other])
    const o = (...a: string[]) => Bun.spawnSync(["git", ...a], { cwd: other, stdout: "pipe" }).stdout.toString().trim()
    o("config", "user.name", "Other")
    o("config", "user.email", "other@atelier.invalid")
    // The other clone lands a change and pushes its base.
    writeFileSync(join(other, "other.txt"), "x\n")
    o("add", "other.txt")
    o("commit", "-q", "-m", "Elsewhere")
    o("push", "-q", "origin", "master")
    await approved(f, "t-a", { "ok.txt": "ok\n" })
    f.git("fetch", "-q", "origin")
    const theirs = f.git("rev-parse", "origin/master")
    const ours = f.git("rev-parse", "master")
    const m = await landed(f, IMPL, "t-a")
    expect(f.git("log", "-1", "--format=%P", m.commit!).split(" ")[0]).toBe(ours)
    expect(f.git("rev-parse", "origin/master")).toBe(theirs)
    // Pushing never forces: the merged base does not hold the other clone's commit, so the push is refused.
    const stale = await Effect.runPromise(pushBranch(new Git(f.dir), "origin", "master", m.commit!))
    expect(stale.pushed).toBe(false)
    expect(Bun.spawnSync(["git", "rev-parse", "master"], { cwd: bare, stdout: "pipe" }).stdout.toString().trim()).toBe(theirs)
    // Once the base holds both, it goes.
    f.git("merge", "-q", "--no-edit", "origin/master")
    const pushed = await Effect.runPromise(pushBranch(new Git(f.dir), "origin", "master", f.git("rev-parse", "master")))
    expect(pushed.pushed).toBe(true)
  })
})
