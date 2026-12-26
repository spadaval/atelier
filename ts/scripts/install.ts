// Builds `atelier` and `atelier-server` from this checkout and copies them into
// `<prefix>/bin`, the one directory the caller names:
//
//   bun scripts/install.ts --prefix <dir>      (from ts/)
//
// It installs the locked dependencies, runs `bun run build` (which writes
// ts/dist/), and replaces each executable in one rename, so a running
// `atelier-server` keeps the file it started from. It changes nothing outside
// ts/node_modules, ts/dist and `<prefix>/bin`: no global installation, no
// PATH, no service. Each executable carries the commit it was built from
// only where the build fixes one (the Desk's), so install from a clean
// checkout.
import { chmodSync, copyFileSync, mkdirSync, renameSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

export const EXECUTABLES = ["atelier", "atelier-server"] as const

const ts = join(import.meta.dir, "..")

function usage(message: string): never {
  console.error(`${message}\nusage: bun scripts/install.ts --prefix <dir>`)
  process.exit(2)
}

function step(command: string[]) {
  console.error(`$ ${command.join(" ")}`)
  const r = Bun.spawnSync(command, { cwd: ts, stdout: "inherit", stderr: "inherit" })
  if (r.exitCode !== 0) {
    console.error(`\`${command.join(" ")}\` failed with ${r.exitCode}; nothing was installed.`)
    process.exit(1)
  }
}

if (import.meta.main) {
  let prefix: string | undefined
  try {
    prefix = parseArgs({ args: Bun.argv.slice(2), options: { prefix: { type: "string" } } }).values.prefix
  } catch (e) {
    usage((e as Error).message)
  }
  if (!prefix) usage("give the directory to install into with --prefix; nothing has a default, so nothing global changes")
  const bin = join(resolve(prefix), "bin")
  step([process.execPath, "install", "--frozen-lockfile"])
  step([process.execPath, "run", "build"])
  mkdirSync(bin, { recursive: true })
  for (const name of EXECUTABLES) {
    const staged = join(bin, `.${name}.new`)
    copyFileSync(join(ts, "dist", name), staged)
    chmodSync(staged, 0o755)
    renameSync(staged, join(bin, name))
  }
  const version = Bun.spawnSync([join(bin, "atelier"), "--version"], { stdout: "pipe", stderr: "pipe" })
  if (version.exitCode !== 0) {
    console.error(`${join(bin, "atelier")} --version failed: ${version.stderr.toString().trim()}`)
    process.exit(1)
  }
  console.log(`Installed ${version.stdout.toString().trim()} as ${EXECUTABLES.map((n) => join(bin, n)).join(" and ")}. Put ${bin} on PATH to run them.`)
}
