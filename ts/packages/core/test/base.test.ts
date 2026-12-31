// One base for every reader (atelier-lg09): what the session selects does not
// depend on the configuration of the branch the checkout has out, the fetched
// base counts however it was fetched, and what cannot be read is refused.
// Git alone names it (atelier-uckh): the module the base holds is read after,
// and must agree.
import { afterAll, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { rmSync } from "node:fs"
import { join } from "node:path"
import { Git, openRepository, resolveBase } from "../src/index.ts"
import type { ProjectDefinition } from "../src/define.ts"
import { FORGE, Fixture, projectText } from "./fixture.ts"

const fixtures: Fixture[] = []
afterAll(() => {
  for (const f of fixtures) f.dispose()
})

type Project = Partial<ProjectDefinition>
const PLAIN: Project = {}
const FORGED: Project = { forge: FORGE }
const forgedAs = (remote: string): Project => ({ forge: { ...FORGE, remote } })

const open = (f: Fixture) => Effect.runPromise(openRepository(f.dir))
const base = (f: Fixture) => Effect.runPromise(resolveBase(new Git(f.dir)))
async function refusal(f: Fixture): Promise<string> {
  const r = await Effect.runPromise(Effect.result(openRepository(f.dir)))
  if (r._tag === "Success") throw new Error("expected the repository to be refused")
  return (r.failure as Error).message
}

function fixture(project = PLAIN) {
  const f = new Fixture(project)
  fixtures.push(f)
  f.item("t-a1")
  f.commit("Item")
  return f
}

/** A bare repository beside the fixture, added as `name` (or only fetched from, with no saved remote). */
function bare(f: Fixture, name = "origin") {
  const path = `${f.dir}-${name}.git`
  Bun.spawnSync(["git", "init", "-q", "--bare", path])
  fixtures.push({ dispose: () => rmSync(path, { recursive: true, force: true }) } as Fixture)
  return path
}

/** Deletes the loose object `sha`, as a damaged or partial clone would lack it. */
function lose(f: Fixture, sha: string) {
  rmSync(join(f.dir, ".git/objects", sha.slice(0, 2), sha.slice(2)))
}

/** master on the forge is one commit ahead of local master, adding item t-b2. */
function ahead(fetch: "remote" | "direct", localHasForge = true, remote = "origin") {
  const f = fixture(localHasForge ? forgedAs(remote) : PLAIN)
  if (remote !== "origin") f.git("config", "--local", "atelier.forge", remote)
  const path = bare(f)
  const local = f.git("rev-parse", "master")
  if (!localHasForge) f.write("atelier.ts", projectText(forgedAs(remote)))
  f.item("t-b2")
  const tip = f.commit("Newer on the forge")
  Bun.spawnSync(["git", "push", "-q", path, "master"], { cwd: f.dir })
  f.git("reset", "-q", "--hard", local)
  if (fetch === "remote") {
    f.git("remote", "add", remote, path)
    f.git("fetch", "-q", remote)
  } else f.git("fetch", "-q", path, `refs/heads/master:refs/remotes/${remote}/master`)
  return { f, tip, path }
}

describe("a branch cannot change what the session selects", () => {
  test.each([
    ["the base's name", { base: "t-a1" }],
    ["the slug", { slug: "other" }],
    ["the branch prefix", { branchPrefix: "x/" }],
    ["the forge", forgedAs("elsewhere")],
  ])("checking out a branch that edits %s leaves the base and its project as the base's", async (_name, project) => {
    const f = fixture()
    const master = f.git("rev-parse", "master")
    f.git("checkout", "-q", "-b", "t-a1")
    f.write("atelier.ts", projectText(project))
    f.item("t-a1", { status: "building", implementers: ["thread:a"] })
    f.commit("Edit the project")
    const v = await open(f)
    expect(v.baseTip).toBe(master)
    expect(v.project.commit).toBe(master)
    expect(v.config.slug).toBe("t")
    expect(v.config.baseBranch).toBe("master")
    expect(v.config.branchPrefix).toBe("")
    expect(v.config.forgeRemote).toBeNull()
    expect(v.base?.namedBy).toBe("clone config")
    // The item's own branch is read by the base's naming rule.
    expect(v.items.find((i) => i.id === "t-a1")?.branch?.name).toBe("t-a1")
  })

  test("the forge remote's default branch names the base whatever the clone's config says", async () => {
    const f = fixture(FORGED)
    f.git("remote", "add", "origin", bare(f))
    f.git("push", "-q", "origin", "master")
    f.git("remote", "set-head", "origin", "master")
    f.git("checkout", "-q", "-b", "t-a1")
    f.write("atelier.ts", projectText({ base: "t-a1" }))
    f.git("config", "--local", "atelier.base", "t-a1")
    f.commit("Name this branch the base")
    const b = await base(f)
    expect(b).toMatchObject({ branch: "master", namedBy: "forge", remote: "origin" })
  })

  test("with nothing outside the branches naming it, no checkout names the base: the refusal names atelier trust", async () => {
    const f = fixture()
    f.git("config", "--unset", "atelier.base")
    expect(await refusal(f)).toContain("nothing outside the branches names this clone's base: run `atelier trust`")
    f.remove("atelier.ts").commit("No project")
    expect(await refusal(f)).toContain("this is not an Atelier repository")
  })

  test("only the forge remote names the base: origin, or the one atelier.forge names", async () => {
    const f = fixture()
    f.git("branch", "release")
    for (const [name, head] of [["origin", "master"], ["up", "release"]] as const) {
      f.git("remote", "add", name, bare(f, name))
      f.git("push", "-q", name, "master", "release")
      f.git("fetch", "-q", name)
      f.git("remote", "set-head", name, head)
    }
    expect(await base(f)).toMatchObject({ branch: "master", remote: "origin", namedBy: "forge" })
    f.git("config", "--local", "atelier.forge", "up")
    expect(await base(f)).toMatchObject({ branch: "release", remote: "up", namedBy: "forge" })
    // The module still has to agree with what Git chose.
    expect(await refusal(f)).toContain("names master as the base, and up's default branch is release")
  })

  test("a clone with origin reads a project that declares no forge, and one with no remote reads its local base", async () => {
    const f = fixture()
    expect(await base(f)).toMatchObject({ branch: "master", remote: "origin", namedBy: "clone config" })
    f.git("remote", "add", "origin", bare(f))
    f.git("push", "-q", "origin", "master")
    f.git("remote", "set-head", "origin", "master")
    const v = await open(f)
    expect(v.config.forgeRemote).toBeNull()
    expect(v.base).toMatchObject({ branch: "master", namedBy: "forge" })
  })

  test("a project whose declared forge is not the remote Git chose the base from is refused", async () => {
    const f = fixture(forgedAs("up"))
    expect(await refusal(f)).toContain("names up as the forge's remote, and the remote this clone reads its base from is origin: if the file is right, run `git config atelier.forge up`")
    f.git("config", "--local", "atelier.forge", "up")
    expect((await open(f)).config.forgeRemote).toBe("up")
  })

  test("a symbolic HEAD under a name that is neither saved nor the forge does not name the base", async () => {
    const f = fixture(FORGED)
    f.git("branch", "release")
    f.git("remote", "add", "origin", bare(f))
    f.git("push", "-q", "origin", "master", "release")
    f.git("fetch", "-q", "origin")
    f.git("remote", "set-head", "origin", "master")
    f.git("update-ref", "refs/remotes/up/release", "release")
    f.git("symbolic-ref", "refs/remotes/up/HEAD", "refs/remotes/up/release")
    const b = await base(f)
    expect(b.branch).toBe("master")
    expect(b.namedBy).toBe("forge")
  })

  test("a base whose own configuration names another base is refused", async () => {
    const f = fixture()
    f.git("config", "--local", "atelier.base", "release")
    f.git("checkout", "-q", "-b", "release")
    f.commit("Release")
    f.git("checkout", "-q", "master")
    expect(await refusal(f)).toContain("names master as the base, and this clone's atelier.base is release: if the file is right, run `git config atelier.base master`")
  })
})

describe("the fetched base counts", () => {
  test.each(["remote", "direct"] as const)("a forge tip ahead of the local base is used (fetched by %s)", async (how) => {
    const { f, tip } = ahead(how)
    const v = await open(f)
    expect(v.baseTip).toBe(tip)
    expect(v.items.some((i) => i.id === "t-b2" && i.base)).toBe(true)
  })

  test.each(["remote", "direct"] as const)("a forge whose remote name holds a slash still counts (fetched by %s)", async (how) => {
    const { f, tip } = ahead(how, true, "team/origin")
    expect(f.git("rev-parse", "refs/remotes/team/origin/master")).toBe(tip)
    const b = await base(f)
    expect(b.tip).toBe(tip)
    expect(b.remote).toBe("team/origin")
  })

  test("a saved remote whose name holds a slash names the base through its HEAD", async () => {
    const f = fixture(forgedAs("team/origin"))
    const path = bare(f, "team-origin")
    Bun.spawnSync(["git", "push", "-q", path, "master"], { cwd: f.dir })
    f.git("config", "--local", "atelier.forge", "team/origin")
    f.git("remote", "add", "team/origin", path)
    f.git("fetch", "-q", "team/origin")
    f.git("remote", "set-head", "team/origin", "master")
    f.git("checkout", "-q", "-b", "t-a1")
    const b = await base(f)
    expect(b.branch).toBe("master")
    expect(b.namedBy).toBe("forge")
  })

  test("a remote's branch whose name ends in the base's is not taken for another remote's copy", async () => {
    const { f, path } = ahead("remote")
    const local = f.git("rev-parse", "master")
    f.git("checkout", "-q", "-b", "feature/master")
    f.write("atelier.ts", "export default {\n")
    const stray = f.commit("A feature branch with an atelier.ts that does not parse")
    Bun.spawnSync(["git", "push", "-q", path, "feature/master"], { cwd: f.dir })
    f.git("fetch", "-q", "origin")
    f.git("checkout", "-q", "master")
    expect(f.git("rev-parse", "refs/remotes/origin/feature/master")).toBe(stray)
    const b = await base(f)
    expect(b.tip).not.toBe(stray)
    expect(b.tip).not.toBe(local)
  })

  test.each(["saved as origin", "saved as origin, its feature/HEAD symbolic", "fetched into up, a name that is neither saved nor the forge, with symbolic defaults"])("refs under a remote that name HEAD and the base's name invent no remote and leave the base as it is (%s)", async (how) => {
    const remote = how.startsWith("saved") ? "origin" : "up"
    const f = fixture()
    const master = f.git("rev-parse", "master")
    const path = bare(f)
    f.git("checkout", "-q", "-b", "feature/master")
    f.write("atelier.ts", projectText({ slug: "other", ...forgedAs(`${remote}/feature`) }))
    f.item("t-z9")
    f.commit("A feature branch that would be the base")
    f.git("branch", "feature/HEAD")
    f.git("checkout", "-q", "master")
    Bun.spawnSync(["git", "push", "-q", path, "master", "feature/master", "feature/HEAD"], { cwd: f.dir })
    f.git("branch", "-q", "-D", "feature/master", "feature/HEAD")
    if (remote === "origin") {
      f.git("remote", "add", "origin", path)
      f.git("fetch", "-q", "origin")
      if (how.includes("symbolic")) {
        f.git("update-ref", "-d", "refs/remotes/origin/feature/HEAD")
        f.git("symbolic-ref", "refs/remotes/origin/feature/HEAD", "refs/remotes/origin/feature/master")
      }
    } else {
      f.git("fetch", "-q", path, "+refs/heads/*:refs/remotes/up/*")
      f.git("symbolic-ref", "refs/remotes/up/HEAD", "refs/remotes/up/master")
      // Round 3's case (3-nfi6.2): a symbolic default nested under it named a remote up/feature.
      f.git("update-ref", "-d", "refs/remotes/up/feature/HEAD")
      f.git("symbolic-ref", "refs/remotes/up/feature/HEAD", "refs/remotes/up/feature/master")
    }
    expect(f.git("for-each-ref", "--format=%(refname)", `refs/remotes/${remote}/feature/`)).toContain(`refs/remotes/${remote}/feature/HEAD`)
    const v = await open(f)
    expect(v.baseTip).toBe(master)
    expect(v.config.slug).toBe("t")
    expect(v.items.some((i) => i.id === "t-z9" && i.base)).toBe(false)
  })

  test("a newer base fetched into a name that is neither saved nor the forge is ignored, as the contract states", async () => {
    const f = fixture(FORGED)
    const path = bare(f)
    const local = f.git("rev-parse", "master")
    f.item("t-b2")
    const tip = f.commit("Newer elsewhere")
    Bun.spawnSync(["git", "push", "-q", path, "master"], { cwd: f.dir })
    f.git("reset", "-q", "--hard", local)
    f.git("fetch", "-q", path, "refs/heads/master:refs/remotes/mirror/master")
    expect(f.git("rev-parse", "refs/remotes/mirror/master")).toBe(tip)
    const b = await base(f)
    expect(b.tip).toBe(local)
  })

  test("a local base from before the forge was adopted cannot hide the forge's tip", async () => {
    const { f, tip } = ahead("direct", false)
    expect(f.git("show", "master:atelier.ts")).not.toContain("forge")
    expect((await open(f)).baseTip).toBe(tip)
  })

  test("a local base strictly ahead of the forge's is used", async () => {
    const { f } = ahead("remote")
    f.git("merge", "-q", "--ff-only", "origin/master")
    f.item("t-c3")
    const mine = f.commit("Ahead locally")
    expect((await open(f)).baseTip).toBe(mine)
  })
})

describe("what cannot be read is refused, never taken for absent", () => {
  test("a fetched base tip whose commit cannot be read refuses the repository", async () => {
    const f = fixture(FORGED)
    const path = bare(f)
    const local = f.git("rev-parse", "master")
    f.item("t-b2")
    const tip = f.commit("Newer on the forge")
    Bun.spawnSync(["git", "push", "-q", path, "master"], { cwd: f.dir })
    f.git("reset", "-q", "--hard", local)
    f.git("reflog", "expire", "--expire=now", "--all")
    f.git("fetch", "-q", path, "refs/heads/master:refs/remotes/origin/master")
    lose(f, tip)
    expect(f.git("rev-parse", "refs/remotes/origin/master")).toBe(tip)
    expect(await refusal(f)).toContain(`refs/remotes/origin/master points at ${tip}, which this clone cannot read as a commit`)
  })

  test("a tracking ref with malformed contents refuses the repository, naming it", async () => {
    const { f } = ahead("remote")
    f.write(".git/refs/remotes/origin/master", "not a commit\n")
    expect(await refusal(f)).toContain("refs/remotes/origin/master")
  })

  test("a tracking ref that points at a ref that does not exist refuses the repository, naming it", async () => {
    const { f } = ahead("remote")
    rmSync(join(f.dir, ".git/refs/remotes/origin/master"))
    f.git("symbolic-ref", "refs/remotes/origin/master", "refs/remotes/origin/gone")
    expect(await refusal(f)).toContain("refs/remotes/origin/master is a symbolic ref to refs/remotes/origin/gone, which does not exist")
  })

  test("a tracking ref in a cycle of symbolic refs refuses the repository, naming it", async () => {
    const { f } = ahead("remote")
    rmSync(join(f.dir, ".git/refs/remotes/origin/master"))
    f.git("symbolic-ref", "refs/remotes/origin/master", "refs/remotes/origin/loop")
    f.git("symbolic-ref", "refs/remotes/origin/loop", "refs/remotes/origin/master")
    expect(await refusal(f)).toContain("refs/remotes/origin/master is a symbolic ref to refs/remotes/origin/loop, which Git cannot resolve")
  })

  test("a remote-tracking copy that does not exist is simply absent", async () => {
    const f = fixture(FORGED)
    expect((await base(f)).tip).toBe(f.git("rev-parse", "master"))
  })

  test("a base's atelier.ts the tree lists but Git cannot read refuses the repository", async () => {
    const f = fixture()
    f.git("checkout", "-q", "-b", "t-a1")
    f.write("atelier.ts", f.config + "// a readable copy on the branch\n")
    f.commit("Branch copy")
    lose(f, f.git("rev-parse", "master:atelier.ts"))
    expect(await refusal(f)).toContain("atelier.ts at")
    expect(await refusal(f)).toContain("cannot be read")
  })

  test("an unreadable atelier.ts on the forge's copy is refused, not passed over for the local one", async () => {
    const f = fixture(FORGED)
    const path = bare(f)
    f.write("atelier.ts", f.config + "// changed\n")
    f.commit("Change the configuration")
    Bun.spawnSync(["git", "push", "-q", path, "master"], { cwd: f.dir })
    f.git("fetch", "-q", path, "refs/heads/master:refs/remotes/origin/master")
    const blob = f.git("rev-parse", "master:atelier.ts")
    f.git("reset", "-q", "--hard", "HEAD~1")
    f.git("reflog", "expire", "--expire=now", "--all")
    lose(f, blob)
    expect(await refusal(f)).toContain("cannot be read")
  })
})
