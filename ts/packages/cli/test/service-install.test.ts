// The service installer (ts/service/install.sh, atelier-7am6 and
// atelier-uhu3) and the unit it installs. It runs from a scratch checkout
// with HOME set to a temporary directory and --no-build over stand-in builds.
// Stubs come first on PATH: `systemctl` keeps a small state, `curl` answers
// the check that the service runs the installed commit, and `bun`, `pnpm` and
// `tailscale` fail, since nothing here may build or ask for a network. Each
// records its call. Nothing opens a connection or reads the real home
// directory.
import { afterEach, expect, test } from "bun:test"
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { loadConfig } from "../../server/src/config.ts"

const SERVICE = join(import.meta.dir, "../../../service")
/** The commit the stand-in executable was "built from", which is no commit of the scratch checkout. */
const BUILT = "1234567890abcdef1234567890abcdef12345678"
const OLD = "atelier-desk.service"
const NEW = "atelier-server.service"
const ROLLBACK = `  systemctl --user disable --now ${NEW}\n  systemctl --user enable --now ${OLD}\n`

const sh = (cwd: string, ...command: string[]) => {
  const p = Bun.spawnSync(command, { cwd, stdout: "pipe", stderr: "pipe" })
  if (!p.success) throw new Error(`${command.join(" ")}: ${p.stderr.toString()}`)
  return p.stdout.toString()
}

const write = (path: string, text: string, mode = 0o644) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
  chmodSync(path, mode)
}

/** Every file under `dir`, by its path from there, with its text. */
const files = (dir: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name))
      .sort()
      .map((path) => [path.slice(dir.length + 1), readFileSync(path, "utf8")]),
  )

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/**
 * A checkout holding the installer and stand-in builds, an empty home, and
 * the stubs. `app` leaves the web app's built files out; `answers` is the
 * commit the service reports.
 */
function host({ app = true, answers = BUILT } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "atelier-service-")))
  scratch.push(dir)
  const [checkout, home, bin, calls, enabled] = ["checkout", "home", "bin", "calls", "enabled"].map((name) => join(dir, name)) as [string, string, string, string, string]
  mkdirSync(home)
  mkdirSync(enabled)
  cpSync(SERVICE, join(checkout, "ts/service"), { recursive: true })
  write(join(checkout, "ts/dist/atelier-server"), `a stand-in server built from ${BUILT}\n`, 0o755)
  if (app) write(join(checkout, "desk/dist/index.html"), "a stand-in app\n")
  const stub = (name: string, body: string) => write(join(bin, name), `#!/bin/sh\necho "${name} $*" >> '${calls}'\n${body}\n`, 0o755)
  // An enabled unit is a file in `enabled`; one with no unit file in the home is not found.
  stub(
    "systemctl",
    `unit=$HOME/.config/systemd/user/$3
case $2 in
  enable) : > "${enabled}/$3" ;;
  disable) rm -f "${enabled}/$3" ;;
  is-enabled)
    [ -e "$unit" ] || { echo not-found; exit 4; }
    [ -e "${enabled}/$3" ] || { echo disabled; exit 1; }
    echo enabled ;;
esac`,
  )
  stub("curl", `echo '${JSON.stringify({ built_from: answers })}'`)
  stub("sleep", "")
  for (const name of ["bun", "pnpm", "tailscale"]) stub(name, "exit 1")
  const share = join(home, ".local/share/atelier-server")
  return {
    dir,
    checkout,
    home,
    share,
    config: join(home, ".config/atelier-server/config.toml"),
    unit: join(home, ".config/systemd/user", NEW),
    enabled: () => readdirSync(enabled).sort(),
    calls: () => (existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : []),
    /** An atelier-desk installation, enabled as its installer left it. */
    desk() {
      write(join(home, ".config/atelier-desk/config.toml"), 'caller = "ada"\nrepos = ["~/projects/atelier"]\napp = "~/.local/share/atelier-desk/app"\n')
      write(join(home, ".config/systemd/user", OLD), "[Unit]\nDescription=Atelier Desk (atelier-desk)\n")
      for (const name of ["atelier-desk", "t3", "notify-mail", "app/index.html"]) write(join(home, ".local/share/atelier-desk", name), `the old ${name}\n`)
      write(join(home, ".cache/atelier-desk/news.json"), "{}\n")
      write(join(enabled, OLD), "")
    },
    install(...args: string[]) {
      const p = Bun.spawnSync([join(checkout, "ts/service/install.sh"), ...args], {
        cwd: dir,
        env: { HOME: home, PATH: `${bin}:/usr/bin:/bin`, LC_ALL: "C" },
        stdout: "pipe",
        stderr: "pipe",
      })
      return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() }
    },
  }
}

const toml = (path: string) => Bun.TOML.parse(readFileSync(path, "utf8")) as Record<string, unknown>
/** What an installation of the stand-in builds leaves under ~/.local/share/atelier-server. */
const installed = (app: boolean) => [...(app ? ["app/index.html"] : []), "atelier-server", "notify-mail", "t3"]

test("a fresh home gets the server, the web app, the unit and a configuration on loopback alone", () => {
  const h = host()
  const r = h.install("--no-build", "--caller", "ada", "--repo", h.dir)
  expect(r).toMatchObject({ code: 0, err: "" })
  expect(r.out).toContain(`atelier-server is running ${BUILT} on 127.0.0.1:3780`)
  expect(Object.keys(files(h.share))).toEqual(installed(true))
  expect(readFileSync(join(h.share, "atelier-server"), "utf8")).toContain(BUILT)
  for (const name of ["atelier-server", "t3", "notify-mail"]) expect(statSync(join(h.share, name)).mode & 0o111).toBe(0o111)
  expect(toml(h.config)).toMatchObject({ caller: "ada", listen: ["127.0.0.1:3780"], hosts: ["localhost", "127.0.0.1"], state: "~/.cache/atelier-server", app: "~/.local/share/atelier-server/app" })
  expect(toml(h.config)).not.toHaveProperty("url")
  expect(loadConfig(h.config).listen).toEqual([{ hostname: "127.0.0.1", port: 3780 }])
  expect(readFileSync(h.unit, "utf8")).toBe(readFileSync(join(SERVICE, NEW), "utf8"))
  expect(existsSync(join(h.home, ".cache/atelier-server/tmp"))).toBe(true)
  // The old unit is asked after and, not being there, left alone. No build and no tailscale.
  expect(r.out).not.toContain(OLD)
  expect(h.enabled()).toEqual([NEW])
  expect(h.calls()).toEqual([
    "systemctl --user daemon-reload",
    `systemctl --user is-enabled ${OLD}`,
    `systemctl --user enable ${NEW}`,
    `systemctl --user restart ${NEW}`,
    "curl -fsS --max-time 10 -H Host: localhost http://127.0.0.1:3780/api/repos",
  ])
}, 30_000)

test("without the web app's built files it installs the server alone", () => {
  const h = host({ app: false })
  const r = h.install("--no-build", "--caller", "ada", "--root", h.dir)
  expect(r).toMatchObject({ code: 0, err: "" })
  expect(r.out).toContain("installing the server alone")
  expect(Object.keys(files(h.share))).toEqual(installed(false))
  expect(toml(h.config)).not.toHaveProperty("app")
  expect(loadConfig(h.config)).toMatchObject({ app: null, repos: [], roots: [h.dir] })
}, 30_000)

test("a home with atelier-desk enabled gets that unit disabled, the way back printed, and nothing else of it changed", () => {
  const h = host()
  h.desk()
  const before = files(h.home)
  // Its old command, with no argument, stops and says where the old configuration is.
  const refused = h.install("--no-build")
  expect(refused.code).toBe(2)
  expect(refused.err).toContain(`copy it there first (docs/upgrade.md)`)
  expect(files(h.home)).toEqual(before)
  // The documented move: a copy of the old configuration, which the installer then keeps.
  const copied = before[".config/atelier-desk/config.toml"]!
  write(h.config, copied)
  const r = h.install("--no-build")
  expect(r).toMatchObject({ code: 0, err: "" })
  expect(r.out).toContain(ROLLBACK)
  expect(h.enabled()).toEqual([NEW])
  expect(h.calls()).toContain(`systemctl --user disable ${OLD}`)
  const after = files(h.home)
  expect(after).toMatchObject(before)
  expect(after[".config/atelier-server/config.toml"]).toBe(copied)
  // An update finds the old unit disabled, disables nothing and still says how to go back.
  const calls = h.calls().length
  const again = h.install("--no-build")
  expect(again).toMatchObject({ code: 0, err: "" })
  expect(again.out).toContain(ROLLBACK)
  expect(h.calls().slice(calls).join("\n")).not.toContain("disable")
}, 30_000)

test("a server that answers with another commit fails the install, with the way back already printed", () => {
  const h = host({ answers: "f".repeat(40) })
  h.desk()
  const r = h.install("--no-build", "--caller", "ada", "--repo", h.dir)
  expect(r.code).toBe(1)
  expect(r.err).toContain(`it gave: ${"f".repeat(40)}`)
  expect(r.out).toContain(ROLLBACK)
}, 30_000)

test("a new configuration holds the repositories and roots the caller names, and no other", () => {
  const h = host()
  const quoted = 'a "quoted\\ name & more'
  for (const d of ["one", "two", "all", quoted]) mkdirSync(join(h.dir, d))
  const r = h.install("--no-build", "--repo", "one", "--caller", 'ada "a\\b"', "--root", join(h.dir, "all"), "--repo", join(h.dir, "two"), "--repo", quoted)
  expect(r).toMatchObject({ code: 0, err: "" })
  expect(toml(h.config)).toMatchObject({ caller: 'ada "a\\b"', repos: [join(h.dir, "one"), join(h.dir, "two"), join(h.dir, quoted)], roots: [join(h.dir, "all")] })
}, 30_000)

test("--listen adds addresses, each a host the server answers to, and refuses what is not one", () => {
  const h = host()
  const r = h.install("--caller", "ada", "--listen", "192.0.2.10", "--listen", "192.0.2.10:3780", "--listen", "[2001:db8::1]:4000", "--listen", "127.0.0.1", "--repo", h.dir, "--no-build")
  expect(r).toMatchObject({ code: 0, err: "" })
  expect(loadConfig(h.config)).toMatchObject({
    listen: [
      { hostname: "127.0.0.1", port: 3780 },
      { hostname: "192.0.2.10", port: 3780 },
      { hostname: "2001:db8::1", port: 4000 },
    ],
    hosts: ["localhost", "127.0.0.1", "192.0.2.10", "[2001:db8::1]"],
  })
  const other = host()
  for (const bad of ["0.0.0.0", "[::]:3780", "192.0.2.300", "192.0.2.10:99999", "box.example:3780", "2001:db8::1:x"]) {
    const refused = other.install("--no-build", "--caller", "ada", "--repo", other.dir, "--listen", bad)
    expect({ bad, code: refused.code, err: refused.err }).toEqual({ bad, code: 2, err: expect.stringContaining(`--listen ${bad} is not one address`) })
  }
  expect(readdirSync(other.home)).toEqual([])
}, 30_000)

test("a new configuration without a caller, or without a repository or root, stops before anything is changed", () => {
  const h = host()
  const missing: string[][] = [[], ["--caller", "ada"], ["--repo", h.dir], ["--root", h.dir]]
  for (const args of missing) {
    const r = h.install("--no-build", ...args)
    expect({ args, code: r.code }).toEqual({ args, code: 2 })
    expect(r.err).toContain("give --caller <name>")
    expect(r.err).toContain("at least one --repo <dir> or --root <dir>")
  }
  const refused: [string[], string][] = [
    [["--caller", "ada", "--repo", "absent"], "--repo absent is not a directory"],
    [["--caller", "ada", "--repo"], "usage: "],
    [["--caller", "ada", "--branch", "x"], "[--no-build] [--caller <name>] [--repo <dir>]... [--root <dir>]... [--listen <address>]..."],
  ]
  for (const [args, says] of refused) {
    const r = h.install("--no-build", ...args)
    expect({ args, code: r.code }).toEqual({ args, code: 2 })
    expect(r.err).toContain(says)
  }
  expect(readdirSync(h.home)).toEqual([])
  expect(h.calls()).toEqual([])
}, 30_000)

test("an existing configuration is kept, with no argument or with ones that would change it", () => {
  const h = host()
  const kept = 'caller = "ada"\nrepos = ["~/projects/atelier"]\n'
  write(h.config, kept)
  expect(h.install("--no-build")).toMatchObject({ code: 0, err: "" })
  for (const args of [["--repo", h.dir], ["--listen", "192.0.2.10"]]) {
    const r = h.install("--no-build", ...args)
    expect(r.code).toBe(0)
    expect(r.err).toContain("--repo, --root and --listen change nothing in it")
    expect(readFileSync(h.config, "utf8")).toBe(kept)
  }
}, 30_000)

test("only --no-build passes a checkout with uncommitted changes, and it needs a build to install", () => {
  const h = host()
  const args = ["--caller", "ada", "--repo", h.dir]
  sh(h.checkout, "git", "init", "-q")
  sh(h.checkout, "git", "add", "-A")
  const built = h.install(...args)
  expect([built.code, built.err]).toEqual([1, expect.stringContaining("not committed")])
  expect([readdirSync(h.home), h.calls()]).toEqual([[], []])
  expect(h.install("--no-build", ...args).code).toBe(0)
  const bare = host()
  rmSync(join(bare.checkout, "ts/dist"), { recursive: true })
  const none = bare.install("--no-build", ...args)
  expect([none.code, none.err]).toEqual([1, expect.stringContaining("--no-build found no")])
  expect(readdirSync(bare.home)).toEqual([])
}, 30_000)

test("the unit runs the installed names, takes the old unit's place, and keeps what the server writes private", () => {
  const lines = readFileSync(join(SERVICE, NEW), "utf8").split("\n")
  const value = (key: string) => lines.filter((l) => l.startsWith(`${key}=`)).map((l) => l.slice(key.length + 1))
  expect(value("ExecStart")).toEqual(["%h/.local/share/atelier-server/atelier-server --config %h/.config/atelier-server/config.toml"])
  expect(value("Conflicts")).toEqual([OLD])
  // Conflicts= orders nothing by itself: without this the new server could start while the old one holds the port.
  expect(value("After")[0]!.split(" ")).toContain(OLD)
  expect(value("UMask")).toEqual(["0077"])
})

test("the installer expands no array that may be empty in a way Bash 3.2 refuses under set -u", () => {
  // CI has no Bash 3.2, so this reads the script: a bare "${a[@]}" is allowed only for an array set to something.
  const script = readFileSync(join(SERVICE, "install.sh"), "utf8").replace(/^\s*#.*$/gm, "")
  const empty = [...script.matchAll(/^(\w+)=\(\)$/gm)].map((m) => m[1]!)
  expect(empty).toEqual(["repos", "roots"])
  const bare = [...script.replace(/\$\{(\w+)\[@\]\+"\$\{\1\[@\]\}"\}/g, "").matchAll(/\$\{(\w+)\[[@*]\]\}/g)].map((m) => m[1]!)
  expect(bare.filter((name) => empty.includes(name))).toEqual([])
})
