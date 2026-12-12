// Compares the TypeScript reader with a Rust `atelier` binary on real
// repositories, read-only. Each source repository is mirrored into a
// temporary directory (its local and origin refs fetched, its objects
// borrowed through alternates) and checked out on its base, so neither tool
// writes to the source or reads its uncommitted files.
//
//   bun scripts/compare.ts --baseline <atelier binary> <repo>...
//
// It prints one JSON report per repository and exits 1 on any difference.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { parseArgs } from "node:util"
import { parity, sh } from "./parity.ts"

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: { baseline: { type: "string", default: "atelier" }, keep: { type: "boolean", default: false } },
})

function mirror(source: string): { dir: string; base: string; refs: number } {
  const dir = mkdtempSync(join(tmpdir(), "atelier-compare-"))
  const common = sh(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], source).trim()
  sh(["git", "init", "-q"], dir)
  writeFileSync(join(dir, ".git/objects/info/alternates"), join(common, "objects") + "\n")
  sh(["git", "fetch", "-q", "--no-tags", "--update-head-ok", common, "+refs/heads/*:refs/heads/*", "+refs/remotes/origin/*:refs/remotes/origin/*"], dir)
  sh(["git", "remote", "add", "origin", source], dir)
  const config = Bun.TOML.parse(sh(["git", "show", "HEAD:.atelier/config.toml"], source)) as { base_branch: string }
  sh(["git", "checkout", "-q", "-f", config.base_branch], dir)
  const refs = sh(["git", "for-each-ref", "--format=x", "refs/heads", "refs/remotes/origin"], dir).split("\n").filter(Boolean).length
  return { dir, base: config.base_branch, refs }
}

let failed = false
for (const source of positionals) {
  const { dir, base, refs } = mirror(source)
  try {
    const report = { repository: basename(source), base, refs, ...(await parity(dir, values.baseline)) }
    console.log(JSON.stringify(report, null, 2))
    if (report.differences.length) failed = true
  } finally {
    if (!values.keep) rmSync(dir, { recursive: true, force: true })
  }
}
process.exitCode = failed ? 1 : 0
