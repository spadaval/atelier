// Compares the TypeScript reader with a Rust `atelier` binary on real
// repositories, read-only. Each source repository is mirrored into a
// temporary directory (its local and origin refs fetched, its objects
// borrowed through alternates) and checked out on its base, so neither tool
// writes to the source or reads its uncommitted files.
//
//   bun scripts/compare.ts --baseline <atelier binary> <repo>...
//
// It prints one JSON report per repository and exits 1 on any difference.
import { rmSync } from "node:fs"
import { basename } from "node:path"
import { parseArgs } from "node:util"
import { mirror } from "./mirror.ts"
import { parity } from "./parity.ts"

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: { baseline: { type: "string", default: "atelier" }, keep: { type: "boolean", default: false } },
})

let failed = false
for (const source of positionals) {
  const { dir, base, refs } = await mirror(source)
  try {
    const report = { repository: basename(source), base, refs, ...(await parity(dir, values.baseline)) }
    console.log(JSON.stringify(report, null, 2))
    if (report.differences.length) failed = true
  } finally {
    if (!values.keep) rmSync(dir, { recursive: true, force: true })
  }
}
process.exitCode = failed ? 1 : 0
