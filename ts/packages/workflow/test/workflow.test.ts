// Guidance, briefs and validators from the bundled workflows and a project's
// extension, through the CLI as an agent runs it. The extension used here
// writes a marker file when it is imported, so a test can prove that a
// command ran no project code.
import { afterAll, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Fixture } from "../../core/test/fixture.ts"
import { run } from "../../cli/src/main.ts"

const fixtures: Fixture[] = []
const temp: string[] = []
afterAll(() => {
  for (const f of fixtures) f.dispose()
  for (const d of temp) rmSync(d, { recursive: true, force: true })
})

const IMPL = "thread:impl"
const REV = "thread:rev"

/** An extension that marks its import, adds review guidance, and requires a transcript in an approval of a change to `src/cli.ts`. */
const extension = (marker: string, validator = `
    if (t.verdict !== "changes" && t.paths.includes("src/cli.ts") && !t.review.includes("Transcript:"))
      return { problems: ["A CLI approval needs a transcript of the suggested command."] }
    return {}`) => `import type { Extension } from "@atelier/workflow/api"
import { writeFileSync } from "node:fs"
writeFileSync(${JSON.stringify(marker)}, "imported")
const ext: Extension = {
  review: (t) => ({ guidance: ["Project: run the printed command in a fresh checkout of " + t.id + "."] }),
  validate: (t) => {${validator}
  },
}
export default ext
`

interface Repo {
  f: Fixture
  marker: string
  sh: (thread: string, ...args: string[]) => Promise<{ out: string; code: number }>
}

/**
 * A repository whose base names `extension.ts` in its policy, and an item
 * `t-a1` in review on its branch: the change touches `src/cli.ts`, and the
 * round-1 review's summary is `summary`.
 */
function repo(opts: { policy?: string | null; ext?: string; summary?: string; env?: Record<string, string>; anchor?: "clone" | "forge" | "none" } = {}): Repo {
  const f = opts.anchor === "forge" ? Fixture.withOrigin() : new Fixture()
  // What names the base from outside the branches: the clone's config here, the forge's default branch with "forge".
  if ((opts.anchor ?? "clone") === "clone") f.git("config", "--local", "atelier.base", "master")
  fixtures.push(f)
  const dir = mkdtempSync(join(tmpdir(), "atelier-marker-"))
  temp.push(dir)
  const marker = join(dir, "imported")
  if (opts.policy !== null) f.write(".atelier/workflow.toml", opts.policy ?? 'extension = ".atelier/extension.ts"\n')
  f.write(".atelier/extension.ts", opts.ext ?? extension(marker))
  f.item("t-a1", { title: "Change the CLI" })
  f.commit("Policy and item")
  f.onBranch("t-a1", (g) => {
    g.write("src/cli.ts", "export {}\n")
    g.item("t-a1", { status: "in_review", implementers: [IMPL], body: "## Goal\n\nChange the CLI.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\nIt works.\n" })
    g.review("t-a1", "1-abcd", { round: 1, reviewer: REV, body: `## Summary\n\n${opts.summary ?? "Looks right."}\n` })
  })
  // As the executable reports it: a usage error exits 2.
  if (opts.anchor === "forge") {
    f.git("push", "-q", "origin", "master", "t-a1")
    f.git("fetch", "-q", "origin")
    f.git("remote", "set-head", "origin", "master")
  }
  const sh = async (thread: string, ...args: string[]) => {
    const r = await Effect.runPromise(Effect.result(run([...args, "--repo", f.dir], { T3CODE_THREAD_ID: thread, ...opts.env })))
    return r._tag === "Success" ? r.success : { out: String((r.failure as Error).message), code: 2 }
  }
  return { f, marker, sh }
}

describe("an untrusted clone runs no project code", () => {
  test("no command imports the extension, guide says so, and validation is refused rather than passed", async () => {
    const r = repo()
    for (const args of [["status"], ["show", "t-a1"], ["list"], ["check"], ["guide"], ["guide", "role/reviewer"], ["brief", "t-a1"]]) {
      const out = await r.sh(REV, ...args)
      expect(out.code).toBe(0)
      expect(existsSync(r.marker)).toBe(false)
    }
    const listed = await r.sh(REV, "guide")
    expect(listed.out).toContain("The project extension .atelier/extension.ts")
    expect(listed.out).toContain("is not loaded: this clone has not trusted it")
    expect(listed.out).toContain("atelier trust")
    const brief = await r.sh(REV, "brief", "t-a1")
    expect(brief.out).not.toContain("Project: run the printed command")
    expect(brief.out).toContain("is not loaded")

    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")
    expect(v.code).toBe(1)
    const j = JSON.parse(v.out)
    expect(j.passed).toBe(false)
    expect(j.refused).toBe("untrusted")
    expect(j.problems[0].message).toContain("atelier trust")
    expect(existsSync(r.marker)).toBe(false)
  })

  test("trusting the clone makes brief and validate run the extension", async () => {
    const r = repo()
    expect((await r.sh(REV, "trust")).code).toBe(0)
    expect(r.f.git("config", "--local", "--get", "atelier.trust")).toBe("t")
    expect(r.f.git("status", "--porcelain")).toBe("")

    const brief = await r.sh(REV, "brief", "t-a1")
    expect(brief.out).toContain("From the project extension .atelier/extension.ts at")
    expect(brief.out).toContain("Project: run the printed command in a fresh checkout of t-a1.")
    expect(existsSync(r.marker)).toBe(true)

    const refused = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(refused.code).toBe(1)
    expect(refused.out).toContain("A CLI approval needs a transcript of the suggested command.")
    // A request for changes is not held to the rule.
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "changes")).code).toBe(0)

    expect((await r.sh(REV, "trust", "--revoke")).code).toBe(0)
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "changes", "--json")).out).toContain('"refused": "untrusted"')
  })

  test("a review that meets the rule passes, and the environment opts in only with 1", async () => {
    const ok = repo({ summary: "Transcript: `atelier status` printed the next command.", env: { ATELIER_TRUST_EXTENSIONS: "1" } })
    const v = await ok.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(v.out).toContain("validation passed (project extension .atelier/extension.ts at")
    expect(v.code).toBe(0)
    const other = repo({ env: { ATELIER_TRUST_EXTENSIONS: "yes" } })
    expect((await other.sh(REV, "validate", "t-a1", "--verdict", "changes")).code).toBe(1)
    expect(existsSync(other.marker)).toBe(false)
  })

  test("trust names this repository: another slug in the clone's config trusts nothing", async () => {
    const r = repo()
    r.f.git("config", "--local", "atelier.trust", "someone-else")
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "changes", "--json")).out).toContain('"refused": "untrusted"')
    expect(existsSync(r.marker)).toBe(false)
  })
})

describe("the policy comes from the base, never from the branch or the checkout", () => {
  test("a branch that drops the validator and rewrites the extension cannot relax its own validation", async () => {
    const r = repo()
    r.f.git("config", "--local", "atelier.trust", "t")
    // The item's branch turns the rule off two ways, and the checkout has it out.
    r.f.git("checkout", "-q", "t-a1")
    r.f.write(".atelier/workflow.toml", "")
    r.f.write(".atelier/extension.ts", "export default { validate: () => ({}) }\n")
    r.f.commit("Relax the policy")
    // And an uncommitted edit in the checkout tries again.
    r.f.write(".atelier/extension.ts", "export default { validate: () => ({}) }\n")
    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(v.code).toBe(1)
    expect(v.out).toContain("A CLI approval needs a transcript")
    expect(existsSync(r.marker)).toBe(true)
  })

  test("an extension that exists only on an unmerged branch is never imported", async () => {
    const r = repo({ policy: null })
    r.f.git("config", "--local", "atelier.trust", "t")
    r.f.git("checkout", "-q", "t-a1")
    r.f.write(".atelier/workflow.toml", 'workflow = "latest"\nextension = ".atelier/extension.ts"\n')
    r.f.commit("Propose an extension")
    for (const args of [["guide"], ["brief", "t-a1"], ["validate", "t-a1", "--verdict", "approve"]]) {
      const out = await r.sh(REV, ...args)
      expect(out.code).toBe(0)
    }
    expect(existsSync(r.marker)).toBe(false)
    // Nor does its workflow choice apply before it merges.
    expect((await r.sh(REV, "guide")).out).toContain("Workflow: default (from the default)")
  })

  test("once the policy merges it applies", async () => {
    const r = repo({ policy: null })
    r.f.onBranch("backlog/policy", (g) => g.write(".atelier/workflow.toml", 'workflow = "latest"\n'))
    expect((await r.sh(REV, "guide")).out).toContain("Workflow: default")
    r.f.merge("backlog/policy")
    expect((await r.sh(REV, "guide")).out).toMatch(/Workflow: latest \(from \.atelier\/workflow\.toml at [0-9a-f]{12}\)/)
  })
})

describe("the base is named from outside the branches", () => {
  /** The item's branch names itself as the base and drops the policy, with the checkout on it. */
  const pretend = (r: Repo) => {
    r.f.git("checkout", "-q", "t-a1")
    r.f.write(".atelier/config.toml", 'schema_version = 3\nslug = "t"\nbase_branch = "t-a1"\n' + (r.f.git("show", "master:.atelier/config.toml").includes("[forge]") ? '\n[forge]\nprovider = "github"\nremote = "origin"\nci_workflow = "ci.yml"\n' : ""))
    r.f.remove(".atelier/workflow.toml")
    r.f.commit("Name this branch the base")
  }

  test.each(["clone", "forge"] as const)("a branch that names itself the base cannot drop its validation (anchor: %s)", async (anchor) => {
    const r = repo({ anchor, env: { ATELIER_TRUST_EXTENSIONS: "1" } })
    pretend(r)
    // Core reads the base, its policy and its slug from master, whatever this branch's config says.
    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(v.code).toBe(1)
    expect(v.out).toContain("A CLI approval needs a transcript")
    expect((await r.sh(REV, "guide")).out).toContain(`The project extension .atelier/extension.ts (at ${r.f.git("rev-parse", "master").slice(0, 12)})`)
    expect((await r.sh(REV, "brief", "t-a1")).out).toContain("Project: run the printed command")
  })

  test("the library's validate refuses a policy that was not read at the anchored base's tip", async () => {
    const { Git, openSession } = await import("@atelier/core")
    const { readPolicy, validate } = await import("../src/index.ts")
    const r = repo({ env: { ATELIER_TRUST_EXTENSIONS: "1" } })
    pretend(r)
    const s = await Effect.runPromise(openSession(r.f.dir, REV))
    const git = new Git(s.view.root)
    // A caller could read the policy at the branch that dropped it, and hand validate a task of its own.
    const policy = await Effect.runPromise(readPolicy(git, r.f.git("rev-parse", "t-a1")))
    expect(policy.extension).toBeNull()
    const task = { kind: "validate" as const, id: "t-a1", verdict: "approve" as const, reviewer: REV, round: 1, review: "", paths: ["src/cli.ts"] }
    const v = await Effect.runPromise(validate(git, s.view.config, policy, { ATELIER_TRUST_EXTENSIONS: "1" }, task))
    expect(v.passed).toBe(false)
    expect(v.refused).toBe("base")
  })

  test("the library's validate refuses a policy read at a branch's commit instead of the base's", async () => {
    const { Git, openSession } = await import("@atelier/core")
    const { readPolicy, validate, validateTask } = await import("../src/index.ts")
    const r = repo({ env: { ATELIER_TRUST_EXTENSIONS: "1" } })
    const tip = r.f.git("rev-parse", "t-a1")
    const s = await Effect.runPromise(openSession(r.f.dir, REV))
    const git = new Git(s.view.root)
    const task = await Effect.runPromise(validateTask(s, "t-a1", "approve"))
    const env = { ATELIER_TRUST_EXTENSIONS: "1" }
    const atBranch = await Effect.runPromise(validate(git, s.view.config, await Effect.runPromise(readPolicy(git, tip)), env, task))
    expect(atBranch.refused).toBe("base")
    expect(atBranch.problems[0]!.message).toContain("which is not the tip of master")
    const atBase = await Effect.runPromise(validate(git, s.view.config, await Effect.runPromise(readPolicy(git, s.view.baseTip)), env, task))
    expect(atBase.problems[0]!.message).toContain("A CLI approval needs a transcript")
  })

  test("with nothing naming the base, validate is refused and no extension loads; trust records the base", async () => {
    const r = repo({ anchor: "none", env: { ATELIER_TRUST_EXTENSIONS: "1" } })
    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "changes", "--json")
    expect(v.code).toBe(1)
    expect(JSON.parse(v.out).refused).toBe("base")
    const b = await r.sh(REV, "brief", "t-a1")
    expect(b.code).toBe(0)
    expect(b.out).toContain("is not loaded: nothing outside the branches names this clone's base")
    expect(existsSync(r.marker)).toBe(false)
    expect((await r.sh(REV, "trust")).code).toBe(0)
    expect(r.f.git("config", "--local", "--get", "atelier.base")).toBe("master")
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "changes")).code).toBe(0)
    expect(existsSync(r.marker)).toBe(true)
  })

  test("the forge's default branch anchors a fresh clone without any local setting", async () => {
    const r = repo({ anchor: "forge", env: { ATELIER_TRUST_EXTENSIONS: "1" } })
    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(v.out).toContain("A CLI approval needs a transcript")
    expect(Bun.spawnSync(["git", "config", "--local", "--get", "atelier.base"], { cwd: r.f.dir }).exitCode).toBe(1)
    // Trusting a clone the forge anchors records no base of its own.
    expect((await r.sh(REV, "trust")).code).toBe(0)
    expect(Bun.spawnSync(["git", "config", "--local", "--get", "atelier.base"], { cwd: r.f.dir }).exitCode).toBe(1)
  })
})

describe("broken policy and extensions are refused with what is wrong", () => {
  const trustedRepo = (opts: Parameters<typeof repo>[0]) => repo({ ...opts, env: { ATELIER_TRUST_EXTENSIONS: "1" } })

  test.each([
    ["a syntax error", "export default {\n", "cannot be imported"],
    ["an import of another file", 'import { x } from "./helper.ts"\nexport default { validate: () => ({ problems: [x] }) }\n', "cannot be imported"],
    ["a function as its export", "export default () => ({})\n", "its default export is function"],
    ["an unknown handler", "export default { merge: () => ({}) }\n", "unknown handler `merge`"],
    ["a handler that throws", 'export default { validate: () => { throw new Error("boom") } }\n', "its validate handler threw: boom"],
    ["a promise", "export default { validate: async () => ({}) }\n", "returned a promise"],
    ["problems that are not strings", "export default { validate: () => ({ problems: [1] }) }\n", "`problems` must be a list of strings"],
    ["a validator that also advises", 'export default { validate: () => ({ guidance: ["x"] }) }\n', "a validator returns problems only"],
    ["a promise as its export", 'export default Promise.resolve({ validate: () => ({ problems: ["missing"] }) })\n', "its default export is a Promise object"],
    ["an error as its result", 'export default { validate: () => new Error("validation failed") }\n', "returned a Error object, not a plain object"],
  ])("validation with %s is refused, never passed", async (_name, ext, message) => {
    const r = trustedRepo({ ext })
    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")
    expect(v.code).toBe(1)
    const j = JSON.parse(v.out)
    expect(j.passed).toBe(false)
    expect(j.refused).toBe("broken")
    expect(j.problems[0].message).toContain(message)
  })

  test("a brief that returns problems is refused", async () => {
    const r = trustedRepo({ ext: 'export default { review: () => ({ problems: ["x"] }) }\n' })
    const b = await r.sh(REV, "brief", "t-a1")
    expect(b.code).toBe(1)
    expect(b.out).toContain("a brief returns guidance and details only, not problems")
  })

  test.each([
    ["an unknown setting", 'workflow = "default"\nvalidators = []\n', "unknown settings: validators"],
    ["an unknown workflow", 'workflow = "newest"\n', '`workflow` is "newest"'],
    ["an extension outside .atelier", 'extension = "src/ext.ts"\n', "`extension` is \"src/ext.ts\""],
    ["an extension that climbs out", 'extension = ".atelier/../ext.ts"\n', "it is a .ts, .js or .mjs file under .atelier/"],
    ["a missing extension", 'extension = ".atelier/missing.ts"\n', "which the base"],
    ["TOML that does not parse", "workflow = \n", "does not parse"],
  ])("a policy with %s refuses guide, brief and validate", async (_name, policy, message) => {
    const r = trustedRepo({ policy })
    for (const args of [["guide"], ["brief", "t-a1"], ["validate", "t-a1", "--verdict", "changes"]]) {
      const out = await r.sh(REV, ...args)
      expect(out.code).toBe(1)
      expect(out.out).toContain(message)
    }
    expect(existsSync(r.marker)).toBe(false)
    // Orientation does not depend on the policy.
    expect((await r.sh(REV, "status")).code).toBe(0)
  })
})

describe("round 1 review of atelier-svrd", () => {
  const TRUST = { ATELIER_TRUST_EXTENSIONS: "1" }
  const RULE = 'extension = ".atelier/extension.ts"\n'
  const FORGE = '\n[forge]\nprovider = "github"\nremote = "origin"\nci_workflow = "ci.yml"\n'

  /** A clone whose forge base gained the transcript rule after its local base, and the policy read before the fetch. */
  function advanced() {
    const r = repo({ policy: null, env: TRUST })
    const bare = r.f.dir + "-origin.git"
    Bun.spawnSync(["git", "init", "-q", "--bare", bare])
    r.f.git("remote", "add", "origin", bare)
    r.f.write(".atelier/config.toml", r.f.git("show", "master:.atelier/config.toml") + FORGE)
    const local = r.f.commit("Adopt the forge")
    r.f.write(".atelier/workflow.toml", RULE)
    r.f.commit("Require transcripts")
    r.f.git("push", "-q", "origin", "master")
    r.f.git("reset", "-q", "--hard", local)
    r.f.git("fetch", "-q", "origin")
    return r
  }

  test("1: a policy read before the forge's base advanced is refused, and every checkout gets the current rule", async () => {
    const { Git, openSession } = await import("@atelier/core")
    const { readPolicy, validate } = await import("../src/index.ts")
    const r = advanced()
    const s = await Effect.runPromise(openSession(r.f.dir, REV))
    const git = new Git(s.view.root)
    const stale = await Effect.runPromise(readPolicy(git, r.f.git("rev-parse", "master")))
    expect(stale.extension).toBeNull()
    const task = { kind: "validate" as const, id: "t-a1", verdict: "approve" as const, reviewer: REV, round: 1, review: "", paths: ["src/cli.ts"] }
    const v = await Effect.runPromise(validate(git, s.view.config, stale, TRUST, task))
    expect(v.passed).toBe(false)
    expect(v.refused).toBe("base")
    // From the base and from the item's older branch, whose config names no forge, the fetched rule applies.
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "approve")).out).toContain("A CLI approval needs a transcript")
    r.f.git("checkout", "-q", "t-a1")
    // From the item's older checkout, whose config names no forge, core still reads the base from its refs.
    const old = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(old.out).toContain("A CLI approval needs a transcript")
    expect(old.code).toBe(1)
  })

  test("2: a policy the tree lists but Git cannot read is refused, not read as absent", async () => {
    const r = repo({ env: TRUST })
    const blob = r.f.git("rev-parse", "master:.atelier/workflow.toml")
    rmSync(join(r.f.dir, ".git/objects", blob.slice(0, 2), blob.slice(2)))
    for (const args of [["validate", "t-a1", "--verdict", "approve"], ["guide"]]) {
      const out = await r.sh(REV, ...args)
      expect(out.code).toBe(1)
      expect(out.out).toContain(".atelier/workflow.toml at")
      expect(out.out).toContain("cannot be read")
    }
    expect(existsSync(r.marker)).toBe(false)
  })

  test("3: an extension with no validate handler validates nothing and is not listed as having run", async () => {
    const r = repo({ env: TRUST, ext: 'export default { review: () => ({ guidance: ["x"] }) }\n' })
    const v = JSON.parse((await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")).out)
    expect(v.passed).toBe(true)
    expect(v.ran).toEqual([])
  })

  /** t-a1 approved in round 1 by two sibling reviews: `1-aaaa` without a transcript, `1-zzzz` with one. */
  function approvedTwice() {
    const r = repo({ env: TRUST })
    r.f.git("checkout", "-q", "t-a1")
    r.f.remove(".atelier/items/t-a1/reviews/1-abcd.md")
    r.f.item("t-a1", { status: "approved", implementers: [IMPL], body: "## Goal\n\nChange the CLI.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\nIt works.\n" })
    r.f.review("t-a1", "1-aaaa", { round: 1, reviewer: REV, verdict: "approve", body: "## Summary\n\nFine.\n" })
    r.f.review("t-a1", "1-zzzz", { round: 1, reviewer: "thread:other", verdict: "approve", body: "## Summary\n\nTranscript: ran it.\n" })
    r.f.commit("Approve twice")
    r.f.git("checkout", "-q", "master")
    return r
  }

  test("4: validation checks the approval the merge gate reads, not the last file by name", async () => {
    const { mergeGate, openSession } = await import("@atelier/core")
    const r = approvedTwice()
    const s = await Effect.runPromise(openSession(r.f.dir, IMPL))
    expect(mergeGate(s, "t-a1").approval).toBe("1-aaaa")
    const v = await r.sh(IMPL, "validate", "t-a1")
    expect(v.code).toBe(1)
    expect(v.out).toContain("A CLI approval needs a transcript")
  })

  test("4: a resubmitted item's brief reports the round it is in", async () => {
    const r = repo({ policy: null })
    r.f.git("checkout", "-q", "t-a1")
    r.f.review("t-a1", "1-abcd", { round: 1, reviewer: REV, verdict: "changes", body: "## Summary\n\nNo.\n" })
    r.f.commit("Changes, then resubmitted")
    r.f.git("checkout", "-q", "master")
    expect(JSON.parse((await r.sh(REV, "brief", "t-a1", "--json")).out).task.round).toBe(2)
  })

  test("5: a recorded verdict is validated as it stands; --verdict cannot replace it", async () => {
    const r = approvedTwice()
    const v = await r.sh(IMPL, "validate", "t-a1", "--verdict", "changes")
    expect(v.code).toBe(1)
    expect(v.out).toContain("records approve; a recorded verdict is validated as it stands")
  })

  test("6: a revocation that cannot be written fails, and the clone stays trusted", async () => {
    const r = repo()
    expect((await r.sh(REV, "trust")).code).toBe(0)
    const lock = join(r.f.dir, ".git/config.lock")
    writeFileSync(lock, "")
    const revoke = await r.sh(REV, "trust", "--revoke")
    rmSync(lock)
    expect(revoke.code).not.toBe(0)
    expect(JSON.parse((await r.sh(REV, "guide", "--json")).out).extension.state).toBe("trusted")
    // Revoking twice is not an error.
    expect((await r.sh(REV, "trust", "--revoke")).code).toBe(0)
    expect((await r.sh(REV, "trust", "--revoke")).code).toBe(0)
  })

  test("7: once the item's branch is merged and gone, validation is refused rather than passed on no paths", async () => {
    const r = approvedTwice()
    expect((await r.sh(IMPL, "validate", "t-a1")).code).toBe(1)
    r.f.merge("t-a1")
    r.f.git("branch", "-D", "t-a1")
    const v = await r.sh(IMPL, "validate", "t-a1", "--json")
    expect(v.code).toBe(1)
    expect(v.out).not.toContain('"passed": true')
  })

  test("8: bare validate finds the item on a prefixed branch", async () => {
    const f = new Fixture('schema_version = 3\nslug = "t"\nbase_branch = "master"\nbranch_prefix = "x/"\n')
    fixtures.push(f)
    f.git("config", "--local", "atelier.base", "master")
    f.write(".atelier/workflow.toml", RULE)
    f.write(".atelier/extension.ts", extension(join(f.dir, ".git", "marker")))
    f.item("t-a1")
    f.commit("Policy")
    f.onBranch("x/t-a1", (g) => {
      g.write("src/cli.ts", "export {}\n")
      g.item("t-a1", { status: "in_review", implementers: [IMPL], body: "## Goal\n\nGo.\n\n## Ready for review\n\n- [x] Done.\n\n## Report\n\nDone.\n" })
      g.review("t-a1", "1-abcd", { round: 1, reviewer: REV })
    })
    f.git("checkout", "-q", "x/t-a1")
    const sh = (...args: string[]) => Effect.runPromise(run([...args, "--repo", f.dir], { T3CODE_THREAD_ID: REV, ...TRUST }))
    const bare = await sh("validate", "--verdict", "approve")
    const named = await sh("validate", "t-a1", "--verdict", "approve")
    expect(bare).toEqual(named)
    expect(bare.out).toContain("A CLI approval needs a transcript")
  })
})

describe("round 2 review of atelier-svrd", () => {
  const TRUST = { ATELIER_TRUST_EXTENSIONS: "1" }
  const FORGE = '\n[forge]\nprovider = "github"\nremote = "origin"\nci_workflow = "ci.yml"\n'
  const BODY = (s: string) => `## Goal\n\nChange the CLI.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\n${s}\n`

  /** A bare forge `origin` beside the fixture, with `origin/HEAD` naming master. */
  function forge(r: Repo) {
    const bare = r.f.dir + "-origin.git"
    Bun.spawnSync(["git", "init", "-q", "--bare", bare])
    r.f.git("remote", "add", "origin", bare)
  }
  const fetch = (r: Repo) => {
    r.f.git("fetch", "-q", "origin")
    r.f.git("remote", "set-head", "origin", "master")
  }
  const adoptForge = (r: Repo) => {
    r.f.write(".atelier/config.toml", r.f.git("show", "master:.atelier/config.toml") + FORGE)
    return r.f.commit("Adopt the forge")
  }

  test("1: a local base from before the forge was adopted cannot hide the forge's newer rule", async () => {
    const r = repo({ policy: null, env: TRUST, anchor: "none" })
    forge(r)
    const before = r.f.git("rev-parse", "master")
    adoptForge(r)
    r.f.write(".atelier/workflow.toml", 'extension = ".atelier/extension.ts"\n')
    r.f.commit("Require transcripts")
    r.f.git("push", "-q", "origin", "master", "t-a1")
    r.f.git("reset", "-q", "--hard", before)
    fetch(r)
    // Local master names no forge; only the fetched copy does.
    expect(r.f.git("show", "master:.atelier/config.toml")).not.toContain("[forge]")
    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")
    expect(v.code).toBe(1)
    expect(v.out).not.toContain('"passed": true')
    r.f.git("merge", "-q", "--ff-only", "origin/master")
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "approve")).out).toContain("A CLI approval needs a transcript")
  })

  test("9: an unreadable base configuration is refused, never read as a project without a forge", async () => {
    const r = repo({ policy: null, env: TRUST, anchor: "none" })
    forge(r)
    adoptForge(r)
    const local = r.f.git("rev-parse", "master")
    r.f.write(".atelier/workflow.toml", 'extension = ".atelier/extension.ts"\n')
    r.f.commit("Require transcripts")
    r.f.git("push", "-q", "origin", "master", "t-a1")
    r.f.git("reset", "-q", "--hard", local)
    fetch(r)
    r.f.git("checkout", "-q", "t-a1")
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "approve")).code).toBe(1)
    const blob = r.f.git("rev-parse", "master:.atelier/config.toml")
    rmSync(join(r.f.dir, ".git/objects", blob.slice(0, 2), blob.slice(2)))
    // The session itself is refused: core cannot read the base's configuration.
    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")
    expect(v.code).not.toBe(0)
    expect(v.out).toContain("cannot be read")
    expect(v.out).not.toContain('"passed": true')
  })

  test("10: a checkout whose config reads branches differently from the base's still validates the copy and paths the base reads", async () => {
    const r = repo({ policy: null, env: TRUST, anchor: "none" })
    forge(r)
    // The rule is on the base, the forge adopted; the item branch is from before both.
    r.f.write(".atelier/workflow.toml", 'extension = ".atelier/extension.ts"\n')
    adoptForge(r)
    r.f.git("push", "-q", "origin", "master")
    // The forge's copy of the item is ahead of the local one by a change to src/cli.ts.
    r.f.git("checkout", "-q", "t-a1")
    r.f.git("rm", "-q", "src/cli.ts")
    const behind = r.f.commit("Drop the change")
    r.f.write("src/cli.ts", "export {}\n")
    r.f.commit("Make the change again")
    r.f.git("push", "-q", "origin", "t-a1")
    r.f.git("reset", "-q", "--hard", behind)
    r.f.git("checkout", "-q", "master")
    fetch(r)
    expect(r.f.git("diff", "--name-only", "t-a1", "origin/t-a1")).toBe("src/cli.ts")
    const fromBase = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(fromBase.out).toContain("A CLI approval needs a transcript")
    r.f.git("checkout", "-q", "t-a1")
    // From the item's older checkout, the session reads the item through the base's configuration, so the forge's copy and its path count.
    const fromItem = await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")
    expect(fromItem.code).toBe(1)
    expect(fromItem.out).toContain("A CLI approval needs a transcript")
    expect(fromItem.out).not.toContain('"passed": true')
  })

  test("11: trust neither replaces the clone's base nor picks one when the lookup fails", async () => {
    const r = repo({ anchor: "none" })
    r.f.git("config", "--local", "atelier.base", "release")
    r.f.git("branch", "release", "master")
    r.f.git("checkout", "-q", "release")
    r.f.write(".atelier/config.toml", "not toml = = \n")
    r.f.git("add", "-A")
    r.f.git("commit", "-q", "--no-verify", "-m", "Break the release config")
    r.f.git("checkout", "-q", "master")
    const t = await r.sh(REV, "trust")
    expect(t.code).not.toBe(0)
    expect(r.f.git("config", "--local", "--get", "atelier.base")).toBe("release")
    expect(Bun.spawnSync(["git", "config", "--local", "--get", "atelier.trust"], { cwd: r.f.dir }).exitCode).toBe(1)

    const two = repo({ anchor: "none" })
    for (const [name, head] of [["one", "master"], ["two", "t-a1"]] as const) {
      const bare = `${two.f.dir}-${name}.git`
      temp.push(bare)
      Bun.spawnSync(["git", "init", "-q", "--bare", bare])
      two.f.git("remote", "add", name, bare)
      two.f.git("push", "-q", name, "master", "t-a1")
      two.f.git("fetch", "-q", name)
      two.f.git("remote", "set-head", name, head)
    }
    const t2 = await two.sh(REV, "trust")
    expect(t2.code).not.toBe(0)
    expect(t2.out).toContain("name different default branches")
    expect(Bun.spawnSync(["git", "config", "--local", "--get", "atelier.base"], { cwd: two.f.dir }).exitCode).toBe(1)
  })
})

describe("round 3 review of atelier-svrd", () => {
  const TRUST = { ATELIER_TRUST_EXTENSIONS: "1" }
  const FORGE = '\n[forge]\nprovider = "github"\nremote = "origin"\nci_workflow = "ci.yml"\n'
  const RULE = 'extension = ".atelier/extension.ts"\n'
  const lose = (r: Repo, sha: string) => rmSync(join(r.f.dir, ".git/objects", sha.slice(0, 2), sha.slice(2)))

  /** The forge's master adopted the forge and the rule; local master predates both. Fetched straight into refs/remotes/origin/master, with no saved remote. */
  function directFetch() {
    const r = repo({ policy: null, env: TRUST })
    const path = r.f.dir + "-origin.git"
    Bun.spawnSync(["git", "init", "-q", "--bare", path])
    const local = r.f.git("rev-parse", "master")
    r.f.write(".atelier/config.toml", r.f.git("show", "master:.atelier/config.toml") + FORGE)
    r.f.write(".atelier/workflow.toml", RULE)
    const tip = r.f.commit("Adopt the forge and the rule")
    Bun.spawnSync(["git", "push", "-q", path, "master"], { cwd: r.f.dir })
    r.f.git("reset", "-q", "--hard", local)
    r.f.git("reflog", "expire", "--expire=now", "--all")
    r.f.git("fetch", "-q", path, "refs/heads/master:refs/remotes/origin/master")
    return { r, tip, path }
  }

  test("1: a base fetched with no saved remote is the one whose rule applies, from the base and from the item", async () => {
    const { r } = directFetch()
    expect(r.f.git("remote")).toBe("")
    for (const at of ["master", "t-a1"]) {
      r.f.git("checkout", "-q", at)
      const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
      expect(v.code).toBe(1)
      expect(v.out).toContain("A CLI approval needs a transcript")
    }
  })

  test("5: a fetched base tip whose commit cannot be read refuses validation instead of passing the old policy", async () => {
    const { r, tip } = directFetch()
    lose(r, tip)
    for (const at of ["master", "t-a1"]) {
      r.f.git("checkout", "-q", at)
      const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")
      expect(v.code).not.toBe(0)
      expect(v.out).toContain("cannot read as a commit")
    }
  })

  test("3: an item branch that changes the slug still has the forge's copy and its paths validated", async () => {
    const r = repo({ env: TRUST, anchor: "forge" })
    // The item changes the slug; the forge's copy is ahead of the local one only by src/cli.ts.
    r.f.git("checkout", "-q", "t-a1")
    r.f.git("rm", "-q", "src/cli.ts")
    r.f.write(".atelier/config.toml", r.f.git("show", "master:.atelier/config.toml").replace('slug = "t"', 'slug = "new"'))
    const behind = r.f.commit("Change the slug, drop the change")
    r.f.write("src/cli.ts", "export {}\n")
    r.f.commit("Make the change again")
    r.f.git("push", "-q", "origin", "t-a1")
    r.f.git("reset", "-q", "--hard", behind)
    r.f.git("fetch", "-q", "origin")
    expect(r.f.git("diff", "--name-only", "t-a1", "origin/t-a1")).toBe("src/cli.ts")
    for (const at of ["master", "t-a1"]) {
      r.f.git("checkout", "-q", at)
      const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
      expect(v.code).toBe(1)
      expect(v.out).toContain("A CLI approval needs a transcript")
    }
  })

  test("6: a base that cannot be resolved refuses guide and brief too, never the item's own guidance", async () => {
    const r = repo({ policy: null, anchor: "none" })
    r.f.git("config", "--local", "atelier.base", "release")
    r.f.git("branch", "release", "master")
    r.f.git("checkout", "-q", "release")
    r.f.write(".atelier/config.toml", "not toml = = \n")
    r.f.git("add", "-A")
    r.f.git("commit", "-q", "--no-verify", "-m", "Break the release config")
    // The item names itself the base, selects latest and adds a standard of its own.
    r.f.git("checkout", "-q", "t-a1")
    r.f.write(".atelier/config.toml", 'schema_version = 3\nslug = "t"\nbase_branch = "t-a1"\n')
    r.f.write(".atelier/workflow.toml", 'workflow = "latest"\n')
    r.f.write(".atelier/guidance/standards/example.md", "Branch's own standard.\n")
    r.f.commit("Guide myself")
    for (const args of [["guide", "standard/example"], ["brief", "t-a1"], ["guide"]]) {
      const out = await r.sh(REV, ...args)
      expect(out.code).not.toBe(0)
      expect(out.out).not.toContain("Branch's own standard.")
    }
  })

  test("7: first-time trust refuses a base whose own configuration does not parse, and writes nothing", async () => {
    const r = repo({ anchor: "none" })
    r.f.git("checkout", "-q", "master")
    r.f.write(".atelier/config.toml", "not = [valid\n")
    r.f.commit("Break the base's configuration")
    r.f.git("checkout", "-q", "t-a1")
    expect((await r.sh(REV, "trust")).code).not.toBe(0)
    for (const key of ["atelier.base", "atelier.trust"]) expect(Bun.spawnSync(["git", "config", "--local", "--get", key], { cwd: r.f.dir }).exitCode).toBe(1)
  })

  test("6: when only the checkout names the base, guide says its guidance is not trusted policy", async () => {
    const r = repo({ anchor: "none" })
    const g = await r.sh(REV, "guide")
    expect(g.code).toBe(0)
    expect(g.out).toContain("Only this checkout named the base master, so its guidance is not trusted policy")
  })
})

describe("precedence and provenance", () => {
  test("--workflow wins over the policy, the policy over the default", async () => {
    const r = repo({ policy: 'workflow = "latest"\n' })
    const fromPolicy = await r.sh(REV, "guide")
    expect(fromPolicy.out).toContain("Workflow: latest (from .atelier/workflow.toml at")
    expect(fromPolicy.out).toContain("procedure/design-first-review")
    const flagged = await r.sh(REV, "guide", "--workflow", "default")
    expect(flagged.out).toContain("Workflow: default (from --workflow)")
    expect(flagged.out).not.toContain("design-first-review")
    expect((await r.sh(REV, "guide", "--workflow", "nightly")).code).toBe(2)
  })

  test("latest holds back the author's evidence until --details; default gives it with the goal", async () => {
    const r = repo({ policy: null })
    const plain = await r.sh(REV, "brief", "t-a1")
    expect(plain.out).toContain("From the bundled default workflow:")
    expect(plain.out).toContain("It works.")
    const blind = await r.sh(REV, "brief", "t-a1", "--workflow", "latest")
    expect(blind.out).toContain("describe the simplest system")
    expect(blind.out).not.toContain("- [x] It works.")
    expect(blind.out).toContain("(3 more after you have formed your view: --details)")
    const details = await r.sh(REV, "brief", "t-a1", "--workflow", "latest", "--details")
    expect(details.out).toContain("- [x] It works.")
    // Nor does the JSON give away what the text holds back.
    const json = await r.sh(REV, "brief", "t-a1", "--workflow", "latest", "--json")
    expect(json.out).not.toContain("It works.")
    expect(JSON.parse(json.out).contributions[0].held).toBe(3)
    expect((await r.sh(REV, "brief", "t-a1", "--workflow", "latest", "--json", "--details")).out).toContain("It works.")
  })

  test("a project document adds to the bundled one after it, and can stand alone, each part with its source", async () => {
    const r = repo({ policy: null })
    r.f.write(".atelier/guidance/roles/reviewer.md", "Run `make e2e` before approving.\n")
    r.f.write(".atelier/guidance/standards/errors.md", "Every error names the command that fixes it.\n")
    r.f.write(".atelier/guidance/notes.txt", "not guidance\n")
    r.f.commit("Project guidance")
    const g = await r.sh(REV, "guide", "role/reviewer", "--json")
    const parts = JSON.parse(g.out).guide.parts as { source: string; file: string; text: string }[]
    expect(parts.map((p) => p.file)).toEqual(["ts/packages/workflow/guidance/default/roles/reviewer.md", ".atelier/guidance/roles/reviewer.md"])
    expect(parts[0]!.source).toBe("bundled default workflow")
    expect(parts[1]!.source).toMatch(/^this project, \.atelier\/guidance\/roles\/reviewer\.md at [0-9a-f]{12}$/)
    const text = await r.sh(REV, "guide", "roles/reviewer")
    expect(text.out.indexOf("# Reviewer")).toBeLessThan(text.out.indexOf("make e2e"))
    const all = JSON.parse((await r.sh(REV, "guide", "--json")).out)
    expect(all.guides.find((x: { address: string }) => x.address === "standard/errors").sources[0].file).toBe(".atelier/guidance/standards/errors.md")
    expect(all.ignored).toEqual([".atelier/guidance/notes.txt"])
    expect((await r.sh(REV, "guide", "role/nobody")).code).toBe(2)
  })

  test("the Rust tracker reads a repository with a policy, guidance and an extension", async () => {
    const baseline = process.env.ATELIER_BASELINE
    if (!baseline) return
    const r = repo()
    r.f.write(".atelier/guidance/roles/reviewer.md", "x\n")
    r.f.commit("Guidance")
    const p = Bun.spawnSync([baseline, "check"], { cwd: r.f.dir, stdout: "pipe", stderr: "pipe" })
    const said = p.stderr.toString() + p.stdout.toString()
    expect(said).not.toContain("workflow.toml")
    expect(said).not.toContain("guidance")
    expect(said).not.toContain("extension.ts")
    expect(p.exitCode).toBe(0)
  })
})

describe("the distributed build", () => {
  test("the compiled executable carries the bundled guidance and loads a trusted extension from outside the source tree", async () => {
    const out = mkdtempSync(join(tmpdir(), "atelier-build-"))
    temp.push(out)
    const exe = join(out, "atelier")
    const build = Bun.spawnSync(["bun", "build", "--compile", "--no-compile-autoload-dotenv", "--no-compile-autoload-bunfig", join(import.meta.dir, "../../cli/src/main.ts"), "--outfile", exe], { stdout: "pipe", stderr: "pipe" })
    expect(build.exitCode).toBe(0)
    const r = repo()
    const sh = (...args: string[]) => {
      const p = Bun.spawnSync([exe, ...args], { cwd: out, stdout: "pipe", stderr: "pipe", env: { PATH: process.env.PATH ?? "", HOME: out, T3CODE_THREAD_ID: REV } })
      return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() }
    }
    expect(sh("guide", "role/lead", "--repo", r.f.dir).out).toContain("ts/packages/workflow/guidance/default/roles/lead.md")
    expect(sh("validate", "t-a1", "--verdict", "approve", "--repo", r.f.dir).code).toBe(1)
    expect(existsSync(r.marker)).toBe(false)
    expect(sh("trust", "--repo", r.f.dir).code).toBe(0)
    const v = sh("validate", "t-a1", "--verdict", "approve", "--repo", r.f.dir)
    expect(v.out).toContain("A CLI approval needs a transcript")
    expect(v.code).toBe(1)
    expect(existsSync(r.marker)).toBe(true)
  }, 60_000)
})
