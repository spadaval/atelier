// A read-only copy of a repository for a comparison: its local and origin
// refs fetched into a temporary directory, its objects borrowed through
// alternates, checked out on its base. Nothing is written to the source.
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { Git, resolveBase } from "../packages/core/src/index.ts"
import { sh } from "./parity.ts"

export async function mirror(source: string): Promise<{ dir: string; base: string; refs: number }> {
  const base = (await Effect.runPromise(resolveBase(new Git(source)))).branch
  const dir = mkdtempSync(join(tmpdir(), "atelier-compare-"))
  const common = sh(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], source).trim()
  sh(["git", "init", "-q"], dir)
  writeFileSync(join(dir, ".git/objects/info/alternates"), join(common, "objects") + "\n")
  sh(["git", "fetch", "-q", "--no-tags", "--update-head-ok", common, "+refs/heads/*:refs/heads/*", "+refs/remotes/origin/*:refs/remotes/origin/*"], dir)
  sh(["git", "remote", "add", "origin", source], dir)
  sh(["git", "checkout", "-q", "-f", base], dir)
  sh(["git", "config", "atelier.base", base], dir)
  const refs = sh(["git", "for-each-ref", "--format=x", "refs/heads", "refs/remotes/origin"], dir).split("\n").filter(Boolean).length
  return { dir, base, refs }
}

