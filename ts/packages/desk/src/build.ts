// Builds `ts/dist/atelier-desk-next`, a standalone executable, with the
// commit it is built from fixed in it, as the Rust service's build.rs does.
// Changes not committed are not marked, so build from a clean checkout.
import { join } from "node:path"

const head = Bun.spawnSync(["git", "-C", import.meta.dir, "rev-parse", "HEAD"], { stdout: "pipe", stderr: "ignore" })
const builtFrom = head.exitCode === 0 ? head.stdout.toString().trim() : "unknown"
const out = join(import.meta.dir, "..", "..", "..", "dist", "atelier-desk-next")
const r = Bun.spawnSync(
  [
    process.execPath,
    "build",
    "--compile",
    "--no-compile-autoload-dotenv",
    "--no-compile-autoload-bunfig",
    `--define=ATELIER_DESK_BUILT_FROM=${JSON.stringify(builtFrom)}`,
    join(import.meta.dir, "main.ts"),
    "--outfile",
    out,
  ],
  { stdout: "inherit", stderr: "inherit" },
)
process.exit(r.exitCode ?? 1)
