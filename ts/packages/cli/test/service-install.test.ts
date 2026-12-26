// The service installer writes into a new configuration only what its caller
// names (atelier-7am6). It runs from a scratch checkout with HOME set to a
// temporary directory, over stand-in builds, with stubs first on PATH for
// every command that would build, reach the network or touch a service. Each
// stub records its call. Nothing here opens a connection or reads the real
// home directory.
import { afterEach, expect, test } from "bun:test"
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

const ROOT = join(import.meta.dir, "../../../..")

const sh = (cwd: string, ...command: string[]) => {
  const p = Bun.spawnSync(command, { cwd, stdout: "pipe", stderr: "pipe" })
  if (!p.success) throw new Error(`${command.join(" ")}: ${p.stderr.toString()}`)
  return p.stdout.toString()
}

/** The installer's path. atelier-926l moves its directory, so Git is asked where it is. */
const INSTALLER = sh(ROOT, "git", "ls-files", "--", "*/service/install.sh").trim()

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A clean checkout holding the installer and stand-in builds, an empty home, and the stubs. */
function host() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "atelier-service-")))
  scratch.push(dir)
  const checkout = join(dir, "checkout")
  const home = join(dir, "home")
  const bin = join(dir, "bin")
  const calls = join(dir, "calls")
  const write = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }
  mkdirSync(home)
  cpSync(join(ROOT, dirname(INSTALLER)), join(checkout, dirname(INSTALLER)), { recursive: true })
  write(join(checkout, "ts/dist/atelier-desk"), "a stand-in server\n")
  write(join(checkout, "desk/dist/index.html"), "a stand-in app\n")
  sh(checkout, "git", "init", "-q")
  sh(checkout, "git", "add", "-A")
  sh(checkout, "git", "-c", "user.name=t", "-c", "user.email=t@t.invalid", "commit", "-qm", "A checkout")
  const commit = sh(checkout, "git", "rev-parse", "HEAD").trim()
  const self = { TailscaleIPs: ["192.0.2.10"], DNSName: "box.tailnet.example.", HostName: "box" }
  const answers = { bun: "", pnpm: "", systemctl: "", tailscale: JSON.stringify({ Self: self }), curl: JSON.stringify({ built_from: commit }) }
  for (const [name, answer] of Object.entries(answers)) {
    write(join(bin, name), `#!/bin/sh\necho "${name} $*" >> '${calls}'\necho '${answer}'\n`)
    chmodSync(join(bin, name), 0o755)
  }
  return {
    dir,
    home,
    config: join(home, ".config/atelier-desk/config.toml"),
    calls: () => (existsSync(calls) ? readFileSync(calls, "utf8") : ""),
    install(...args: string[]) {
      const p = Bun.spawnSync([join(checkout, INSTALLER), ...args], {
        cwd: dir,
        env: { HOME: home, PATH: `${bin}:/usr/bin:/bin`, LC_ALL: "C" },
        stdout: "pipe",
        stderr: "pipe",
      })
      return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() }
    },
  }
}

test("a new configuration holds the repositories and roots the caller names, and no other", () => {
  const h = host()
  const quoted = 'a "quoted\\ name'
  for (const d of ["one", "two", "all", quoted]) mkdirSync(join(h.dir, d))
  const r = h.install("--repo", "one", "--caller", "ada", "--root", join(h.dir, "all"), "--repo", join(h.dir, "two"), "--repo", quoted)
  expect(r).toMatchObject({ code: 0, err: "" })
  const written = Bun.TOML.parse(readFileSync(h.config, "utf8")) as Record<string, unknown>
  expect(written).toMatchObject({ caller: "ada", repos: [join(h.dir, "one"), join(h.dir, "two"), join(h.dir, quoted)], roots: [join(h.dir, "all")] })
  expect(h.calls()).toContain("systemctl --user restart atelier-desk.service")
}, 30_000)

test("one root alone is enough", () => {
  const h = host()
  expect(h.install("--caller", "ada", "--root", h.dir).code).toBe(0)
  expect(Bun.TOML.parse(readFileSync(h.config, "utf8"))).toMatchObject({ repos: [], roots: [h.dir] })
}, 30_000)

test("a new configuration without a caller, or without a repository or root, stops before anything is changed", () => {
  const h = host()
  const missing: string[][] = [[], ["--caller", "ada"], ["--repo", h.dir], ["--root", h.dir]]
  for (const args of missing) {
    const r = h.install(...args)
    expect({ args, code: r.code }).toEqual({ args, code: 2 })
    expect(r.err).toContain("give --caller <name>")
    expect(r.err).toContain("at least one --repo <dir> or --root <dir>")
  }
  const refused: [string[], string][] = [
    [["--caller", "ada", "--repo", "absent"], "--repo absent is not a directory"],
    [["--caller", "ada", "--repo"], "usage: "],
    [["--caller", "ada", "--branch", "x"], "[--repo <dir>]... [--root <dir>]..."],
  ]
  for (const [args, says] of refused) {
    const r = h.install(...args)
    expect({ args, code: r.code }).toEqual({ args, code: 2 })
    expect(r.err).toContain(says)
  }
  expect(readdirSync(h.home)).toEqual([])
  expect(h.calls()).toBe("")
}, 30_000)

test("an existing configuration is kept, with no argument or with --repo", () => {
  const h = host()
  mkdirSync(dirname(h.config), { recursive: true })
  const kept = 'caller = "ada"\nrepos = ["~/projects/atelier"]\n'
  writeFileSync(h.config, kept)
  expect(h.install()).toMatchObject({ code: 0, err: "" })
  const r = h.install("--repo", h.dir)
  expect(r.code).toBe(0)
  expect(r.err).toContain("--repo and --root change nothing in it")
  expect(readFileSync(h.config, "utf8")).toBe(kept)
}, 30_000)
