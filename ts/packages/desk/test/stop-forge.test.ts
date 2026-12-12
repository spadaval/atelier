// The stop through to the forge (atelier-femt): `POST /api/action` with
// delivery's forge writes on a controlled forge (`FakeGitHub`, a `gh`
// transport over a local bare repository reached as
// https://github.com/t/t.git through `insteadOf`). Nothing here reaches
// GitHub. Each case reads the remote branch and the pull request after the
// request, and each refusal checks that the forge and the served repository
// are as they were.
import { afterEach, describe, expect, test } from "bun:test"
import type { GhTransport } from "@atelier/core"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { Fixture } from "../../core/test/fixture.ts"
import { FakeGitHub } from "../../delivery/test/fake-forge.ts"
import { parseConfig } from "../src/config.ts"
import { type Forge, GitHubForge, PushRefused, forgeWrites } from "../src/forge.ts"
import { APP_HEADER, Desk } from "../src/server.ts"
import { ghCloseCommand } from "../src/act.ts"

// Every GitHub URL a Git command here might reach goes nowhere, unless a
// repository's own longer `insteadOf` sends it to its bare remote.
process.env.GIT_CONFIG_COUNT = "1"
process.env.GIT_CONFIG_KEY_0 = "url./nonexistent/github/.insteadOf"
process.env.GIT_CONFIG_VALUE_0 = "https://github.com/"

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const c of cleanup.splice(0)) c()
})

function sh(dir: string, ...args: string[]): string {
  const p = Bun.spawnSync(["git", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" })
  if (!p.success) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`)
  return p.stdout.toString().trim()
}

function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const PLAN = "## Why\n\nBecause.\n\n## Outcome\n\nDone.\n\n## Success criteria\n\nIt works.\n\n## Scope\n\nSmall.\n\n## Authority\n\nThe lead.\n"

/** A served repository on a controlled GitHub, with agreed mission t-m1 and proposed plan t-p9, whose pull request #1 is open. */
function served() {
  const f = Fixture.withOrigin()
  cleanup.push(() => f.dispose())
  const gh = new FakeGitHub(f.dir + "-origin.git")
  f.git("remote", "set-url", "origin", gh.url)
  f.git("config", `url.${gh.bare}.insteadOf`, gh.url)
  f.mission("t-m1", { lead: "lead", body: PLAN }).commit("Plan t-m1")
  f.git("push", "-q", "origin", "master")
  const plan = f.onBranch("t-p9", (x) => {
    x.mission("t-p9", { body: PLAN })
  })
  f.git("push", "-q", "origin", "t-p9")
  f.git("fetch", "-q", "origin")
  gh.open("t-p9")
  return { f, gh, bare: gh.bare, plan, repo: basename(f.dir) }
}

/** Another clone of the forge. */
function elsewhere(bare: string): string {
  const dir = temp("stop-elsewhere-")
  sh(dir, "clone", "-q", bare, ".")
  sh(dir, "config", "user.name", "Other")
  sh(dir, "config", "user.email", "other@atelier.invalid")
  sh(dir, "config", "commit.gpgsign", "false")
  return dir
}

/** `transport` with `gh pr close` failing while `broken.close` is set. */
function breakable(transport: GhTransport, broken: { close: boolean }): GhTransport {
  return async (argv, o) => (broken.close && argv[0] === "pr" && argv[1] === "close" ? { code: 1, stdout: "", stderr: "HTTP 502: Bad Gateway" } : transport(argv, o))
}

/** A Desk serving `dir`, reading and writing the forge through `gh`'s transport, as `main.ts` wires the real one. */
function desk(dir: string, gh: FakeGitHub, o: { transport?: GhTransport; beforeWrite?: (clone: string) => Promise<void> } = {}) {
  const forge = new GitHubForge(o.transport ?? gh.transport)
  // The fake answers `gh pr list` from its pull requests, newest first, as GitHub does.
  const list = async (_dir: string, state: "all" | "open") =>
    gh.pulls
      .filter((p) => state === "all" || p.state === "OPEN")
      .reverse()
      .map((p) => ({ number: p.number, url: `https://github.com/t/t/pull/${p.number}`, state: p.state, headRefName: p.head }))
  const desked: Forge = { listPullRequests: list, checks: async () => [], writes: forgeWrites(forge) }
  const state = temp("stop-state-")
  return new Desk(parseConfig({ caller: "ada", repos: [dir], fetch_seconds: 0, state }, "/nowhere/desk.toml"), {
    forge: desked,
    builtFrom: "test",
    ...(o.beforeWrite ? { beforeWrite: o.beforeWrite } : {}),
  })
}

async function stop(d: Desk, repo: string, id: string, reason: string) {
  const r = await d.handle(
    new Request("http://localhost/api/action", {
      method: "POST",
      headers: { host: "localhost:3780", [APP_HEADER]: "1", "content-type": "application/json" },
      body: JSON.stringify({ action: "stop", repo, id, reason }),
    }),
  )
  return { status: r.status, body: (await r.json()) as any }
}

async function page(d: Desk, repo: string, id: string): Promise<any> {
  return (await d.handle(new Request(`http://localhost/api/repos/${repo}/missions/${id}`, { headers: { host: "localhost:3780" } }))).json()
}

/** The forge's refs, its pull requests, and the served repository's refs and checkout. */
function snapshot(f: Fixture, gh: FakeGitHub): string {
  return [sh(gh.bare, "for-each-ref"), JSON.stringify(gh.pulls), f.git("for-each-ref"), f.git("rev-parse", "HEAD"), f.git("status", "--porcelain", "--untracked-files=all")].join("\n--\n")
}

const missionOn = (bare: string, branch: string, id: string) => sh(bare, "show", `${branch}:.atelier/missions/${id}/mission.md`)
const COMMENT = "Stopped from the Desk by ada: Not now."

describe("a stop reaches the forge", () => {
  test("from the request to the remote branch and the closed pull request, and the page shows it stopped once a list read with the drop fetched says closed", async () => {
    const { f, gh, bare, plan, repo } = served()
    const d = desk(f.dir, gh)
    const p0 = await page(d, repo, "t-p9")
    expect(p0.mission.state).toBe("proposed")
    expect(p0.can_stop).toBe(true)

    const r = await stop(d, repo, "t-p9", "Not now.")
    expect(r.status).toBe(200)
    expect(r.body.result).toBe("done")
    expect(r.body.text).toContain("Pushed t-p9 to origin and closed its pull request #1. The plan is stopped.")
    const tip = sh(bare, "rev-parse", "t-p9")
    expect(r.body.commit).toBe(tip)
    expect(sh(bare, "rev-parse", "t-p9^")).toBe(plan)
    expect(missionOn(bare, "t-p9", "t-p9")).toContain("Dropped: Not now.")
    expect(gh.pulls[0]).toMatchObject({ number: 1, head: "t-p9", state: "CLOSED", comments: [COMMENT] })
    // The close named the pull request by number on the repository the remote's URL names.
    expect(gh.calls.find((c) => c[0] === "pr" && c[1] === "close")).toEqual(["pr", "close", "1", "--repo", "github.com/t/t", "--comment", COMMENT])
    // The action's own fetch read the list with the drop fetched.
    expect((await page(d, repo, "t-p9")).mission.state).toBe("stopped")
    expect(sh(bare, "rev-parse", "master")).toBe(f.git("rev-parse", "refs/remotes/origin/master"))
  })

  test("a gh failure leaves the drop pushed and the page pending, names the command that finishes it, and the stop sent again finishes it", async () => {
    const { f, gh, bare, repo } = served()
    const broken = { close: true }
    const d = desk(f.dir, gh, { transport: breakable(gh.transport, broken) })
    const r = await stop(d, repo, "t-p9", "Not now.")
    expect(r.status).toBe(200)
    expect(r.body.result).toBe("done")
    expect(r.body.text).toContain("its pull request was not closed: could not close pull request #1: HTTP 502: Bad Gateway")
    expect(r.body.text).toContain(ghCloseCommand("t-p9", COMMENT))
    const tip = sh(bare, "rev-parse", "t-p9")
    expect(missionOn(bare, "t-p9", "t-p9")).toContain("status: dropped")
    expect(gh.pulls[0]!.state).toBe("OPEN")
    // The drop is fetched and the list says open: pending, with nothing kept of what the stop meant to do.
    const pending = await page(d, repo, "t-p9")
    expect(pending.mission.state).toBe("stop_pending")

    // Closed by hand on the forge: still pending until a list is read with the drop fetched.
    gh.pulls[0]!.state = "CLOSED"
    expect((await page(d, repo, "t-p9")).mission.state).toBe("stop_pending")
    gh.pulls[0]!.state = "OPEN"

    // The stop sent again reads Git and the forge, finds the drop there, and closes the pull request.
    broken.close = false
    const again = await stop(d, repo, "t-p9", "Not now.")
    expect(again.status).toBe(200)
    expect(again.body.result).toBe("done")
    expect(again.body.text).toContain("Closed its pull request #1. The plan is stopped.")
    expect(sh(bare, "rev-parse", "t-p9")).toBe(tip)
    expect(gh.pulls[0]).toMatchObject({ state: "CLOSED", comments: [COMMENT] })
    expect((await page(d, repo, "t-p9")).mission.state).toBe("stopped")

    // Once more: nothing is left to do, so it is refused and nothing changes.
    const before = snapshot(f, gh)
    const third = await stop(d, repo, "t-p9", "Not now.")
    expect(third.body.result).toBe("refused")
    expect(third.body.text).toContain("is stopped already")
    expect(snapshot(f, gh)).toBe(before)
  })

  test("a stop sent again while the gh failure lasts is refused with the command, and changes nothing", async () => {
    const { f, gh, repo } = served()
    const broken = { close: true }
    const d = desk(f.dir, gh, { transport: breakable(gh.transport, broken) })
    expect((await stop(d, repo, "t-p9", "Not now.")).body.result).toBe("done")
    const before = snapshot(f, gh)
    const again = await stop(d, repo, "t-p9", "Not now.")
    expect(again.body.result).toBe("refused")
    expect(again.body.text).toContain("its pull request was not closed")
    expect(again.body.next).toContain(ghCloseCommand("t-p9", COMMENT))
    expect(snapshot(f, gh)).toBe(before)
  })

  test("a branch with no pull request is stopped once pushed", async () => {
    const { f, gh, bare, plan, repo } = served()
    gh.pulls[0]!.state = "CLOSED"
    const d = desk(f.dir, gh)
    const r = await stop(d, repo, "t-p9", "Not now.")
    expect(r.body.result).toBe("done")
    expect(r.body.text).toContain("Pushed t-p9 to origin. It has no open pull request. The plan is stopped.")
    expect(sh(bare, "rev-parse", "t-p9^")).toBe(plan)
    expect(gh.calls.some((c) => c[0] === "pr" && c[1] === "close")).toBe(false)
    expect((await page(d, repo, "t-p9")).mission.state).toBe("stopped")
  })

  test("a push the remote refuses publishes nothing, closes nothing, and is answered 500 naming the refusal", async () => {
    const { f, gh, bare, repo } = served()
    writeFileSync(join(bare, "hooks", "pre-receive"), "#!/bin/sh\necho 'protected by policy' >&2\nexit 1\n", { mode: 0o755 })
    const d = desk(f.dir, gh)
    const before = snapshot(f, gh)
    const r = await stop(d, repo, "t-p9", "Not now.")
    expect(r.status).toBe(500)
    expect(r.body.error).toContain("was not pushed, so nothing is published")
    expect(r.body.error).toContain("protected by policy")
    expect(snapshot(f, gh)).toBe(before)
  })

  test("a plan's branch moved back on the forge after the Desk read it loses the lease, though the push would be a fast-forward", async () => {
    const { f, gh, bare, plan, repo } = served()
    const other = elsewhere(bare)
    sh(other, "checkout", "-q", "t-p9")
    const d = desk(f.dir, gh, {
      beforeWrite: async () => {
        // Rewound on the forge after the Desk's clone fetched it.
        sh(other, "push", "-q", "--force", "origin", `${plan}^:refs/heads/t-p9`)
      },
    })
    const r = await stop(d, repo, "t-p9", "Not now.")
    expect(r.status).toBe(500)
    expect(r.body.error).toContain("is no longer at")
    expect(sh(bare, "rev-parse", "t-p9")).toBe(sh(bare, "rev-parse", `${plan}^`))
    expect(gh.pulls[0]!.state).toBe("OPEN")
  })

  test("an agreed mission's backlog branch made on the forge after the Desk read it loses the lease, though the push would be a fast-forward", async () => {
    const { f, gh, bare, repo } = served()
    const base = sh(bare, "rev-parse", "master")
    const d = desk(f.dir, gh, {
      beforeWrite: async () => {
        sh(bare, "update-ref", "refs/heads/backlog/drop-t-m1", base)
      },
    })
    const r = await stop(d, repo, "t-m1", "Superseded.")
    expect(r.status).toBe(500)
    expect(r.body.error).toContain("appeared on origin after the Desk read it")
    expect(sh(bare, "rev-parse", "backlog/drop-t-m1")).toBe(base)
  })

  test("a plan that merged on the forge after the Desk read it: with its branch deleted the push loses its lease, and with it kept the push is said to wait on the branch", async () => {
    for (const deleted of [true, false]) {
      const { f, gh, bare, repo } = served()
      const d = desk(f.dir, gh, {
        beforeWrite: async () => {
          // The plan's pull request merges on the forge, as `atelier merge` has it do.
          gh.mergeNow(gh.pulls[0]!, "Merge t-p9")
          if (deleted) sh(bare, "update-ref", "-d", "refs/heads/t-p9")
        },
      })
      const r = await stop(d, repo, "t-p9", "Too late?")
      expect(r.status).toBe(500)
      expect(r.body.error).toContain("merged on origin")
      expect(gh.pulls[0]!.state).toBe("MERGED")
      expect(gh.calls.some((c) => c[0] === "pr" && c[1] === "close")).toBe(false)
      if (deleted) expect(Bun.spawnSync(["git", "rev-parse", "--verify", "--quiet", "refs/heads/t-p9"], { cwd: bare }).success).toBe(false)
      else expect(missionOn(bare, "t-p9", "t-p9")).toContain("status: dropped")
    }
  })

  test("a stop sent again when the forge no longer holds the drop is refused, and changes nothing", async () => {
    const { f, gh, bare, plan, repo } = served()
    const broken = { close: true }
    const d = desk(f.dir, gh, { transport: breakable(gh.transport, broken) })
    expect((await stop(d, repo, "t-p9", "Not now.")).body.result).toBe("done")
    broken.close = false
    // Someone puts the plan back on the forge; the served repository still reads the drop.
    const other = elsewhere(bare)
    sh(other, "push", "-q", "--force", "origin", `${plan}:refs/heads/t-p9`)
    const before = snapshot(f, gh)
    const r = await stop(d, repo, "t-p9", "Not now.")
    expect(r.body.result).toBe("refused")
    expect(r.body.text).toContain("is not dropped on t-p9 as origin has it now")
    expect(gh.pulls[0]!.state).toBe("OPEN")
    expect(snapshot(f, gh)).toBe(before)
  })
})

describe("delivery's forge writes", () => {
  test("a push of a commit that does not descend from the leased tip is refused before Git is asked, and the remote is unchanged", async () => {
    const { f, gh, bare, plan } = served()
    const clone = elsewhere(bare)
    sh(clone, "checkout", "-q", "-b", "side", `${plan}^`)
    writeFileSync(join(clone, "side.txt"), "side\n")
    sh(clone, "add", "side.txt")
    sh(clone, "commit", "-qm", "Side")
    const side = sh(clone, "rev-parse", "HEAD")
    const before = snapshot(f, gh)
    const w = forgeWrites(new GitHubForge(gh.transport))
    const refused = await w.push(clone, "origin", "t-p9", plan, side).then(
      () => null,
      (e) => e,
    )
    expect(refused).toBeInstanceOf(PushRefused)
    expect(String(refused.message)).toContain("does not descend from")
    expect(snapshot(f, gh)).toBe(before)
  })

  test("the push runs unattended: no terminal prompt, SSH in batch mode unless the environment names its own", async () => {
    const { bare, plan } = served()
    const clone = elsewhere(bare)
    const dumped = join(temp("stop-env-"), "env")
    const helper = join(temp("stop-helper-"), "remote")
    // A remote whose transport is this script: it records the push's environment and refuses.
    writeFileSync(helper, `#!/bin/sh\nenv > '${dumped}'\nexit 1\n`, { mode: 0o755 })
    sh(clone, "config", "protocol.ext.allow", "always")
    sh(clone, "remote", "add", "recorded", `ext::${helper}`)
    const w = forgeWrites(new GitHubForge(async () => ({ code: 1, stdout: "", stderr: "unused" })))
    const own = process.env.GIT_SSH_COMMAND
    try {
      for (const given of [undefined, "ssh -i key"]) {
        if (given === undefined) delete process.env.GIT_SSH_COMMAND
        else process.env.GIT_SSH_COMMAND = given
        expect(await w.push(clone, "recorded", "t-p9", null, plan).then(() => null, (e) => e)).toBeInstanceOf(PushRefused)
        const env = readFileSync(dumped, "utf8").split("\n")
        expect(env).toContain("GIT_TERMINAL_PROMPT=0")
        expect(env).toContain(`GIT_SSH_COMMAND=${given ?? "ssh -o BatchMode=yes"}`)
      }
    } finally {
      if (own === undefined) delete process.env.GIT_SSH_COMMAND
      else process.env.GIT_SSH_COMMAND = own
    }
  })
})

describe("the command that finishes a stop", () => {
  test("passes the comment through a shell literally: dollars, quotes, backslashes and a tab", async () => {
    const { f, gh, repo } = served()
    const reason = `Keep $HOME and $(echo no) "double" 'single' back\\slash\ttab.`
    const comment = `Stopped from the Desk by ada: ${reason}`
    const d = desk(f.dir, gh, { transport: breakable(gh.transport, { close: true }) })
    const r = await stop(d, repo, "t-p9", reason)
    expect(r.body.result).toBe("done")
    const command = ghCloseCommand("t-p9", comment)
    expect(r.body.text).toContain(command)
    // Run as a shell would, with a `gh` that records its arguments.
    const bin = temp("stop-gh-")
    const args = join(bin, "args")
    writeFileSync(join(bin, "gh"), `#!/bin/sh\nprintf '%s\\0' "$@" > '${args}'\n`, { mode: 0o755 })
    const p = Bun.spawnSync(["sh", "-c", command], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: "/expanded" } })
    expect(p.exitCode).toBe(0)
    expect(readFileSync(args, "utf8").split("\0").slice(0, -1)).toEqual(["pr", "close", "t-p9", "--comment", comment])
  })
})
