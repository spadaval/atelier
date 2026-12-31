// Builds Atelier's standalone executables with `bun build --compile`:
//
//   bun scripts/build.ts [atelier] [atelier-server] [--target bun-<os>-<arch>] [--outdir <dir>]
//
// With no name it builds both; with no target, for this machine; with no
// directory, into ts/dist. `bun run build`, the install command
// (scripts/install.ts) and the release workflow (.github/workflows/v-release.yml)
// all build through this file. `atelier-server` has the commit it is built from
// fixed in it, as the Rust service's build.rs does; changes not committed
// are not marked, so build from a clean checkout.
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

const ts = join(import.meta.dir, "..")

/** Each executable and its entry point. */
export const ENTRIES = {
  atelier: join(ts, "packages/cli/src/entry.ts"),
  "atelier-server": join(ts, "packages/server/src/entry.ts"),
} as const

type Name = keyof typeof ENTRIES

function builtFrom(): string {
  const head = Bun.spawnSync(["git", "-C", ts, "rev-parse", "HEAD"], { stdout: "pipe", stderr: "ignore" })
  return head.exitCode === 0 ? head.stdout.toString().trim() : "unknown"
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({ args: Bun.argv.slice(2), allowPositionals: true, options: { target: { type: "string" }, outdir: { type: "string" } } })
  const unknown = positionals.filter((p) => !(p in ENTRIES))
  if (unknown.length) {
    console.error(`no executable ${unknown.join(", ")}: it builds ${Object.keys(ENTRIES).join(" and ")}`)
    process.exit(2)
  }
  const names = (positionals.length ? positionals : Object.keys(ENTRIES)) as Name[]
  const outdir = resolve(values.outdir ?? join(ts, "dist"))
  for (const name of names) {
    const command = [
      process.execPath,
      "build",
      "--compile",
      // Else a clone trusts itself: its .env can set ATELIER_TRUST_EXTENSIONS,
      // and its bunfig.toml can preload code. The rehearsal checks both.
      "--no-compile-autoload-dotenv",
      "--no-compile-autoload-bunfig",
      ...(values.target ? [`--target=${values.target}`] : []),
      ...(name === "atelier-server" ? [`--define=ATELIER_SERVER_BUILT_FROM=${JSON.stringify(builtFrom())}`] : []),
      ENTRIES[name],
      "--outfile",
      join(outdir, name),
    ]
    const r = Bun.spawnSync(command, { stdout: "inherit", stderr: "inherit" })
    if (r.exitCode !== 0) process.exit(r.exitCode ?? 1)
  }
}
