// `setup` in a disposable clone of a local bare remote: the Git hooks it
// installs for every worktree, a hook of the clone's own kept, the refusals
// that change nothing, and the harness hooks merged into a settings file.
// Where ATELIER_BASELINE names a Rust `atelier`, both tools' `setup` write the
// same bytes from the same start, and the installed hooks run its checks.
import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { HOOKS, hookScript, hooksInstalled, mergeHooks, setupHarness, setupHooks } from "../src/index.ts"
import { Fixture } from "../../core/test/fixture.ts"
import { type Clone, cli, cloneOf, run } from "./clone.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

function clone(): Clone {
  const f = new Fixture()
  fixtures.push(f)
  return cloneOf(f)
}

const hooksOf = (c: Clone) => join(c.git("rev-parse", "--path-format=absolute", "--git-common-dir"), "hooks")

/** Every file in `dir` with its bytes and mode, or its link target. */
function snapshot(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .sort()
    .map((n) => {
      const p = join(dir, n)
      const s = lstatSync(p)
      return s.isSymbolicLink() ? `${n} -> ${readlinkSync(p)}` : `${n} ${(s.mode & 0o777).toString(8)} ${readFileSync(p, "utf8")}`
    })
}

function hook(path: string, text: string, mode: number) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
  chmodSync(path, mode)
}

describe("setup's Git hooks", () => {
  test("are written once into the directory every worktree shares, and a second run changes nothing", async () => {
    const c = clone()
    const dir = hooksOf(c)
    rmSync(dir, { recursive: true, force: true })
    const second = c.worktree("second")
    expect(await run(hooksInstalled(c.dir))).toBe(false)
    const r = await run(setupHooks(second))
    expect(r).toEqual({
      done: true,
      changed: true,
      said: `Installed Atelier's Git hooks in ${dir}, which every worktree of this clone shares:\n  pre-commit: written\n  pre-push: written\n  post-checkout: written`,
    })
    for (const n of HOOKS) {
      expect(readFileSync(join(dir, n), "utf8")).toBe(`#!/bin/sh\nexec atelier check --hook ${n} "$@"\n`)
      expect(statSync(join(dir, n)).mode & 0o777).toBe(0o755)
    }
    expect(await run(hooksInstalled(c.dir))).toBe(true)
    const installed = snapshot(dir)
    for (const at of [c.dir, second]) {
      const again = await run(setupHooks(at))
      expect(again).toEqual({ done: true, changed: false, said: `Atelier's Git hooks are in ${dir} already; nothing changed.` })
      expect(snapshot(dir)).toEqual(installed)
    }
  })

  test("Atelier's hook that is not executable is made so", async () => {
    const c = clone()
    const dir = hooksOf(c)
    hook(join(dir, "pre-push"), hookScript("pre-push"), 0o644)
    const r = await run(setupHooks(c.dir))
    expect(r.said).toContain("  pre-push: written")
    expect(statSync(join(dir, "pre-push")).mode & 0o777).toBe(0o755)
    expect(existsSync(join(dir, "pre-push.local"))).toBe(false)
  })

  test("a hook of the clone's own is kept as <name>.local, a link as a link and one that does not run as it was", async () => {
    const c = clone()
    const dir = hooksOf(c)
    hook(join(dir, "pre-commit"), "#!/bin/sh\necho mine\n", 0o755)
    hook(join(dir, "pre-push"), "#!/bin/sh\necho off\n", 0o644)
    hook(join(dir, "elsewhere"), "#!/bin/sh\necho linked\n", 0o755)
    symlinkSync("elsewhere", join(dir, "post-checkout"))
    const r = await run(setupHooks(c.dir))
    expect(r.said.split("\n").slice(1)).toEqual([
      "  pre-commit: written; this clone's own pre-commit hook was moved to pre-commit.local, and runs after Atelier's rule passes",
      "  pre-push: written; this clone's own pre-push hook, which is not executable and so did not run, was moved to pre-push.local",
      "  post-checkout: written; this clone's own post-checkout hook was moved to post-checkout.local, and runs after Atelier's rule passes",
    ])
    expect(readFileSync(join(dir, "pre-commit.local"), "utf8")).toBe("#!/bin/sh\necho mine\n")
    expect(statSync(join(dir, "pre-push.local")).mode & 0o777).toBe(0o644)
    expect(readlinkSync(join(dir, "post-checkout.local"))).toBe("elsewhere")
    for (const n of HOOKS) expect(readFileSync(join(dir, n), "utf8")).toBe(hookScript(n))
  })

  test("where <name>.local is taken too, nothing changes, and the way out works", async () => {
    const c = clone()
    const dir = hooksOf(c)
    hook(join(dir, "pre-commit"), "#!/bin/sh\necho one\n", 0o755)
    hook(join(dir, "pre-commit.local"), "#!/bin/sh\necho two\n", 0o755)
    const before = snapshot(dir)
    const r = await run(setupHooks(c.dir))
    expect(r.done).toBe(false)
    expect(r.said).toContain("  pre-commit, and pre-commit.local\n")
    expect(snapshot(dir)).toEqual(before)
    // As it says: put both into <name>.local and remove <name>.
    hook(join(dir, "pre-commit.local"), "#!/bin/sh\necho one\necho two\n", 0o755)
    rmSync(join(dir, "pre-commit"))
    expect((await run(setupHooks(c.dir))).done).toBe(true)
    expect(readFileSync(join(dir, "pre-commit"), "utf8")).toBe(hookScript("pre-commit"))
  })

  test("stopped between moving a hook and writing its own, a second run finishes", async () => {
    const c = clone()
    const dir = hooksOf(c)
    // What a run killed after the move leaves: the kept hook, and no hook in its place.
    hook(join(dir, "pre-commit.local"), "#!/bin/sh\necho mine\n", 0o755)
    const r = await run(setupHooks(c.dir))
    expect(r.said).toContain("  pre-commit: written")
    expect(readFileSync(join(dir, "pre-commit.local"), "utf8")).toBe("#!/bin/sh\necho mine\n")
    expect(readFileSync(join(dir, "pre-commit"), "utf8")).toBe(hookScript("pre-commit"))
  })

  test("a core.hooksPath outside the shared Git directory is refused with nothing changed, and the way out works", async () => {
    const c = clone()
    const own = `${c.dir}-own-hooks`
    hook(join(own, "pre-commit"), "#!/bin/sh\necho mine\n", 0o755)
    c.git("config", "core.hooksPath", own)
    const before = [snapshot(own), snapshot(hooksOf(c))]
    const r = await run(setupHooks(c.dir))
    expect(r.done).toBe(false)
    const shared = hooksOf(c)
    expect(r.said).toContain(`git config core.hooksPath ${shared} && atelier-next setup`)
    expect([snapshot(own), snapshot(hooksOf(c))]).toEqual(before)
    hook(join(shared, "pre-commit"), "#!/bin/sh\necho mine\n", 0o755)
    c.git("config", "core.hooksPath", shared)
    expect((await run(setupHooks(c.dir))).done).toBe(true)
    expect(readFileSync(join(shared, "pre-commit.local"), "utf8")).toBe("#!/bin/sh\necho mine\n")
  })

  test("the CLI says what it did, and exits 1 on a refusal", () => {
    const c = clone()
    expect(cli(c.dir, ["setup"]).out).toContain("pre-commit: written")
    c.git("config", "core.hooksPath", `${c.dir}-elsewhere`)
    expect(cli(c.dir, ["setup"]).code).toBe(1)
    expect(cli(c.dir, ["setup", "vim"]).code).toBe(2)
  })
})

describe("setup's harness hooks", () => {
  const settings = (c: Clone, file: string) => JSON.parse(readFileSync(join(c.dir, file), "utf8"))

  test("claude: merged into the settings, keeping every other hook and replacing an older setup's, then nothing changes", async () => {
    const c = clone()
    const file = join(c.dir, ".claude/settings.json")
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(
      file,
      JSON.stringify({
        permissions: { allow: ["Bash(ls)"] },
        hooks: {
          Stop: [{ matcher: "", hooks: [{ type: "command", command: "atelier check # atelier-managed:Stop" }, { type: "command", command: "notify" }] }],
          PreToolUse: [{ hooks: [{ type: "command", command: "guard" }] }],
        },
      }),
    )
    chmodSync(file, 0o600)
    const r = await run(setupHarness(c.dir, "claude"))
    expect(r).toMatchObject({ done: true, changed: true })
    expect(r.said).toContain("Commit .claude/settings.json so that every clone has it.")
    const s = settings(c, ".claude/settings.json")
    expect(s.permissions).toEqual({ allow: ["Bash(ls)"] })
    expect(s.hooks.PreToolUse).toEqual([{ hooks: [{ type: "command", command: "guard" }] }])
    expect(s.hooks.Stop).toEqual([
      { matcher: "", hooks: [{ type: "command", command: "notify" }] },
      { hooks: [{ type: "command", command: "atelier check || exit 1 # atelier-managed:Stop", timeout: 30 }] },
    ])
    expect(s.hooks.SessionStart).toEqual([{ hooks: [{ type: "command", command: "atelier status # atelier-managed:SessionStart", timeout: 30 }] }])
    // Keys are written in order, as the Rust tool writes them, and the file keeps its mode.
    expect(Object.keys(s)).toEqual(["hooks", "permissions"])
    expect(statSync(file).mode & 0o777).toBe(0o600)
    const written = readFileSync(file, "utf8")
    expect(await run(setupHarness(c.dir, "claude"))).toMatchObject({ done: true, changed: false })
    expect(readFileSync(file, "utf8")).toBe(written)
  })

  test("a group holding only an older setup's handler goes, and a new file is made where there is none", () => {
    const r = mergeHooks("f.json", JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "old status # atelier-managed:SessionStart" }] }] } }), [["SessionStart", "atelier status"]])
    expect("after" in r && JSON.parse(r.after).hooks.SessionStart).toEqual([{ hooks: [{ type: "command", command: "atelier status # atelier-managed:SessionStart", timeout: 30 }] }])
    const empty = mergeHooks("f.json", "", [["SessionStart", "atelier status"]])
    expect("after" in empty && empty.after).toBe(
      '{\n  "hooks": {\n    "SessionStart": [\n      {\n        "hooks": [\n          {\n            "command": "atelier status # atelier-managed:SessionStart",\n            "timeout": 30,\n            "type": "command"\n          }\n        ]\n      }\n    ]\n  }\n}\n',
    )
  })

  test("settings it cannot read are refused with nothing changed", async () => {
    const cases: [string, string][] = [
      ["{ not json", "is not valid JSON"],
      ["[]", "is not an object whose hooks are an object"],
      ['{"hooks": []}', "is not an object whose hooks are an object"],
      ['{"hooks": {"SessionStart": {}}}', "hooks.SessionStart in .claude/settings.json is not a list"],
      ['{"hooks": {"SessionStart": [{"matcher": ""}]}}', "an entry of hooks.SessionStart in .claude/settings.json has no hooks list"],
      ['{"hooks": null}', "is not an object whose hooks are an object"],
      ['{"hooks": {"SessionStart": null}}', "hooks.SessionStart in .claude/settings.json is not a list"],
    ]
    for (const [text, why] of cases) {
      const c = clone()
      const file = join(c.dir, ".claude/settings.json")
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, text)
      const r = await run(setupHarness(c.dir, "claude"))
      expect(r.done).toBe(false)
      expect(r.said).toContain(why)
      expect(r.said).toContain("Fix .claude/settings.json, then run: atelier-next setup claude")
      expect(readFileSync(file, "utf8")).toBe(text)
    }
  })

  test("a settings file or directory that is a symbolic link is refused", async () => {
    const c = clone()
    mkdirSync(`${c.dir}-real`, { recursive: true })
    symlinkSync(`${c.dir}-real`, join(c.dir, ".claude"))
    const r = await run(setupHarness(c.dir, "claude"))
    expect(r.said).toContain(".claude is a symbolic link")
    expect(existsSync(`${c.dir}-real/settings.json`)).toBe(false)
  })

  test("codex: a session starts with status, and a second run changes nothing", async () => {
    const c = clone()
    const r = await run(setupHarness(c.dir, "codex"))
    expect(r).toMatchObject({ done: true, changed: true })
    expect(settings(c, ".codex/hooks.json").hooks).toEqual({ SessionStart: [{ hooks: [{ type: "command", command: "atelier status # atelier-managed:SessionStart", timeout: 30 }] }] })
    expect(statSync(join(c.dir, ".codex/hooks.json")).mode & 0o777).toBe(0o644)
    expect(await run(setupHarness(c.dir, "codex"))).toMatchObject({ changed: false })
  })
})

const baseline = process.env.ATELIER_BASELINE

describe.skipIf(!baseline)("setup beside the Rust tool's", () => {
  /** Puts the same start into a clone: hooks of its own and settings in another tool's order. */
  function start(c: Clone) {
    const dir = hooksOf(c)
    hook(join(dir, "pre-commit"), "#!/bin/sh\necho mine\n", 0o755)
    hook(join(dir, "pre-push"), "#!/bin/sh\necho off\n", 0o644)
    const text = '{"zeta": 1, "hooks": {"Stop": [{"matcher": "", "hooks": [{"type": "command", "command": "atelier check # atelier-managed:Stop"}, {"type": "command", "command": "notify"}]}]}, "alpha": {"b": [true, null, "x\\u0001y"], "a": "é"}}\n'
    for (const f of [".claude/settings.json", ".codex/hooks.json"]) {
      mkdirSync(dirname(join(c.dir, f)), { recursive: true })
      writeFileSync(join(c.dir, f), text)
    }
  }
  const rust = (c: Clone, args: string[]) => {
    const p = Bun.spawnSync([baseline!, ...args], { cwd: c.dir, stdout: "pipe", stderr: "pipe", env: { ...process.env, T3CODE_THREAD_ID: "t1" } })
    expect(p.exitCode).toBe(0)
  }

  test("both write the same bytes from the same start, and each finds the other's hooks its own", async () => {
    const ours = clone()
    const theirs = clone()
    start(ours)
    start(theirs)
    await run(setupHooks(ours.dir))
    await run(setupHarness(ours.dir, "claude"))
    await run(setupHarness(ours.dir, "codex"))
    rust(theirs, ["setup"])
    rust(theirs, ["setup", "claude"])
    rust(theirs, ["setup", "codex"])
    expect(snapshot(hooksOf(ours)).filter((l) => !l.endsWith(".sample"))).toEqual(snapshot(hooksOf(theirs)).filter((l) => !l.endsWith(".sample")))
    for (const f of [".claude/settings.json", ".codex/hooks.json"]) expect(readFileSync(join(ours.dir, f), "utf8")).toBe(readFileSync(join(theirs.dir, f), "utf8"))
    // Each tool's second run, on what the other wrote, changes nothing.
    expect((await run(setupHooks(theirs.dir))).said).toContain("nothing changed")
    expect((await run(setupHarness(theirs.dir, "claude"))).said).toContain("nothing changed")
    const rerun = Bun.spawnSync([baseline!, "setup"], { cwd: ours.dir, stdout: "pipe", env: { ...process.env, T3CODE_THREAD_ID: "t1" } })
    expect(rerun.stdout.toString()).toContain("nothing changed")
  })

  test("the installed hooks run the installed tracker's checks", async () => {
    const c = clone()
    // Made first: its post-checkout hook would run whichever atelier is on PATH.
    const wt = c.worktree("work", "-b", "backlog/try", "master")
    await run(setupHooks(c.dir))
    const env = { ...process.env, PATH: `${dirname(baseline!)}:${process.env.PATH}`, T3CODE_THREAD_ID: "t1" }
    mkdirSync(join(wt, ".atelier/items/t-zz99"), { recursive: true })
    writeFileSync(join(wt, ".atelier/items/t-zz99/item.md"), "---\nnot: a record\n---\n")
    Bun.spawnSync(["git", "add", "-A"], { cwd: wt })
    const refused = Bun.spawnSync(["git", "commit", "-q", "-m", "Broken"], { cwd: wt, stdout: "pipe", stderr: "pipe", env })
    expect(refused.exitCode).not.toBe(0)
    rmSync(join(wt, ".atelier/items/t-zz99"), { recursive: true })
    writeFileSync(join(wt, "code.txt"), "fine\n")
    Bun.spawnSync(["git", "add", "-A"], { cwd: wt })
    const passed = Bun.spawnSync(["git", "commit", "-q", "-m", "Fine"], { cwd: wt, stdout: "pipe", stderr: "pipe", env })
    expect(passed.stderr.toString()).toBe("")
    expect(passed.exitCode).toBe(0)
  })
})
