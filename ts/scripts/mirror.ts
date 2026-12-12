// A read-only copy of a repository for a comparison: its local and origin
// refs fetched into a temporary directory, its objects borrowed through
// alternates, checked out on its base. Nothing is written to the source.
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { sh } from "./parity.ts"

export function mirror(source: string): { dir: string; base: string; refs: number } {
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

