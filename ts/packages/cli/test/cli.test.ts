import { afterAll, expect, test } from "bun:test"
import { Effect } from "effect"
import { Fixture } from "../../core/test/fixture.ts"
import { run } from "../src/main.ts"

const f = new Fixture()
afterAll(() => f.dispose())
f.item("t-a", { priority: "high" }).item("t-bad", { extra: "surprise: 1" }).commit()
f.onBranch("t-b", (x) => x.item("t-b", { status: "building", implementers: ["me"] }))

const cli = (...args: string[]) => Effect.runPromise(run([...args, "--repo", f.dir], { T3CODE_THREAD_ID: "me" }))

test("status --json is the versioned orientation for the caller", async () => {
  const { out, code } = await cli("status", "--json")
  const o = JSON.parse(out)
  expect([o.schema, o.version, o.caller, code]).toEqual(["atelier.orientation", 6, "me", 0])
  expect(o.held.map((e: { id: string }) => e.id)).toEqual(["t-b"])
  expect(o.startable.map((e: { id: string }) => e.id)).toEqual(["t-a"])
  expect(o.problems.length).toBe(1)
})

test("status --json names the checkout's record by the branch prefix and carries the guidance status prints, as runnable commands", async () => {
  const g = new Fixture('schema_version = 3\nslug = "t"\nbase_branch = "master"\nbranch_prefix = "x/"\n')
  try {
    g.item("t-a").commit()
    g.onBranch("x/t-a", (x) => x.item("t-a", { status: "building", implementers: ["me"] }))
    const at = (...args: string[]) => Effect.runPromise(run([...args, "--repo", g.dir], { T3CODE_THREAD_ID: "me" }))
    const onBase = JSON.parse((await at("status", "--json")).out)
    expect(onBase.checkout).toEqual({ branch: "master", record: null })
    g.git("checkout", "-q", "x/t-a")
    const o = JSON.parse((await at("status", "--json")).out)
    expect(o.checkout).toEqual({ branch: "x/t-a", record: { kind: "item", id: "t-a" } })
    expect(o.guidance.workflow).toBe("default")
    expect(o.guidance.seats.map((p: { seat: string; id: string | null }) => [p.seat, p.id])).toEqual([["implementer", "t-a"]])
    const commands: string[] = o.guidance.seats[0].commands
    expect(commands.length).toBeGreaterThan(0)
    // The text prints the same commands, and each runs as printed.
    const text = (await at("status")).out.split("\n")
    const under = text.indexOf("  As implementer of t-a:")
    expect(text.slice(under + 1, under + 1 + commands.length).map((l) => l.trim())).toEqual(commands)
    for (const c of commands) {
      const [bin, ...args] = c.split(" ")
      expect(bin).toBe("atelier-next")
      expect((await at(...args)).code).toBe(0)
    }
    // A workflow the caller chose is kept in each command.
    const chosen = JSON.parse((await at("status", "--json", "--workflow", "latest")).out)
    expect(chosen.guidance.seats[0].commands.every((c: string) => c.endsWith(" --workflow latest"))).toBe(true)
    // One revision has no checkout and reads no policy.
    const past = JSON.parse((await at("status", "--json", "--at", "master")).out)
    expect([past.checkout, past.guidance]).toEqual([null, null])
  } finally {
    g.dispose()
  }
})

test("status text names what the caller holds and its next command", async () => {
  const { out } = await cli("status", "--thread", "me")
  expect(out).toContain("You hold:\n  t-b (building")
  expect(out).toContain("next: atelier-next submit, once:")
  expect(out).toContain("Records that do not read (1)")
})

test("show reads an item from its branch, and check fails on a record that does not read", async () => {
  expect((await cli("show", "t-b")).out).toContain("read from t-b")
  const check = await cli("check", "--json")
  expect(check.code).toBe(1)
  expect(JSON.parse(check.out).problems[0].file).toBe(".atelier/items/t-bad/item.md")
})

test("an unknown command and an unreadable identity are refused", async () => {
  await expect(cli("frobnicate")).rejects.toThrow()
  await expect(Effect.runPromise(run(["status", "--thread", "a: b", "--repo", f.dir], {}))).rejects.toThrow()
})

test("set and drop parse their flags, clear with an empty value, and exit 1 when refused", async () => {
  const g = new Fixture()
  try {
    g.item("t-x", { labels: ["old"] }).item("t-y").commit()
    const at = (...args: string[]) => Effect.runPromise(run([...args, "--repo", g.dir], { T3CODE_THREAD_ID: "me" }))
    const s = await at("set", "t-x", "--priority", "low", "--labels", "", "--blocked-by", "t-y", "--json")
    expect([s.code, JSON.parse(s.out).written.branch]).toEqual([0, "backlog/set-t-x"])
    const text = g.git("show", "backlog/set-t-x:.atelier/items/t-x/item.md")
    expect(text).toContain("priority: low")
    expect(text).toContain("labels: []")
    expect(text).toContain("blocked_by:\n- t-y")
    expect((await at("set", "t-x", "--priority", "urgent")).code).toBe(1)
    await expect(at("drop", "t-y")).rejects.toThrow("--reason")
    const d = await at("drop", "t-y", "--reason", "Not wanted")
    expect([d.code, d.out]).toEqual([0, expect.stringContaining("Dropped t-y on backlog/drop-t-y: Not wanted.")])
    expect((await at("drop", "t-y", "--reason", "Again", "--branch", "backlog/drop-t-y")).code).toBe(1)
  } finally {
    g.dispose()
  }
})

test("new --from takes a deferred finding, and gate judges a branch's plan changes", async () => {
  const g = new Fixture()
  try {
    g.item("t-d", { status: "done" })
    g.review("t-d", "1-rv", { round: 1, reviewer: "rev", verdict: "approve", body: "## Summary\n\nOK.\n\n## Finding 1: Later\nRecommendation: defer\n\nSome day.\n" })
    g.mission("t-m", { lead: "lead", planners: ["planner"], body: "## Why\n\nBecause.\n\n## Scope\n\nThis.\n" }).commit()
    const at = (...args: string[]) => Effect.runPromise(run([...args, "--repo", g.dir], { T3CODE_THREAD_ID: "me" }))
    expect((await at("status")).out).toContain("Deferred findings of done items nobody has settled (1)")
    const n = await at("new", "Do it later", "--from", "t-d/1-rv.1", "--branch", "backlog/later", "--json")
    expect([n.code, JSON.parse(n.out).written.branch]).toEqual([0, "backlog/later"])
    expect((await at("new", "Again", "--from", "t-d/1-rv.1", "--branch", "backlog/later")).code).toBe(1)
    g.git("checkout", "-q", "-b", "backlog/amend")
    g.mission("t-m", { lead: "lead", planners: ["planner"], body: "## Why\n\nBecause.\n\n## Scope\n\nThis and that.\n" }).commit("Amend")
    g.git("checkout", "-q", "master")
    const gate = await at("gate", "backlog/amend")
    expect([gate.code, gate.out]).toEqual([1, expect.stringContaining("has no independent verdict")])
    expect((await at("gate", "backlog/later")).code).toBe(0)
  } finally {
    g.dispose()
  }
})

test("ATELIER_SKIP passes the lead's start past a blocker, log prints it, and rule parses its ruling", async () => {
  const g = new Fixture()
  try {
    g.mission("t-m", { lead: "lead" }).item("t-x", { mission: "t-m", blocked_by: ["t-y"] }).item("t-y", { mission: "t-m" }).commit()
    const at = (env: Record<string, string>, ...args: string[]) => Effect.runPromise(run([...args, "--repo", g.dir], { T3CODE_THREAD_ID: "lead", ...env }))
    expect((await at({}, "start", "t-x")).code).toBe(1)
    const empty = await at({ ATELIER_SKIP: "" }, "start", "t-x")
    expect([empty.code, empty.out]).toEqual([1, expect.stringContaining("ATELIER_SKIP is set but empty")])
    const notLead = await at({ ATELIER_SKIP: "t-y can wait", T3CODE_THREAD_ID: "someone" }, "start", "t-x")
    expect([notLead.code, notLead.out]).toEqual([1, expect.stringContaining("only t-m's lead, lead, or the human may pass a rule")])
    const started = await at({ ATELIER_SKIP: "t-y can wait" }, "start", "t-x")
    expect([started.code, started.out]).toEqual([0, expect.stringContaining("Passed by lead's override, which the commit records:\n- blocked by t-y, which is open: t-y can wait")])
    const log = await at({}, "log", "t-x")
    expect([log.code, log.out]).toEqual([0, expect.stringContaining("Start t-x; skip blocked by t-y, which is open: t-y can wait (by lead)")])
    await expect(at({}, "rule", "t-x", "merge", "--reason", "x")).rejects.toThrow("fix or reshape")
    await expect(at({}, "rule", "t-x", "fix")).rejects.toThrow("--reason")
    const early = await at({}, "rule", "t-x", "fix", "--reason", "fix it")
    expect([early.code, early.out]).toEqual([1, expect.stringContaining("a ruling is owed only once a round at or past the cap asks for changes")])
  } finally {
    g.dispose()
  }
})

test("submit pushes the item's branch to the forge's remote, and merge lands a branch on a base with no forge", async () => {
  const g = Fixture.withOrigin()
  const h = new Fixture()
  try {
    g.item("t-p").commit()
    g.git("push", "-q", "origin", "master")
    const at = (dir: string, who: string, ...args: string[]) => Effect.runPromise(run([...args, "--repo", dir], { T3CODE_THREAD_ID: who }))
    expect((await at(g.dir, "me", "start", "t-p")).code).toBe(0)
    const p = ".atelier/items/t-p/item.md"
    g.git("switch", "-q", "t-p")
    g.write(p, g.git("show", `t-p:${p}`).replace("- [ ] It works.", "- [x] It works.") + "\n\n## Report\n\nDone.\n").commit("Build")
    const sent = await at(g.dir, "me", "submit")
    expect([sent.code, sent.out]).toEqual([0, expect.stringContaining("and pushed it to origin.")])
    expect(Bun.spawnSync(["git", "rev-parse", "t-p"], { cwd: g.dir + "-origin.git", stdout: "pipe" }).stdout.toString().trim()).toBe(g.git("rev-parse", "t-p"))
    // Its remote is a local path, which names no repository on GitHub: submit says so, and merge refuses.
    expect(sent.out).toContain("It has no pull request: the forge remote origin has URL")
    const refused = await at(g.dir, "me", "merge")
    expect([refused.code, refused.out]).toEqual([1, expect.stringContaining("names no GitHub repository")])

    h.git("config", "atelier.base", "master")
    h.item("t-o").commit()
    h.git("branch", "backlog/close-o")
    expect((await at(h.dir, "me", "close", "t-o", "Covered.", "--branch", "backlog/close-o")).code).toBe(0)
    const merged = await at(h.dir, "me", "merge", "backlog/close-o", "--json")
    expect([merged.code, JSON.parse(merged.out).kind]).toEqual([0, "backlog"])
    expect(h.git("branch", "--list", "backlog/close-o")).toBe("")
    expect((await at(h.dir, "me", "merge", "backlog/none")).code).toBe(1)
  } finally {
    g.dispose()
    h.dispose()
  }
})

test("patterns words the analysis, prints the same account with --json, and refuses a bad --top", async () => {
  const g = new Fixture()
  try {
    g.write("CHANGELOG.md", "0\n").commit("Set up")
    g.onBranch("t-p", (x) => {
      x.item("t-p", { status: "approved" }).review("t-p", "1-a", { round: 1, reviewer: "rev", verdict: "changes" })
      x.review("t-p", "2-b", { round: 2, reviewer: "rev", verdict: "approve" }).write("CHANGELOG.md", "p\n")
    })
    g.merge("t-p")
    g.onBranch("t-q", (x) => {
      x.item("t-q", { status: "approved" }).review("t-q", "1-c", { round: 1, reviewer: "rev", verdict: "approve" })
      x.write("CHANGELOG.md", "q\n")
    })
    g.merge("t-q")
    const at = (...args: string[]) => Effect.runPromise(run([...args, "--repo", g.dir], {}))
    const tip = g.git("rev-parse", "master")
    const text = (await at("patterns")).out
    expect(text).toContain(`Read at master ${tip}. Re-run: atelier-next patterns --at ${tip}`)
    expect(text).toContain("2 done items: 2 attributed to a merge of their own branch, 0 unknown.")
    expect(text).toContain("  CHANGELOG.md: 2 items, 1 of 2 with reviews took more than one round\n    inspect t-p: 2 rounds")
    expect(text).toContain("    compare t-q: 1 round")
    expect(text).toContain("nothing here judges a model or a reviewer")
    const json = JSON.parse((await at("patterns", "--json", "--at", tip)).out)
    expect([json.schema, json.version, json.paths[0].key, json.paths[0].compare.id]).toEqual(["atelier.patterns", 1, "CHANGELOG.md", "t-q"])
    await expect(at("patterns", "--top", "0")).rejects.toThrow("--top takes a positive whole number")
    await expect(at("patterns", "extra")).rejects.toThrow()
  } finally {
    g.dispose()
  }
})

test("with a forge, submit opens the pull request, and merge refuses failed CI, exits 3 while the forge holds it, then lands through the forge", async () => {
  const { GitHubForge } = await import("@atelier/core")
  const { FakeGitHub } = await import("../../delivery/test/fake-forge.ts")
  const { openReview, verdict } = await import("@atelier/core")
  const { detached, ok, withBody, writeFile } = await import("../../core/test/harness.ts")
  const g = new Fixture('schema_version = 3\nslug = "t"\nbase_branch = "master"\n\n[forge]\nprovider = "github"\nremote = "origin"\nci_workflow = "ci.yml"\n')
  try {
    const bare = g.dir + "-origin.git"
    Bun.spawnSync(["git", "init", "-q", "--bare", "-b", "master", bare])
    const gh = new FakeGitHub(bare)
    g.git("remote", "add", "origin", gh.url)
    g.git("config", `url.${bare}.insteadOf`, gh.url)
    g.git("config", "atelier.base", "master")
    g.item("t-p").commit()
    g.git("push", "-q", "origin", "master")
    const deps = { forge: new GitHubForge(gh.transport) }
    const at = (who: string, ...args: string[]) => Effect.runPromise(run([...args, "--repo", g.dir], { T3CODE_THREAD_ID: who }, deps))
    expect((await at("me", "start", "t-p")).code).toBe(0)
    const p = ".atelier/items/t-p/item.md"
    g.git("switch", "-q", "t-p")
    g.write(p, g.git("show", `t-p:${p}`).replace("- [ ] It works.", "- [x] It works.") + "\n\n## Report\n\nDone.\n").commit("Build")
    const sent = await at("me", "submit")
    expect([sent.code, sent.out]).toEqual([0, expect.stringContaining("and pushed it to origin. Its pull request is #1")])
    expect(gh.pulls.map((x) => [x.head, x.state])).toEqual([["t-p", "OPEN"]])
    g.git("switch", "-q", "master")
    const wt = detached(g, "t-p")
    await ok(wt, "reviewer", (s) => openReview(s, "t-p"))
    const r = g.git("log", "-1", "--format=", "--name-only", "--diff-filter=A", "t-p", "--", ".atelier/items/t-p/reviews/").split("\n").find((x) => x.includes("/reviews/1-"))!
    writeFile(wt, r, withBody(g, "t-p", r, "## Summary\n\nRead it.\n"))
    await ok(wt, "reviewer", (s) => verdict(s, "t-p", "approve"))
    const head = g.git("rev-parse", "t-p")
    gh.run("t-p", head, "completed", "failure")
    const failed = await at("me", "merge", "t-p")
    expect([failed.code, failed.out]).toEqual([1, expect.stringContaining("CI ci.yml failed on")])
    ;(gh.runs[0] as { conclusion: string | null }).conclusion = "success"
    gh.holdup = { mergeStateStatus: "BEHIND" }
    const behind = await at("me", "merge", "t-p")
    expect([behind.code, behind.out, gh.pulls[0]!.state]).toEqual([3, expect.stringContaining("up to date with master"), "OPEN"])
    gh.holdup = null
    const merged = await at("me", "merge", "t-p")
    expect([merged.code, merged.out]).toEqual([0, expect.stringContaining("The forge merged pull request #1")])
    expect(g.git("rev-parse", "master")).toBe(gh.tip("master")!)
  } finally {
    g.dispose()
  }
})
