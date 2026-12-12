// The cutover rehearsal (atelier-k2if): install the Bun `atelier` and
// `atelier-desk` into a temporary prefix with scripts/install.ts, then use
// only those executables, under a PATH that holds no Rust toolchain, no Rust
// `atelier` and no Bun, on disposable repositories:
//
//   1. a clean install, and nothing Rust or Bun on the PATH it runs under;
//   2. a new project: `setup` (Git hooks, Claude's and Codex's session hooks),
//      the session hooks run as the harness runs them, the pre-commit hook
//      refusing a broken record;
//   3. a mission from plan to close under the default workflow: two plan
//      reviews (one asks for a change), the human's go-ahead, the plan's
//      merge, the lead, an item sent back and approved in round 2 and merged,
//      the mission's Result and close;
//   4. a standalone item that switches the project to the bundled `latest`
//      workflow with a project extension; a second, approved without what
//      the extension asks for, whose validation is refused while the clone
//      has not trusted it and whose merge is refused once it has; a third,
//      approved with it, merged; Pi's extension reading `status --json`
//      meanwhile;
//   5. the Desk service serving the project, and the human's answer to a
//      needs-human question through `POST /api/action`;
//   6. a copy of a real repository's history (this one by default) read by
//      `check`, `list` and `status` without a ref or file changing;
//   7. rollback, for each Rust `atelier` named with --rust: the install
//      removed; 0.12.0 or later reads every record the Bun tool wrote, its
//      `check` passes and the Git hooks `setup` installed run it; an older
//      one must refuse only the items' `## Ready for review` checklists,
//      which it cannot read, and the step says so.
//
// Every repository is under one temporary directory, removed at the end
// unless --keep. The forge is the end-to-end test's `gh` over a local bare
// repository (packages/cli/test/fake-gh.ts): nothing reaches the network,
// and the stand-in `gh` runs on this Bun by its absolute path. Pi's
// extension runs on the first `node` on the caller's PATH, which must run
// TypeScript (22.18 or later, built with it).
//
//   bun scripts/rehearse.ts [--installed <prefix>] [--rust <atelier>]... [--history <repo>] [--keep]
//
// From ts/. Exits 0 when every step passed; each step prints `ok - ...`.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { loadState, restore, saveState } from "../packages/cli/test/fake-gh.ts"

const { values: opts } = parseArgs({
  args: Bun.argv.slice(2),
  options: { installed: { type: "string" }, rust: { type: "string", multiple: true }, history: { type: "string" }, keep: { type: "boolean" } },
})

const TS = join(import.meta.dir, "..")
const REPO_ROOT = join(TS, "..")
const root = mkdtempSync(join(tmpdir(), "atelier-rehearsal-"))
const evidence: Record<string, unknown> = {}
let failed = false

function ok(step: string, detail = "") {
  console.log(`ok - ${step}${detail ? `: ${detail}` : ""}`)
}

class StepFailed extends Error {}
function expect(cond: unknown, what: string, got?: unknown): asserts cond {
  if (!cond) throw new StepFailed(`${what}${got === undefined ? "" : `\n--- got ---\n${typeof got === "string" ? got : JSON.stringify(got, null, 1)}`}`)
}

// ---- 1. Install, and the PATH the tool runs under.

const prefix = opts.installed ? resolve(opts.installed) : join(root, "prefix")
if (!opts.installed) {
  const t = Date.now()
  const p = Bun.spawnSync([process.execPath, "scripts/install.ts", "--prefix", prefix], { cwd: TS, stdout: "pipe", stderr: "pipe" })
  if (p.exitCode !== 0) {
    console.error(p.stderr.toString())
    throw new StepFailed("scripts/install.ts failed")
  }
  evidence.install = { seconds: Math.round((Date.now() - t) / 1000), printed: p.stdout.toString().trim() }
}
const BIN = join(prefix, "bin")
const home = join(root, "home")
const stubs = join(root, "stubs")
mkdirSync(home, { recursive: true })
mkdirSync(stubs, { recursive: true })
writeFileSync(join(home, ".gitconfig"), "[user]\n\tname = Rehearsal\n\temail = rehearsal@atelier.invalid\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = master\n")
const GH = join(stubs, "gh")
writeFileSync(GH, `#!/bin/sh\nexec "${process.execPath}" "${join(TS, "packages/cli/test/fake-gh.ts")}" "$@"\n`)
chmodSync(GH, 0o755)
const SYSTEM_PATH = "/usr/bin:/bin"
const PATH = `${BIN}:${stubs}:${SYSTEM_PATH}`
const ghState = join(root, "gh-state.json")

/** The environment every command runs in: no inherited PATH, HOME or Git configuration. */
function env(thread: string, path = PATH, extra: Record<string, string> = {}): Record<string, string> {
  return {
    PATH: path,
    HOME: home,
    TMPDIR: tmpdir(),
    LANG: "C.UTF-8",
    GIT_CONFIG_NOSYSTEM: "1",
    FAKE_GH_STATE: ghState,
    T3CODE_THREAD_ID: thread,
    ...extra,
  }
}

interface Ran {
  code: number
  out: string
  err: string
}
function sh(cwd: string, args: string[], e: Record<string, string> = env("rehearsal")): Ran {
  const p = Bun.spawnSync(args, { cwd, env: e, stdout: "pipe", stderr: "pipe" })
  return { code: p.exitCode ?? -1, out: p.stdout.toString(), err: p.stderr.toString() }
}
function git(cwd: string, ...args: string[]): string {
  const r = sh(cwd, ["git", ...args])
  expect(r.code === 0, `git ${args.join(" ")} in ${cwd} failed`, r.err)
  return r.out.trim()
}
/** The installed `atelier`, found on PATH as a hook would find it, as `thread`. */
function at(cwd: string, thread: string, ...args: string[]): Ran {
  return sh(cwd, ["atelier", ...args], env(thread))
}
function atOk(cwd: string, thread: string, ...args: string[]): string {
  const r = at(cwd, thread, ...args)
  expect(r.code === 0, `atelier ${args.join(" ")} as ${thread} exited ${r.code}`, r.out + r.err)
  return r.out
}
const json = (s: string) => JSON.parse(s)

function step(name: string, body: () => void | Promise<void>) {
  return async () => {
    if (failed) return
    try {
      await body()
    } catch (e) {
      failed = true
      console.log(`not ok - ${name}\n${e instanceof Error ? e.message : String(e)}`)
    }
  }
}

const PLANNER = "planner-thread"
const PLAN_REVIEWER_1 = "plan-reviewer-1"
const PLAN_REVIEWER_2 = "plan-reviewer-2"
const HUMAN = "human"
const LEAD = "lead-thread"
const IMPL = "implementer-thread"
const REVIEWER = "item-reviewer"
const REVIEWER2 = "item-reviewer-2"
// The controlled forge answers as GitHub's t/t (packages/delivery/test/fake-forge.ts).
const URL = "https://github.com/t/t.git"
const repo = join(root, "demo")
const bare = join(root, "demo-origin.git")
const PLAN = `
## Why

The human asked for X on 2026-12-12.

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
const summary = "## Summary\n\nI read the change and ran its tests.\n"

function withBody(text: string, body: string) {
  const end = text.indexOf("\n---\n", 4)
  return text.slice(0, end + 5) + "\n" + body
}
function writeBody(wt: string, path: string, body: string) {
  writeFileSync(join(wt, path), withBody(readFileSync(join(wt, path), "utf8"), body))
}
let n = 0
function detached(at: string): string {
  const wt = join(root, `wt-${++n}`)
  git(repo, "worktree", "add", "-q", "--detach", wt, at)
  return wt
}
function reviewFile(kind: "items" | "missions", id: string, branch: string, round: number): string {
  return git(repo, "log", "-1", "--format=", "--name-only", "--diff-filter=A", branch, "--", `.atelier/${kind}/${id}/reviews/`)
    .split("\n")
    .find((p) => p.includes(`/reviews/${round}-`))!
}
/** Opens a review as `who` in a fresh detached checkout of `branch`, writes `body`, and gives `verdict`; returns the checkout and review path. */
function reviewAs(who: string, kind: "items" | "missions", id: string, branch: string, round: number, body: string, verdict?: string) {
  const wt = detached(branch)
  atOk(wt, who, "review", id)
  const r = reviewFile(kind, id, branch, round)
  writeFileSync(join(wt, r), withBody(git(repo, "show", `${branch}:${r}`) + "\n", body))
  if (verdict) atOk(wt, who, "verdict", verdict, id)
  return { wt, path: r }
}
const findingOf = (path: string) => path.replace(/^.*\/reviews\//, "").replace(/\.md$/, "") + ".1"
function ci(branch: string) {
  const s = loadState(ghState)
  const fake = restore(s)
  fake.run(branch, git(repo, "rev-parse", branch), "completed", "success")
  saveState(ghState, { ...s, runs: fake.runs })
}
const forgeTip = () => git(bare, "rev-parse", "master")
const onForge = (path: string) => git(bare, "show", `master:${path}`)

const steps = [
  step("install and PATH", () => {
    const where = sh(root, ["sh", "-c", "command -v atelier; command -v atelier-desk; for t in cargo rustc rustup bun; do command -v $t && echo \"found $t\"; done; true"])
    expect(where.out.trim() === `${join(BIN, "atelier")}\n${join(BIN, "atelier-desk")}`, "the PATH finds the installed executables and nothing Rust or Bun", where.out)
    const version = atOk(root, "rehearsal", "--version").trim()
    evidence.version = version
    evidence.path = "<prefix>/bin:<stub gh>:" + SYSTEM_PATH
    ok("install and PATH", `${version}; cargo, rustc, rustup and bun are not on the PATH`)
  }),

  step("setup a new project", () => {
    mkdirSync(repo)
    git(repo, "init", "-q", "-b", "master")
    writeFileSync(join(repo, "README.md"), "Demo\n")
    mkdirSync(join(repo, ".atelier"))
    // The merge check has only `run`, which every Rust release reads: 0.10.0 refuses `name`, `cwd` and `paths`.
    writeFileSync(
      join(repo, ".atelier/config.toml"),
      `schema_version = 3\nslug = "demo"\nbase_branch = "master"\n\n[[merge_check]]\nrun = "test ! -e broken.txt"\n\n[forge]\nprovider = "github"\nremote = "origin"\nci_workflow = "ci.yml"\n`,
    )
    atOk(repo, "rehearsal", "setup", "claude")
    atOk(repo, "rehearsal", "setup", "codex")
    git(repo, "add", "-A")
    git(repo, "commit", "-qm", "Set up Atelier")
    git(root, "init", "-q", "--bare", "-b", "master", bare)
    git(repo, "remote", "add", "origin", URL)
    git(repo, "config", `url.${bare}.insteadOf`, URL)
    git(repo, "push", "-q", "origin", "master")
    git(repo, "fetch", "-q", "origin")
    git(repo, "remote", "set-head", "origin", "master")
    saveState(ghState, { bare, pulls: [], runs: [], calls: [], holdup: null, queued: false, signedOut: false, hangAfterMerge: false })
    const hooks = atOk(repo, "rehearsal", "setup")
    const gitDir = git(repo, "rev-parse", "--absolute-git-dir")
    for (const h of ["pre-commit", "pre-push"]) expect(readFileSync(join(gitDir, "hooks", h), "utf8").includes("atelier"), `${h} runs atelier`)
    // Session hooks, run as the harness runs them: each command through sh, in the checkout.
    const claude = json(readFileSync(join(repo, ".claude/settings.json"), "utf8"))
    const codex = json(readFileSync(join(repo, ".codex/hooks.json"), "utf8"))
    const commands: string[] = []
    for (const config of [claude, codex]) for (const groups of Object.values(config.hooks) as any[]) for (const g of groups) for (const h of g.hooks) commands.push(h.command)
    for (const c of commands) {
      const r = sh(repo, ["sh", "-c", c], env("session-thread"))
      expect(r.code === 0, `session hook \`${c}\` exited ${r.code}`, r.out + r.err)
    }
    expect(sh(repo, ["sh", "-c", commands[0]!], env("session-thread")).out.includes("You are session-thread"), "the SessionStart hook prints the orientation")
    evidence.sessionHooks = commands
    ok("setup a new project", `${hooks.trim().split("\n")[0]}; session hooks run: ${commands.join(" | ")}`)
  }),

  step("a mission from plan to close", () => {
    const base0 = forgeTip()
    const M = json(atOk(repo, PLANNER, "plan", "Ship X", "--json")).id as string
    const A = json(atOk(repo, PLANNER, "new", "Build A", "--in", M, "--branch", M, "--json")).id as string
    const wtP = join(root, "wt-plan")
    git(repo, "worktree", "add", "-q", wtP, M)
    const mpath = `.atelier/missions/${M}/mission.md`
    writeBody(wtP, mpath, PLAN)
    writeBody(wtP, `.atelier/items/${A}/item.md`, "## Goal\n\nBuild A.\n\n## Ready for review\n\n- [ ] A works.\n\n## Scope\n\nA only.\n")
    git(wtP, "commit", "-qam", "Write the plan")
    // The default workflow's guidance: the skill's roles, embedded in the executable.
    const guide = atOk(repo, PLANNER, "guide", "--json")
    evidence.defaultGuide = json(guide).workflow ?? null

    expect(at(detached(M), PLANNER, "review", M).code === 1, "a planner cannot review its own plan")
    const r1 = reviewAs(PLAN_REVIEWER_1, "missions", M, M, 1, summary + "\n## Finding 1: Scope leaves out Y\nRecommendation: fix now\n\nSay why Y is left out.\n", "changes")
    reviewAs(PLAN_REVIEWER_2, "missions", M, M, 1, summary, "approve")
    const early = at(repo, PLANNER, "merge", M, "--json")
    expect(early.code === 1 && forgeTip() === base0, "the plan's merge is refused before the answer and the go-ahead", early.out)

    git(wtP, "pull", "-q", "--ff-only", ".", M)
    writeBody(wtP, mpath, PLAN.replace("Only X.", "Only X. Y waits for a later mission."))
    git(wtP, "commit", "-qam", "Say why Y waits")
    atOk(wtP, PLANNER, "respond", findingOf(r1.path), "--fixed", "--on", M)
    const noGoAhead = json(at(repo, PLANNER, "merge", M, "--json").out)
    expect(JSON.stringify(noGoAhead.conditions).includes("no go-ahead"), "the merge waits on the human's go-ahead", noGoAhead)
    atOk(repo, HUMAN, "authorize", M, "--from", HUMAN, "--direction", "Go ahead with X.")
    expect(atOk(repo, PLANNER, "merge", M).includes("The forge merged pull request"), "the plan merges")

    expect(atOk(repo, LEAD, "publish", "lead", M).includes("The forge merged pull request"), "the lead takes the mission")
    atOk(repo, IMPL, "start", A)
    const wtI = join(root, "wt-impl")
    git(repo, "worktree", "add", "-q", wtI, A)
    const ipath = `.atelier/items/${A}/item.md`
    writeFileSync(join(wtI, "a.txt"), "A\n")
    writeBody(wtI, ipath, "## Goal\n\nBuild A.\n\n## Ready for review\n\n- [x] A works.\n\n## Scope\n\nA only.\n\n## Report\n\nA works: a.txt exists.\n")
    git(wtI, "add", "-A")
    git(wtI, "commit", "-qm", "Build A")
    atOk(wtI, IMPL, "submit")
    expect(at(detached(A), IMPL, "review", A).code === 1, "an implementer cannot review its own item")
    const rA1 = reviewAs(REVIEWER, "items", A, A, 1, summary + "\n## Finding 1: a.txt has no test\nRecommendation: fix now\n\nTest it.\n", "changes")
    git(wtI, "pull", "-q", "--ff-only", ".", A)
    expect(atOk(wtI, IMPL, "status").includes("changes requested"), "the implementer is told changes were requested")
    const before = forgeTip()
    expect(at(repo, IMPL, "merge", A).code === 1 && forgeTip() === before, "an item with changes requested does not merge")
    writeFileSync(join(wtI, "a.test"), "A has a test\n")
    git(wtI, "add", "-A")
    git(wtI, "commit", "-qm", "Test A")
    atOk(wtI, IMPL, "respond", findingOf(rA1.path), "--fixed")
    atOk(wtI, IMPL, "submit")
    reviewAs(REVIEWER2, "items", A, A, 2, summary + `\n## Finding 1: a.txt has no test\nRecommendation: fix now\nWas: ${findingOf(rA1.path)}\nNow: fixed\n`, "approve")
    ci(A)
    expect(atOk(repo, IMPL, "merge", A).includes("The forge merged pull request"), "the item merges in round 2")
    expect(onForge("a.test") === "A has a test", "the item's change is on the forge's base")

    const wtR = join(root, "wt-result")
    git(repo, "worktree", "add", "-q", "-b", "backlog/result-x", wtR, "origin/master")
    writeFileSync(join(wtR, mpath), readFileSync(join(wtR, mpath), "utf8").replace("## Result\n", "## Result\n\nX works: A landed in round 2.\n"))
    git(wtR, "commit", "-qam", "Write the Result")
    atOk(wtR, LEAD, "close", M, "--branch", "backlog/result-x")
    expect(atOk(wtR, LEAD, "publish").includes("The forge merged pull request"), "the Result and close land")
    const done = json(atOk(repo, LEAD, "show", M, "--json"))
    expect(done.mission.mission.status === "done", "the mission is done", done.mission.mission.status)
    evidence.mission = { id: M, item: A }
    ok("a mission from plan to close", `${M}: two plan reviews, go-ahead, lead, ${A} sent back and approved in round 2, Result, closed`)
  }),

  step("the latest workflow and a trusted project extension", () => {
    // A standalone item lands the policy and the extension; policy is read from the base, so it applies after this merge.
    const S1 = json(atOk(repo, IMPL, "start", "--new", "Try the latest workflow with a transcript rule", "--json")).id as string
    const wt1 = join(root, "wt-s1")
    git(repo, "worktree", "add", "-q", wt1, S1)
    writeFileSync(join(wt1, ".atelier/workflow.toml"), 'workflow = "latest"\nextension = ".atelier/extension.ts"\n')
    writeFileSync(
      join(wt1, ".atelier/extension.ts"),
      `const ext = {\n  review: (t) => ({ guidance: [\`Run src/cli.txt in a fresh checkout of \${t.id}.\`] }),\n  validate: (t) =>\n    t.verdict !== "changes" && t.paths.includes("src/cli.txt") && !t.review.includes("Transcript:")\n      ? { problems: ["A CLI approval needs a transcript of the suggested command."] }\n      : {},\n}\nexport default ext\n`,
    )
    // The pre-commit hook refuses a record that does not read.
    mkdirSync(join(wt1, ".atelier/items/demo-bad"), { recursive: true })
    writeFileSync(join(wt1, ".atelier/items/demo-bad/item.md"), "---\nschema: atelier.item\nid: demo-bad\n---\nnot a record\n")
    git(wt1, "add", "-A")
    const refused = sh(wt1, ["git", "commit", "-qm", "A broken record"])
    expect(refused.code !== 0, "the pre-commit hook refuses a broken record", refused.out + refused.err)
    git(wt1, "rm", "-q", "--cached", "-r", ".atelier/items/demo-bad")
    rmSync(join(wt1, ".atelier/items/demo-bad"), { recursive: true })
    writeBody(wt1, `.atelier/items/${S1}/item.md`, "## Goal\n\nTry latest.\n\n## Ready for review\n\n- [x] The policy names latest and the extension.\n\n## Scope\n\n.atelier/workflow.toml and .atelier/extension.ts.\n\n## Report\n\nDone.\n")
    git(wt1, "add", "-A")
    git(wt1, "commit", "-qm", "Use the latest workflow and a project extension")
    atOk(wt1, IMPL, "submit")
    reviewAs(REVIEWER, "items", S1, S1, 1, summary, "approve")
    ci(S1)
    expect(atOk(repo, IMPL, "merge", S1).includes("The forge merged pull request"), "the standalone item merges")

    const guide = json(atOk(repo, REVIEWER, "guide", "--json"))
    evidence.latestGuide = { workflow: guide.workflow, extension: guide.extension }
    expect(JSON.stringify(guide).includes("latest"), "the base's policy now selects latest", guide)
    const plain = atOk(repo, REVIEWER, "guide", "procedure/planning")
    expect(plain.length > 0, "latest serves its planning procedure")

    // A second standalone item, judged by the extension.
    const S2 = json(atOk(repo, IMPL, "start", "--new", "Add the CLI", "--json")).id as string
    const wt2 = join(root, "wt-s2")
    git(repo, "worktree", "add", "-q", wt2, S2)
    mkdirSync(join(wt2, "src"))
    writeFileSync(join(wt2, "src/cli.txt"), "echo hello\n")
    writeBody(wt2, `.atelier/items/${S2}/item.md`, "## Goal\n\nAdd the CLI.\n\n## Ready for review\n\n- [x] src/cli.txt prints hello.\n\n## Scope\n\nsrc/.\n\n## Report\n\nAdded.\n")
    git(wt2, "add", "-A")
    git(wt2, "commit", "-qm", "Add the CLI")
    atOk(wt2, IMPL, "submit")

    // Pi's extension reads the installed tool's `status --json` and finds the implementer's standing.
    // Pi runs on its own Node, which must run TypeScript (22.18 or later, built with it): the
    // first on the caller's PATH, by absolute path, so the tool's PATH stays as it is.
    const node = Bun.which("node")
    expect(node, "a Node for Pi's extension on the caller's PATH")
    const pi = sh(
      wt2,
      [node, "--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", `import { run, standingFromOrientation } from ${JSON.stringify(join(REPO_ROOT, "pi-extension/lib.ts"))}; const r = await run("atelier", ["status", "--json"], { cwd: process.cwd() }); console.log(JSON.stringify({ code: r.code, standing: standingFromOrientation(r.stdout) }))`],
      env(IMPL),
    )
    expect(pi.code === 0, `Pi's library runs on ${node}`, pi.err)
    const piOut = json(pi.out.trim().split("\n").pop()!)
    expect(piOut.code === 0 && piOut.standing?.role === "implementer" && piOut.standing?.item === S2, "Pi reads the implementer's standing from the installed atelier", piOut)
    evidence.pi = piOut

    // The reviewer's checkout is a worktree of the same clone, so trusting there trusts the clone that merges.
    const review = reviewAs(REVIEWER, "items", S2, S2, 1, summary)
    const brief = atOk(review.wt, REVIEWER, "brief", S2)
    expect(brief.includes("From the bundled latest workflow") && brief.includes("is not loaded: this clone has not trusted it"), "the brief comes from latest and says the extension is not loaded", brief)
    const untrusted = at(review.wt, REVIEWER, "validate", S2, "--verdict", "approve", "--json")
    expect(untrusted.code === 1 && untrusted.out.includes("untrusted"), "an untrusted extension refuses validation", untrusted.out + untrusted.err)
    atOk(review.wt, REVIEWER, "trust")
    const trustedBrief = atOk(review.wt, REVIEWER, "brief", S2)
    expect(trustedBrief.includes(`Run src/cli.txt in a fresh checkout of ${S2}.`), "the trusted extension adds its guidance to the brief", trustedBrief)
    // Validation reads the review as committed, never a draft: the pending review has no transcript.
    const found = at(review.wt, REVIEWER, "validate", S2, "--verdict", "approve")
    expect(found.code === 1 && found.out.includes("transcript"), "the trusted extension finds the missing transcript", found.out + found.err)
    // An approval without the transcript is recorded, but cannot merge.
    const verdict = at(review.wt, REVIEWER, "verdict", "approve", S2)
    const s2tip = forgeTip()
    let s2Merge: string
    if (verdict.code === 0) {
      ci(S2)
      const refused = at(repo, IMPL, "merge", S2)
      expect(refused.code === 1 && refused.out.includes("transcript") && forgeTip() === s2tip, "the merge is refused for the extension's problem and the base does not move", refused.out + refused.err)
      s2Merge = "approval recorded, merge refused for the missing transcript"
    } else {
      expect(verdict.out.includes("transcript"), "the verdict is refused for the extension's problem", verdict.out + verdict.err)
      s2Merge = "verdict refused for the missing transcript"
    }

    // A third standalone item whose approval carries the transcript, validated as recorded, merges.
    const S3 = json(atOk(repo, IMPL, "start", "--new", "Make the CLI say more", "--json")).id as string
    const wt3 = join(root, "wt-s3")
    git(repo, "worktree", "add", "-q", wt3, S3)
    mkdirSync(join(wt3, "src"), { recursive: true })
    writeFileSync(join(wt3, "src/cli.txt"), "echo hello world\n")
    writeBody(wt3, `.atelier/items/${S3}/item.md`, "## Goal\n\nSay more.\n\n## Ready for review\n\n- [x] src/cli.txt prints hello world.\n\n## Scope\n\nsrc/.\n\n## Report\n\nDone.\n")
    git(wt3, "add", "-A")
    git(wt3, "commit", "-qm", "Make the CLI say more")
    atOk(wt3, IMPL, "submit")
    const r3 = reviewAs(REVIEWER, "items", S3, S3, 1, summary + "\nTranscript: `sh src/cli.txt` printed hello world.\n", "approve")
    atOk(r3.wt, REVIEWER, "validate", S3)
    ci(S3)
    expect(atOk(repo, IMPL, "merge", S3).includes("The forge merged pull request"), "the transcribed approval merges")
    expect(onForge("src/cli.txt") === "echo hello world", "S3's change is on the base")
    evidence.extension = { standalone: [S1, S3], refused: S2, s2: s2Merge }
    ok("the latest workflow and a trusted project extension", `${S1} switched the policy; ${S2}: untrusted validation refused, then ${s2Merge}; ${S3} approved with a transcript and merged; Pi read ${S2}'s standing`)
  }),

  step("the Desk serves the project and takes the human's answer", async () => {
    const wtQ = join(root, "wt-ask")
    git(repo, "worktree", "add", "-q", "-b", "backlog/ask", wtQ, "origin/master")
    const Q = json(atOk(wtQ, LEAD, "new", "Name the product", "--branch", "backlog/ask", "--json")).id as string
    atOk(wtQ, LEAD, "set", Q, "--labels", "needs-human", "--branch", "backlog/ask")
    writeBody(wtQ, `.atelier/items/${Q}/item.md`, "## Goal\n\nName the product.\n\n## Ready for review\n\n- [ ] The name is used.\n\n## Scope\n\nThe README.\n")
    git(wtQ, "commit", "-qam", "Ask the human for a name")
    expect(atOk(wtQ, LEAD, "publish").includes("The forge merged pull request"), "the question lands")
    git(repo, "fetch", "-q", "origin")

    const state = join(root, "desk-state")
    const port = 38000 + Math.floor(Math.random() * 2000)
    const config = join(root, "desk.toml")
    writeFileSync(config, `caller = "human"\nrepos = [${JSON.stringify(repo)}]\nfetch_seconds = 0\nstate = ${JSON.stringify(state)}\ngh = ${JSON.stringify(GH)}\nlisten = ["127.0.0.1:${port}"]\n`)
    const desk = Bun.spawn(["atelier-desk", "--config", config], { cwd: root, env: env(HUMAN), stdout: "pipe", stderr: "pipe" })
    try {
      const base = `http://127.0.0.1:${port}`
      let repos: any = null
      for (let i = 0; i < 100 && !repos; i++) {
        try {
          const r = await fetch(`${base}/api/repos`)
          if (r.ok) repos = await r.json()
        } catch {}
        if (!repos) await Bun.sleep(100)
      }
      expect(repos, "the Desk answers /api/repos")
      const name = (Array.isArray(repos) ? repos : repos.repos)[0].name as string
      const missions = await (await fetch(`${base}/api/repos/${name}/missions`)).json()
      const item = (await (await fetch(`${base}/api/repos/${name}/items/${Q}`)).json()) as any
      expect(item.can_answer === true, "the Desk offers the human an answer", item)
      const r = await fetch(`${base}/api/action`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-atelier-desk": "1" },
        body: JSON.stringify({ action: "answer", repo: name, id: Q, words: "Call it Loom." }),
      })
      const answered = (await r.json()) as any
      expect(r.status === 200, `the answer is taken (HTTP ${r.status})`, answered)
      const pushed = git(bare, "show", `backlog/answer-${Q}:.atelier/items/${Q}/item.md`)
      expect(pushed.includes("Call it Loom.") && !pushed.includes("needs-human"), "the forge holds the answer with the label removed", pushed)
      evidence.desk = { repo: name, missions: Array.isArray(missions) ? missions.length : Object.keys(missions).length, answered: answered.text ?? answered }
      ok("the Desk serves the project and takes the human's answer", `${Q} answered, pushed on backlog/answer-${Q}`)
    } finally {
      desk.kill("SIGTERM")
      await desk.exited
    }
  }),

  step("a real repository's history reads without rewriting", () => {
    const source = resolve(opts.history ?? REPO_ROOT)
    const copy = join(root, "history")
    // The copy holds the base's whole history, as the source has it locally or as fetched (a CI
    // checkout has only origin's), and its remote default branch names the base, as a clone of the
    // forge's does.
    const baseBranch = /^base_branch\s*=\s*"([^"]+)"/m.exec(readFileSync(join(source, ".atelier/config.toml"), "utf8"))?.[1] ?? "master"
    const local = sh(source, ["git", "rev-parse", "-q", "--verify", `refs/heads/${baseBranch}`]).code === 0
    git(root, "clone", "-q", "--no-local", "--no-checkout", source, copy)
    git(copy, "fetch", "-q", source, `+${local ? "refs/heads" : "refs/remotes/origin"}/${baseBranch}:refs/remotes/origin/${baseBranch}`)
    git(copy, "checkout", "-q", "-B", baseBranch, `origin/${baseBranch}`)
    git(copy, "remote", "set-head", "origin", baseBranch)
    const snapshot = () => ({ refs: git(copy, "for-each-ref", "--format=%(refname) %(objectname)"), status: git(copy, "status", "--porcelain", "--ignored"), head: git(copy, "rev-parse", "HEAD") })
    const before = snapshot()
    const check = at(copy, "history-reader", "check")
    expect(check.code === 0, "check passes on the real history", check.out + check.err)
    const open = json(atOk(copy, "history-reader", "list", "--json"))
    const finished = json(atOk(copy, "history-reader", "list", "--done", "--json"))
    atOk(copy, "history-reader", "status")
    const after = snapshot()
    expect(JSON.stringify(before) === JSON.stringify(after), "no ref, file or HEAD changed")
    const count = (l: any) => JSON.stringify(l).match(/"id":"[a-z0-9]+-[a-z0-9]{4}"/g)?.length ?? 0
    evidence.history = { head: before.head, refs: before.refs.split("\n").length, idMentionsOpen: count(open), idMentionsDone: count(finished) }
    ok("a real repository's history reads without rewriting", `at ${before.head.slice(0, 9)}, ${before.refs.split("\n").length} refs unchanged`)
  }),

  step("rollback to the Rust tool", () => {
    const rusts = (opts.rust ?? []).map((r) => resolve(r))
    if (!rusts.length) {
      evidence.rollback = "not run: no --rust given"
      console.log("skip - rollback to the Rust tool: give --rust <a Rust atelier> to run it")
      return
    }
    if (!opts.installed) rmSync(prefix, { recursive: true, force: true })
    expect(opts.installed || !existsSync(join(prefix, "bin/atelier")), "the install is gone")
    const { mission } = evidence as { mission: { id: string; item: string } }
    const ids = [mission.item, ...(evidence.extension as { standalone: string[] }).standalone]
    const results: Record<string, unknown> = {}
    for (const [k, rust] of rusts.entries()) {
      const rustBin = join(root, `rust-bin-${k}`)
      mkdirSync(rustBin)
      Bun.spawnSync(["ln", "-s", rust, join(rustBin, "atelier")])
      const rpath = `${rustBin}:${stubs}:${SYSTEM_PATH}`
      const r = (cwd: string, ...args: string[]) => sh(cwd, ["atelier", ...args], env(LEAD, rpath))
      const version = r(repo, "--version").out.trim()
      const [, minor] = /atelier 0\.(\d+)\./.exec(version) ?? []
      const check = r(repo, "check")
      if (Number(minor) < 12) {
        // 0.10.0 and 0.11.0 read only `## Done when`; the Bun tool writes the checklist under `## Ready for review`, which 0.12.0 introduced (CHANGELOG.md).
        const problems = (check.out + check.err).split("\n").filter((l) => /^ {2}\.atelier\//.test(l))
        const other = problems.filter((l) => !l.includes("the item has no `## Done when` section"))
        expect(check.code !== 0 && problems.length > 0 && other.length === 0, `${version} refuses only the Ready for review checklists`, check.out + check.err)
        results[version] = { check: "refused", refusedRecords: problems.length, why: "no `## Done when` section: the Bun tool writes `## Ready for review`, which 0.12.0 and later read" }
        console.log(`note - ${version} refuses ${problems.length} records the Bun tool wrote, each for its Ready for review checklist; roll back to 0.12.0`)
        continue
      }
      expect(check.code === 0, `${version} check passes on the records the Bun tool wrote`, check.out + check.err)
      const shown = r(repo, "show", mission.id)
      expect(shown.code === 0 && /\bdone\b/.test(shown.out), `${version} reads the mission as done`, shown.out + shown.err)
      const done = r(repo, "list", "--done")
      for (const id of ids) expect(done.out.includes(id), `${version} lists ${id} as done`, done.out)
      // The hooks the Bun `setup` installed now run the Rust tool.
      const wt = join(root, `wt-rollback-${k}`)
      // Under the Rust tool's PATH: the hooks `setup` installed run `atelier` from PATH on every checkout and commit.
      const added = sh(repo, ["git", "worktree", "add", "-q", "-b", `backlog/rollback-${k}`, wt, "origin/master"], env(LEAD, rpath))
      expect(added.code === 0, `the post-checkout hook runs ${version}`, added.out + added.err)
      mkdirSync(join(wt, ".atelier/items/demo-bad"), { recursive: true })
      writeFileSync(join(wt, ".atelier/items/demo-bad/item.md"), "---\nschema: atelier.item\nid: demo-bad\n---\nnot a record\n")
      sh(wt, ["git", "add", "-A"], env(LEAD, rpath))
      const refused = sh(wt, ["git", "commit", "-qm", "A broken record"], env(LEAD, rpath))
      expect(refused.code !== 0, `the pre-commit hook runs ${version} and refuses a broken record`, refused.out + refused.err)
      sh(wt, ["git", "reset", "-q", "--hard"], env(LEAD, rpath))
      rmSync(join(wt, ".atelier/items/demo-bad"), { recursive: true, force: true })
      const fine = sh(wt, ["git", "commit", "-q", "--allow-empty", "-m", "Nothing"], env(LEAD, rpath))
      expect(fine.code === 0, `the pre-commit hook passes a clean commit under ${version}`, fine.out + fine.err)
      results[version] = { check: "passed", missionDone: mission.id, listedDone: ids, hooks: "pre-commit refuses a broken record and passes a clean commit" }
      ok("rollback to the Rust tool", `${version}: check passes, ${mission.id} done, ${ids.join(", ")} listed done, the installed hooks run it`)
    }
    evidence.rollback = results
  }),
]

try {
  for (const s of steps) await s()
} finally {
  console.log(`# evidence ${JSON.stringify(evidence)}`)
  if (opts.keep) console.log(`# kept ${root}`)
  else rmSync(root, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
