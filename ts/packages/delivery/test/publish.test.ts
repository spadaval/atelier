// `publish` against a controlled forge (`FakeGitHub`) and without one: a
// record command lands in one call from a private checkout it owns, locks
// and removes; a stopped publish resumes by reading Git and the forge again;
// bare publish commits a backlog checkout's records, trimmed, and merges.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { closeSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { Git, GitHubForge } from "@atelier/core"
import { OWNERSHIP_FILE, PUBLISH_LOCK, type Published, type PublishOptions, finalRead, merge, publish, tryLock } from "../src/index.ts"
import { Fixture } from "../../core/test/fixture.ts"
import { FakeGitHub } from "./fake-forge.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

const LEAD = "lead-thread"
const OTHER = "other-thread"
const FORGE = '\n[forge]\nprovider = "github"\nremote = "origin"\nci_workflow = "ci.yml"\n'

function forged() {
  const f = new Fixture(`schema_version = 3\nslug = "t"\nbase_branch = "master"\n${FORGE}`)
  fixtures.push(f)
  f.git("config", "atelier.base", "master")
  f.mission("t-m", { lead: LEAD })
  f.item("t-a", { mission: "t-m" })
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

function local() {
  const f = new Fixture()
  fixtures.push(f)
  f.git("config", "atelier.base", "master")
  f.mission("t-m", { lead: LEAD })
  f.item("t-a", { mission: "t-m" })
  f.commit("Agree t-m")
  return f
}

type Result = { ok: true; value: Published } | { ok: false; tag: string; inner: string; message: string; branch?: string; checkout?: string | null }

async function attempt(dir: string, caller: string, options: PublishOptions, gh?: FakeGitHub): Promise<Result> {
  // A defect, such as a kill a test stands in with a throw, rejects.
  let r
  try {
    r = await Effect.runPromise(Effect.result(publish(dir, caller, { ...(gh ? { forge: new GitHubForge(gh.transport), ciWait: 200, ciPoll: 40, lockedAnswer: 5_000 } : {}), ...options })))
  } catch (e) {
    const m = String((e as Error).message ?? e)
    return { ok: false, tag: m, inner: m, message: m }
  }
  if (r._tag === "Success") return { ok: true, value: r.success }
  const e = r.failure as { _tag?: string; message: string; stopped?: { _tag?: string }; branch?: string; checkout?: string | null }
  return { ok: false, tag: e._tag ?? "", inner: e.stopped?._tag ?? e._tag ?? "", message: e.message, ...(e.branch ? { branch: e.branch, checkout: e.checkout ?? null } : {}) }
}

const common = (f: Fixture) => f.git("rev-parse", "--path-format=absolute", "--git-common-dir")
const privateCheckouts = (f: Fixture) => f.git("worktree", "list", "--porcelain").split("\n").filter((l) => l.startsWith("worktree ") && l.includes("/atelier-publish-"))
const branches = (f: Fixture, pattern: string) => f.git("branch", "--list", pattern, "--format=%(refname:short)").split("\n").filter(Boolean)
const onForge = (gh: FakeGitHub, path: string) => gh.git("show", `master:${path}`)

describe("publish with a record command", () => {
  test("lands a set through the forge in one call, from a private checkout it then removes, leaving the caller's checkout alone", async () => {
    const { f, gh } = forged()
    f.write("notes.txt", "mine\n")
    const r = await attempt(f.dir, LEAD, { command: { kind: "set", id: "t-a", fields: { priority: "high" } } }, gh)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.branch).toMatch(/^backlog\/publish-set-[0-9a-f]+$/)
    expect(r.value.said).toContain(`The forge merged pull request #1`)
    expect(onForge(gh, ".atelier/items/t-a/item.md")).toContain("priority: high")
    expect(f.git("rev-parse", "master")).toBe(gh.tip("master")!)
    expect(gh.pulls.map((p) => [p.head, p.state])).toEqual([[r.value.branch, "MERGED"]])
    // The merge is a merge of the branch, with its trailer.
    expect(gh.git("log", "-1", "--format=%B", "master")).toContain(`Atelier-Merge: ${r.value.branch}`)
    expect(privateCheckouts(f)).toEqual([])
    expect(existsSync(join(common(f), `atelier-${r.value.branch.slice("backlog/".length)}`))).toBe(false)
    expect(branches(f, "backlog/*")).toEqual([])
    expect(gh.tip(r.value.branch)).toBeNull()
    expect(r.value.cleanup.some((l) => l.startsWith("Removed the private checkout"))).toBe(true)
    expect(readFileSync(join(f.dir, "notes.txt"), "utf8")).toBe("mine\n")
  })

  test("a lead by a new thread lands, and the base names it", async () => {
    const { f, gh } = forged()
    const r = await attempt(f.dir, OTHER, { command: { kind: "lead", id: "t-m" } }, gh)
    expect(r.ok).toBe(true)
    expect(onForge(gh, ".atelier/missions/t-m/mission.md")).toContain(`lead: "${OTHER}"`)
  })

  test("a drop and a close of an open item land, and without a forge the local base moves", async () => {
    const f = local()
    f.item("t-b", { mission: "t-m" }).commit("File t-b")
    const dropped = await attempt(f.dir, LEAD, { command: { kind: "drop", id: "t-a", reason: "Not needed" } })
    expect(dropped.ok).toBe(true)
    expect(f.git("show", "master:.atelier/items/t-a/item.md")).toContain("status: dropped")
    const closed = await attempt(f.dir, LEAD, { command: { kind: "close", id: "t-b", result: "Done elsewhere." } })
    expect(closed.ok).toBe(true)
    expect(f.git("show", "master:.atelier/items/t-b/item.md")).toContain("status: done")
    expect(privateCheckouts(f)).toEqual([])
    expect(branches(f, "backlog/*")).toEqual([])
  })

  test("a refused command makes nothing that stays: no checkout, no branch, the base unmoved", async () => {
    const { f, gh } = forged()
    const before = gh.tip("master")
    const r = await attempt(f.dir, OTHER, { command: { kind: "drop", id: "t-nope", reason: "x" } }, gh)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.tag).toBe("Refused")
    expect(r.message).toContain("t-nope")
    expect(privateCheckouts(f)).toEqual([])
    expect(branches(f, "backlog/*")).toEqual([])
    expect(gh.tip("master")).toBe(before)
    expect(gh.pulls).toEqual([])
  })

  test("closing a mission is refused before anything is made: its Result is written on a backlog branch", async () => {
    const { f, gh } = forged()
    const r = await attempt(f.dir, LEAD, { command: { kind: "close", id: "t-m" } }, gh)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.message).toContain("then `atelier publish` from its checkout")
    expect(privateCheckouts(f)).toEqual([])
  })

  test("a clone whose base has commits the forge lacks is refused before anything is made", async () => {
    const { f, gh } = forged()
    f.write("x.txt", "x\n").commit("Local only")
    const r = await attempt(f.dir, LEAD, { command: { kind: "set", id: "t-a", fields: { priority: "low" } } }, gh)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.message).toContain("does not hold")
    expect(privateCheckouts(f)).toEqual([])
  })
})

describe("publish --resume reads Git and the forge again", () => {
  test("a forge that holds the merge stops with the resume command; once the forge's base moves on, the resume takes it in and lands", async () => {
    const { f, gh } = forged()
    gh.holdup = { mergeStateStatus: "BEHIND" }
    const r = await attempt(f.dir, LEAD, { command: { kind: "set", id: "t-a", fields: { priority: "high" } } }, gh)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect([r.tag, r.inner]).toEqual(["Unfinished", "NotYet"])
    expect(r.message).toContain(`Resume with \`atelier publish --resume ${r.branch}\``)
    expect(r.checkout && existsSync(r.checkout)).toBe(true)
    // Another clone lands a commit on the forge meanwhile.
    const other = `${f.dir}-wt-other`
    f.git("worktree", "add", "-q", "--detach", other, "master")
    Bun.spawnSync(["sh", "-c", `printf 'x\\n' > other.txt && git add other.txt && git -c user.name=O -c user.email=o@x commit -qm Other && git push -q origin HEAD:master`], { cwd: other })
    gh.holdup = null
    const again = await attempt(f.dir, LEAD, { resume: r.branch! }, gh)
    expect(again.ok).toBe(true)
    expect(onForge(gh, ".atelier/items/t-a/item.md")).toContain("priority: high")
    expect(onForge(gh, "other.txt")).toBe("x")
    // The forge merged a head that holds the forge's newer base: the resume took it in, as the forge's BEHIND asks.
    const mergedHead = gh.pulls[0]!.mergedAt!
    expect(Bun.spawnSync(["git", "merge-base", "--is-ancestor", "master^1", mergedHead], { cwd: gh.bare }).exitCode).toBe(0)
    expect(privateCheckouts(f)).toEqual([])
  })

  test("a merge the forge finished after the run stopped is only cleaned up", async () => {
    const { f, gh } = forged()
    gh.queued = true
    const r = await attempt(f.dir, LEAD, { command: { kind: "set", id: "t-a", fields: { priority: "high" } } }, gh)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.inner).toBe("NotYet")
    // The merge queue lands it later.
    gh.mergeNow(gh.pulls[0]!, `Merge ${r.branch}`)
    gh.queued = false
    const again = await attempt(f.dir, LEAD, { resume: r.branch! }, gh)
    expect(again.ok).toBe(true)
    if (!again.ok) return
    expect(again.value.merged?.said).toContain("has already merged")
    expect(gh.calls.filter((c) => c[0] === "pr" && c[1] === "merge").length).toBe(1)
    expect(privateCheckouts(f)).toEqual([])
    expect(branches(f, "backlog/*")).toEqual([])
  })

  test("a checkout a merge already detached, as a kill before the checkout's removal leaves it, is removed on resume", async () => {
    const { f, gh } = forged()
    gh.queued = true
    const r = await attempt(f.dir, LEAD, { command: { kind: "set", id: "t-a", fields: { priority: "high" } } }, gh)
    expect(r.ok).toBe(false)
    if (r.ok) return
    gh.mergeNow(gh.pulls[0]!, `Merge ${r.branch}`)
    gh.queued = false
    // The merge's own cleanup runs, and the run ends before publish removes its checkout.
    const m = await Effect.runPromise(Effect.result(merge(r.checkout!, LEAD, { branch: r.branch!, forge: new GitHubForge(gh.transport), lockedAnswer: 5_000 })))
    expect(m._tag).toBe("Success")
    expect(branches(f, "backlog/*")).toEqual([])
    expect(privateCheckouts(f).length).toBe(1)
    const again = await attempt(f.dir, LEAD, { resume: r.branch! }, gh)
    expect(again.ok ? again.value.said : again.message).toContain("has already landed")
    expect(privateCheckouts(f)).toEqual([])
  })

  test("a run killed after its record commit, before the merge, lands on resume", async () => {
    const { f, gh } = forged()
    let branch = ""
    const r = await attempt(
      f.dir,
      LEAD,
      {
        command: { kind: "set", id: "t-a", fields: { priority: "high" } },
        afterWrite: () => {
          branch = f.git("branch", "--list", "backlog/*", "--format=%(refname:short)")
          throw new Error("killed")
        },
      },
      gh,
    )
    expect(r).toEqual({ ok: false, tag: "killed", inner: "killed", message: "killed" })
    expect(gh.pulls).toEqual([])
    const again = await attempt(f.dir, LEAD, { resume: branch }, gh)
    expect(again.ok).toBe(true)
    expect(onForge(gh, ".atelier/items/t-a/item.md")).toContain("priority: high")
    expect(privateCheckouts(f)).toEqual([])
  })

  test("a checkout killed before its command wrote is removed, and says to run the command again", async () => {
    const { f, gh } = forged()
    const branch = "backlog/publish-set-abc"
    const path = join(common(f), "atelier-publish-set-abc")
    mkdirSync(path)
    f.git("worktree", "add", "-q", "-b", branch, path, "master")
    const admin = new Git(path)
    const dir = (await Effect.runPromise(admin.text(["rev-parse", "--absolute-git-dir"]))).trim()
    writeFileSync(join(dir, OWNERSHIP_FILE), JSON.stringify({ schema: "atelier.publish", branch }))
    const r = await attempt(f.dir, LEAD, { resume: branch }, gh)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.message).toContain("never wrote")
    expect(r.message).toContain("Run the command again")
    expect(privateCheckouts(f)).toEqual([])
    expect(branches(f, "backlog/*")).toEqual([])
  })

  test("a private checkout without publish's ownership record, or with another branch's, is refused and kept", async () => {
    const { f, gh } = forged()
    const branch = "backlog/publish-set-abd"
    const path = join(common(f), "atelier-publish-set-abd")
    f.git("worktree", "add", "-q", "-b", branch, path, "master")
    const bare = await attempt(f.dir, LEAD, { resume: branch }, gh)
    expect(bare.ok).toBe(false)
    if (bare.ok) return
    expect(bare.message).toContain("no publish ownership record")
    const dir = Bun.spawnSync(["git", "rev-parse", "--absolute-git-dir"], { cwd: path }).stdout.toString().trim()
    writeFileSync(join(dir, OWNERSHIP_FILE), JSON.stringify({ schema: "atelier.publish", branch: "backlog/publish-set-zzz" }))
    const other = await attempt(f.dir, LEAD, { resume: branch }, gh)
    expect(other.ok).toBe(false)
    if (other.ok) return
    expect(other.message).toContain("belongs to publish of backlog/publish-set-zzz")
    expect(existsSync(path)).toBe(true)
    expect(branches(f, "backlog/*")).toEqual([branch])
  })

  test("an ownership record of another schema is not publish's, and the checkout is kept", async () => {
    const { f, gh } = forged()
    const branch = "backlog/publish-set-abe"
    const path = join(common(f), "atelier-publish-set-abe")
    f.git("worktree", "add", "-q", "-b", branch, path, "master")
    const dir = Bun.spawnSync(["git", "rev-parse", "--absolute-git-dir"], { cwd: path }).stdout.toString().trim()
    writeFileSync(join(dir, OWNERSHIP_FILE), JSON.stringify({ schema: "something.else", branch }))
    const r = await attempt(f.dir, LEAD, { resume: branch }, gh)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.message).toContain("its publish ownership record does not read")
    expect(existsSync(path)).toBe(true)
  })

  test("the last read before removal keeps a checkout in the middle of a Git operation, or at a commit the base does not hold", async () => {
    const f = local()
    const branch = "backlog/publish-set-abf"
    const path = join(common(f), "atelier-publish-set-abf")
    f.git("worktree", "add", "-q", "-b", branch, path, "master")
    const g = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: path }).stdout.toString().trim()
    const admin = g("rev-parse", "--absolute-git-dir")
    writeFileSync(join(admin, OWNERSHIP_FILE), JSON.stringify({ schema: "atelier.publish", branch }))
    const git = new Git(f.dir)
    const read = async () => Effect.runPromise(finalRead(git, path, branch, f.git("rev-parse", "master")))
    expect("remove" in (await read())).toBe(true)
    writeFileSync(join(admin, "MERGE_HEAD"), f.git("rev-parse", "master") + "\n")
    expect(await read()).toEqual({ keep: `${path} is in the middle of a Git operation (MERGE_HEAD)` })
    Bun.spawnSync(["rm", join(admin, "MERGE_HEAD")])
    g("commit", "-q", "--allow-empty", "-m", "beyond the base")
    expect(await read()).toEqual({ keep: `${path} holds ${g("rev-parse", "HEAD").slice(0, 12)}, which the base does not` })
  })

  test("a checkout under the Git directory that is not publish's own is refused, whatever branch it has out", async () => {
    const { f, gh } = forged()
    const path = join(common(f), "someones-checkout")
    f.git("worktree", "add", "-q", "-b", "backlog/theirs", path, "master")
    const r = await attempt(f.dir, LEAD, { resume: "backlog/theirs" }, gh)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.message).toContain(`${path} is a private checkout with no publish ownership of backlog/theirs`)
    expect(f.git("rev-parse", "backlog/theirs")).toBe(f.git("rev-parse", "master"))
  })

  test("a private checkout another publish holds is refused with exit 3's Locked, and lands once it is free", async () => {
    const { f, gh } = forged()
    gh.holdup = { mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED" }
    const r = await attempt(f.dir, LEAD, { command: { kind: "set", id: "t-a", fields: { priority: "high" } } }, gh)
    expect(r.ok).toBe(false)
    if (r.ok) return
    gh.holdup = null
    const dir = Bun.spawnSync(["git", "rev-parse", "--absolute-git-dir"], { cwd: r.checkout! }).stdout.toString().trim()
    const fd = tryLock(join(dir, PUBLISH_LOCK))!
    const held = await attempt(f.dir, LEAD, { resume: r.branch! }, gh)
    expect(held.ok).toBe(false)
    if (held.ok) return
    expect(held.tag).toBe("Locked")
    closeSync(fd)
    expect((await attempt(f.dir, LEAD, { resume: r.branch! }, gh)).ok).toBe(true)
  })

  test("a private checkout holding someone's change is kept on landing, and named", async () => {
    const { f, gh } = forged()
    gh.queued = true
    const r = await attempt(f.dir, LEAD, { command: { kind: "set", id: "t-a", fields: { priority: "high" } } }, gh)
    expect(r.ok).toBe(false)
    if (r.ok) return
    gh.mergeNow(gh.pulls[0]!, `Merge ${r.branch}`)
    gh.queued = false
    writeFileSync(join(r.checkout!, "scratch.txt"), "mine\n")
    const again = await attempt(f.dir, LEAD, { resume: r.branch! }, gh)
    expect(again.ok).toBe(true)
    if (!again.ok) return
    expect(again.value.cleanup.join("\n")).toContain(`Kept the private checkout ${r.checkout}: ${r.checkout} holds uncommitted scratch.txt`)
    expect(readFileSync(join(r.checkout!, "scratch.txt"), "utf8")).toBe("mine\n")
  })
})

describe("round 1's findings: publish writes only on its own branch, through no link, and ends no one else's operation", () => {
  test("1-ssdo.1: a private checkout switched to another branch is refused on resume, and neither branch moves", async () => {
    const { f, gh } = forged()
    gh.holdup = { mergeStateStatus: "BEHIND" }
    const r = await attempt(f.dir, LEAD, { command: { kind: "set", id: "t-a", fields: { priority: "high" } } }, gh)
    expect(r.ok).toBe(false)
    if (r.ok) return
    gh.holdup = null
    const sh = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: r.checkout!, stdout: "pipe" }).stdout.toString().trim()
    sh("switch", "-q", "-c", "personal-work")
    const personal = sh("rev-parse", "HEAD")
    const own = f.git("rev-parse", r.branch!)
    // The base advances on the forge, so the resume would take it in.
    f.write("other.txt", "x\n").commit("Other")
    f.git("push", "-q", "origin", "master")
    const again = await attempt(f.dir, LEAD, { resume: r.branch! }, gh)
    expect(again.ok).toBe(false)
    if (again.ok) return
    expect(again.message).toContain(`has personal-work out, not ${r.branch}`)
    expect([f.git("rev-parse", "personal-work"), f.git("rev-parse", r.branch!), sh("symbolic-ref", "HEAD")]).toEqual([personal, own, "refs/heads/personal-work"])
    expect(existsSync(r.checkout!)).toBe(true)
  })

  test("1-ssdo.1: with the base unmoved too, a resume does not merge a branch whose private checkout has another branch out", async () => {
    const { f, gh } = forged()
    gh.holdup = { mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED" }
    const r = await attempt(f.dir, LEAD, { command: { kind: "set", id: "t-a", fields: { priority: "high" } } }, gh)
    expect(r.ok).toBe(false)
    if (r.ok) return
    gh.holdup = null
    Bun.spawnSync(["git", "switch", "-q", "-c", "personal-work"], { cwd: r.checkout! })
    const base = gh.tip("master")
    const again = await attempt(f.dir, LEAD, { resume: r.branch! }, gh)
    expect(again.ok ? "" : again.message).toContain(`has personal-work out, not ${r.branch}`)
    expect(gh.tip("master")).toBe(base)
    expect(gh.pulls[0]!.state).toBe("OPEN")
  })

  test("1-ssdo.2: a record that is a symbolic link to a file outside is refused, and the file, the index and the branch are unchanged", async () => {
    const f = local()
    const wt = `${f.dir}-wt-link`
    f.git("worktree", "add", "-q", "-b", "backlog/link", wt, "master")
    const outside = `${f.dir}-wt-outside.md`
    const text = f.git("show", "master:.atelier/items/t-a/item.md") + "\n   \n\n\n"
    writeFileSync(outside, text)
    const p = join(wt, ".atelier/items/t-a/item.md")
    Bun.spawnSync(["rm", p])
    symlinkSync(outside, p)
    const before = f.git("rev-parse", "backlog/link")
    const r = await attempt(wt, LEAD, {})
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.message).toContain(".atelier/items/t-a/item.md is not a regular file (a symbolic link)")
    expect(readFileSync(outside, "utf8")).toBe(text)
    expect(f.git("rev-parse", "backlog/link")).toBe(before)
    expect(Bun.spawnSync(["git", "diff", "--cached", "--name-only"], { cwd: wt, stdout: "pipe" }).stdout.toString()).toBe("")
  })

  test("1-ssdo.3: a backlog checkout in the middle of a merge is refused, and the merge is left for its author", async () => {
    const f = local()
    const wt = `${f.dir}-wt-merging`
    f.git("worktree", "add", "-q", "-b", "backlog/batch", wt, "master")
    const g = (...args: string[]) => {
      const x = Bun.spawnSync(["git", ...args], { cwd: wt, stdout: "pipe", stderr: "pipe" })
      if (!x.success) throw new Error(x.stderr.toString())
      return x.stdout.toString().trim()
    }
    f.git("branch", "backlog/other", "master")
    f.git("worktree", "add", "-q", `${f.dir}-wt-other`, "backlog/other")
    Bun.spawnSync(["sh", "-c", "sed -i 's/priority: medium/priority: low/' .atelier/items/t-a/item.md && git commit -qam Other"], { cwd: `${f.dir}-wt-other` })
    Bun.spawnSync(["sh", "-c", "sed -i 's/title: \"Item t-a\"/title: \"A, renamed\"/' .atelier/items/t-a/item.md && git commit -qam Rename"], { cwd: wt })
    g("merge", "--no-commit", "--no-ff", "backlog/other")
    const head = g("rev-parse", "HEAD")
    const admin = g("rev-parse", "--absolute-git-dir")
    expect(existsSync(join(admin, "MERGE_HEAD"))).toBe(true)
    const r = await attempt(wt, LEAD, {})
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.message).toContain("in the middle of a Git operation (MERGE_HEAD)")
    expect([g("rev-parse", "HEAD"), existsSync(join(admin, "MERGE_HEAD"))]).toEqual([head, true])
    expect(g("diff", "--cached", "--name-only")).toBe(".atelier/items/t-a/item.md")
    expect(f.git("show", "master:.atelier/items/t-a/item.md")).toContain("priority: medium")
  })
})

describe("bare publish of a backlog branch", () => {
  const newItem = (id: string, scope: string) => `---
schema: atelier.item
schema_version: 3
id: ${id}
title: "Item ${id}"
status: open
mission: t-m
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-01T00:00:00Z
---

## Goal

Do it.${"   "}

## Ready for review

- [ ] It works.
${scope}`

  test("commits the checkout's records, trimmed, refuses an unfinished new item or an unrelated file, and lands through the forge", async () => {
    const { f, gh } = forged()
    const wt = `${f.dir}-wt-batch`
    f.git("worktree", "add", "-q", "-b", "backlog/batch", wt, "master")
    const p = ".atelier/items/t-n/item.md"
    mkdirSync(join(wt, ".atelier/items/t-n"), { recursive: true })
    writeFileSync(join(wt, p), newItem("t-n", ""))
    const unfinished = await attempt(wt, LEAD, {}, gh)
    expect(unfinished.ok).toBe(false)
    if (unfinished.ok) return
    expect(unfinished.message).toContain(`write the Scope section in ${p}`)
    writeFileSync(join(wt, p), newItem("t-n", "\n## Scope\n\nThis.\n\n\n"))
    writeFileSync(join(wt, "stray.txt"), "x\n")
    const stray = await attempt(wt, LEAD, {}, gh)
    expect(stray.ok).toBe(false)
    if (stray.ok) return
    expect(stray.message).toContain("move stray.txt: publish takes only records")
    // Nothing was committed.
    expect(f.git("rev-parse", "backlog/batch")).toBe(f.git("rev-parse", "master"))
    Bun.spawnSync(["rm", join(wt, "stray.txt")])
    const r = await attempt(wt, LEAD, {}, gh)
    expect(r.ok).toBe(true)
    // Read untrimmed: the record landed with its trailing spaces and blank lines trimmed.
    const landed = Bun.spawnSync(["git", "show", `master:${p}`], { cwd: gh.bare, stdout: "pipe" }).stdout.toString()
    expect(landed).toContain("Do it.\n\n## Ready")
    expect(landed.endsWith("## Scope\n\nThis.\n")).toBe(true)
    expect(branches(f, "backlog/*")).toEqual([])
  })

  test("a batch is all staged or all unstaged, and no record is both", async () => {
    const { f, gh } = forged()
    const wt = `${f.dir}-wt-staging`
    f.git("worktree", "add", "-q", "-b", "backlog/staging", wt, "master")
    const [a, b] = [".atelier/items/t-n/item.md", ".atelier/items/t-o/item.md"]
    for (const [p, id] of [[a, "t-n"], [b, "t-o"]] as const) {
      mkdirSync(join(wt, dirname(p)), { recursive: true })
      writeFileSync(join(wt, p), newItem(id, "\n## Scope\n\nThis.\n"))
    }
    const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: wt })
    git("add", a)
    const partly = await attempt(wt, LEAD, {}, gh)
    expect(partly.ok).toBe(false)
    if (partly.ok) return
    expect(partly.message).toContain(`stage ${b} or put it aside before publishing the staged batch`)
    git("add", b)
    writeFileSync(join(wt, a), newItem("t-n", "\n## Scope\n\nThat.\n"))
    const both = await attempt(wt, LEAD, {}, gh)
    expect(both.ok).toBe(false)
    if (both.ok) return
    expect(both.message).toContain(`${a} has both staged and unstaged changes`)
    expect(f.git("rev-parse", "backlog/staging")).toBe(f.git("rev-parse", "master"))
  })

  test("2-kbbr.4: a record the branch added and the batch deletes lands with the rest in one call", async () => {
    const f = local()
    const wt = `${f.dir}-wt-delete`
    f.git("worktree", "add", "-q", "-b", "backlog/batch", wt, "master")
    const p = ".atelier/items/t-new/item.md"
    mkdirSync(join(wt, ".atelier/items/t-new"), { recursive: true })
    writeFileSync(join(wt, p), newItem("t-new", "\n## Scope\n\nThis.\n"))
    Bun.spawnSync(["sh", "-c", "git add -A && git commit -qm 'File t-new'"], { cwd: wt })
    Bun.spawnSync(["rm", join(wt, p)])
    const a = join(wt, ".atelier/items/t-a/item.md")
    writeFileSync(a, readFileSync(a, "utf8").replace("priority: medium", "priority: high"))
    const r = await attempt(wt, LEAD, {})
    expect(r.ok ? "" : r.message).toBe("")
    expect(f.git("show", "master:.atelier/items/t-a/item.md")).toContain("priority: high")
    expect(f.git("ls-tree", "master", ".atelier/items/t-new")).toBe("")
  })

  test("refuses a branch with nothing to publish, and a branch that is not a backlog branch", async () => {
    const f = local()
    f.git("branch", "backlog/empty", "master")
    const empty = await attempt(f.dir, LEAD, { resume: "backlog/empty" })
    expect(empty.ok).toBe(false)
    if (empty.ok) return
    expect(empty.message).toContain("no changes to publish")
    const base = await attempt(f.dir, LEAD, {})
    expect(base.ok).toBe(false)
    if (base.ok) return
    expect(base.message).toContain("publish needs a record command")
    // An item's branch is not a backlog branch either.
    f.git("branch", "t-a", "master")
    const item = await attempt(f.dir, LEAD, { resume: "t-a" })
    expect(item.ok ? "" : item.message).toContain("publish needs a record command")
  })
})
