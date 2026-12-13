// Real Git access shared by both trial designs.
// Reads commits, trees, diffs, and branches directly through `git`; mutates
// only when an action explicitly writes records or lands a branch.
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

export interface GitResult {
  readonly ok: boolean
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

export class GitCommandError extends Error {
  constructor(
    readonly args: readonly string[],
    message: string,
  ) {
    super(`git ${args.join(" ")}: ${message}`)
  }
}

export function git(dir: string, args: readonly string[]): GitResult {
  const proc = Bun.spawnSync(["git", ...args], {
    cwd: dir,
    stdout: "pipe",
    stderr: "pipe",
  })
  return {
    ok: proc.exitCode === 0,
    code: proc.exitCode ?? 1,
    stdout: proc.stdout.toString(),
    stderr: proc.stderr.toString(),
  }
}

export function gitText(dir: string, args: readonly string[]): string {
  const r = git(dir, args)
  if (!r.ok) {
    throw new GitCommandError(args, r.stderr.trim() || `exited ${r.code}`)
  }
  return r.stdout.trim()
}

export interface BaseInfo {
  readonly branch: string
  readonly ref: string
  readonly tip: string
  readonly anchored: boolean
  readonly anchorSource: "config" | "remote" | "none"
  readonly anchorReason?: string
}

export function refCommit(dir: string, ref: string): string | undefined {
  const r = git(dir, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])
  return r.ok ? r.stdout.trim() : undefined
}

export function resolveBase(dir: string): BaseInfo {
  const cfg = git(dir, ["config", "--local", "--get", "atelier.base"])
  if (cfg.ok && cfg.stdout.trim()) {
    const branch = cfg.stdout.trim()
    const remoteRef = `refs/remotes/origin/${branch}`
    const localRef = `refs/heads/${branch}`
    const remoteTip = refCommit(dir, remoteRef)
    const localTip = refCommit(dir, localRef)
    // Prefer the remote tracking branch when present and ahead of or equal to local,
    // otherwise use the local base branch.
    if (remoteTip && (!localTip || isAncestor(dir, localTip, remoteTip))) {
      return { branch, ref: remoteRef, tip: remoteTip, anchored: true, anchorSource: "config" }
    }
    if (localTip) {
      return { branch, ref: localRef, tip: localTip, anchored: true, anchorSource: "config" }
    }
    throw new GitCommandError(["rev-parse", branch], `configured atelier.base ${branch} does not exist`)
  }

  const sym = git(dir, ["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"])
  if (sym.ok && sym.stdout.trim().startsWith("refs/remotes/origin/")) {
    const ref = sym.stdout.trim()
    const branch = ref.slice("refs/remotes/origin/".length)
    const tip = refCommit(dir, ref)
    if (tip) {
      return { branch, ref, tip, anchored: true, anchorSource: "remote" }
    }
  }

  for (const candidate of ["master", "main"]) {
    const localRef = `refs/heads/${candidate}`
    const tip = refCommit(dir, localRef)
    if (tip) {
      return {
        branch: candidate,
        ref: localRef,
        tip,
        anchored: false,
        anchorSource: "none",
        anchorReason:
          "nothing outside the branches names this clone's base: no origin/HEAD is set and local git config has no atelier.base (`atelier-trial trust` records it).",
      }
    }
  }

  const headTip = gitText(dir, ["rev-parse", "HEAD"])
  return {
    branch: "HEAD",
    ref: "HEAD",
    tip: headTip,
    anchored: false,
    anchorSource: "none",
    anchorReason: "repository has no anchored base branch.",
  }
}

export function isAncestor(dir: string, ancestor: string, descendant: string): boolean {
  return git(dir, ["merge-base", "--is-ancestor", ancestor, descendant]).ok
}

export function readFileAt(dir: string, commit: string, relPath: string): string | undefined {
  const exists = git(dir, ["cat-file", "-e", `${commit}:${relPath}`])
  if (!exists.ok) return undefined
  const shown = git(dir, ["show", `${commit}:${relPath}`])
  if (!shown.ok) {
    throw new GitCommandError(["show", `${commit}:${relPath}`], shown.stderr.trim())
  }
  return shown.stdout
}

export function listFilesAt(dir: string, commit: string, prefix: string): string[] {
  const r = git(dir, ["ls-tree", "-r", "--name-only", commit, "--", prefix])
  if (!r.ok) return []
  return r.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
}

export function currentBranch(dir: string): string | undefined {
  const r = git(dir, ["symbolic-ref", "--quiet", "--short", "HEAD"])
  return r.ok ? r.stdout.trim() : undefined
}

export function isClean(dir: string): boolean {
  const r = git(dir, ["status", "--porcelain"])
  return r.ok && r.stdout.trim() === ""
}

export interface LocatedRef {
  readonly ref: string
  readonly branch: string
  readonly commit: string
  readonly source: "local-branch" | "remote-branch" | "base" | "revision" | "diverged"
  readonly diverged?: {
    readonly localCommit: string
    readonly remoteCommit: string
  }
}

export function resolveItemRef(dir: string, base: BaseInfo, itemId: string, atRev?: string): LocatedRef {
  if (atRev) {
    const commit = refCommit(dir, atRev)
    if (!commit) {
      throw new GitCommandError(["rev-parse", atRev], `revision ${atRev} does not exist`)
    }
    return { ref: atRev, branch: atRev, commit, source: "revision" }
  }

  const localRef = `refs/heads/${itemId}`
  const remoteRef = `refs/remotes/origin/${itemId}`
  const rawLocalTip = refCommit(dir, localRef)
  const rawRemoteTip = refCommit(dir, remoteRef)
  // Branches already merged into the accepted base do not shadow subsequent base commits.
  const localTip = rawLocalTip && !isAncestor(dir, rawLocalTip, base.tip) ? rawLocalTip : undefined
  const remoteTip = rawRemoteTip && !isAncestor(dir, rawRemoteTip, base.tip) ? rawRemoteTip : undefined

  if (localTip && remoteTip) {
    if (localTip !== remoteTip) {
      if (isAncestor(dir, localTip, remoteTip)) {
        return { ref: remoteRef, branch: itemId, commit: remoteTip, source: "remote-branch" }
      }
      if (isAncestor(dir, remoteTip, localTip)) {
        return { ref: localRef, branch: itemId, commit: localTip, source: "local-branch" }
      }
      return {
        ref: remoteRef,
        branch: itemId,
        commit: remoteTip,
        source: "diverged",
        diverged: { localCommit: localTip, remoteCommit: remoteTip },
      }
    }
    return { ref: localRef, branch: itemId, commit: localTip, source: "local-branch" }
  }
  if (localTip) {
    return { ref: localRef, branch: itemId, commit: localTip, source: "local-branch" }
  }
  if (remoteTip) {
    return { ref: remoteRef, branch: itemId, commit: remoteTip, source: "remote-branch" }
  }
  return { ref: base.ref, branch: base.branch, commit: base.tip, source: "base" }
}

function diffPaths(dir: string, from: string, to: string): string[] {
  // A move into .atelier/ also deletes the source. Count both paths for
  // approval freshness and for actions that may publish only records.
  const args = ["diff", "--no-renames", "--name-only", "-z", from, to, "--"]
  const result = git(dir, args)
  if (!result.ok) throw new GitCommandError(args, result.stderr.trim() || `exited ${result.code}`)
  return result.stdout.split("\0").filter(Boolean)
}

export function changedPaths(
  dir: string,
  baseCommit: string,
  headCommit: string,
): { readonly paths: readonly string[]; readonly codePaths: readonly string[] } {
  if (baseCommit === headCommit) return { paths: [], codePaths: [] }
  const mb = git(dir, ["merge-base", baseCommit, headCommit])
  const from = mb.ok && mb.stdout.trim() ? mb.stdout.trim() : baseCommit
  const paths = diffPaths(dir, from, headCommit)
  const codePaths = paths.filter((p) => !p.startsWith(".atelier/"))
  return { paths, codePaths }
}

export function postReviewDiff(
  dir: string,
  reviewedCommit: string,
  headCommit: string,
): {
  readonly reviewedCommitIsAncestor: boolean
  readonly pathsSinceReview: readonly string[]
  readonly codePathsSinceReview: readonly string[]
} {
  if (!refCommit(dir, reviewedCommit) || !isAncestor(dir, reviewedCommit, headCommit)) {
    return {
      reviewedCommitIsAncestor: false,
      pathsSinceReview: [],
      codePathsSinceReview: [],
    }
  }
  if (reviewedCommit === headCommit) {
    return {
      reviewedCommitIsAncestor: true,
      pathsSinceReview: [],
      codePathsSinceReview: [],
    }
  }
  const pathsSinceReview = diffPaths(dir, reviewedCommit, headCommit)
  const codePathsSinceReview = pathsSinceReview.filter((p) => !p.startsWith(".atelier/"))
  return {
    reviewedCommitIsAncestor: true,
    pathsSinceReview,
    codePathsSinceReview,
  }
}

export function blobHashAt(dir: string, commit: string, relPath: string): string | undefined {
  const r = git(dir, ["rev-parse", "--verify", "--quiet", `${commit}:${relPath}`])
  return r.ok ? r.stdout.trim() : undefined
}

export function reviewedCodeSnapshot(
  dir: string,
  baseCommit: string,
  headCommit: string,
): {
  readonly mergeBaseCommit: string
  readonly codeBlobs: Readonly<Record<string, string | null>>
  readonly codePatch: string
} {
  const mb = git(dir, ["merge-base", baseCommit, headCommit])
  const mergeBaseCommit = mb.ok && mb.stdout.trim() ? mb.stdout.trim() : baseCommit
  const diff = changedPaths(dir, baseCommit, headCommit)
  const codeBlobs: Record<string, string | null> = {}
  for (const relPath of diff.codePaths) {
    codeBlobs[relPath] = blobHashAt(dir, headCommit, relPath) ?? null
  }
  let codePatch = ""
  if (diff.codePaths.length > 0) {
    const res = git(dir, ["diff", "--full-index", "--binary", `${mergeBaseCommit}..${headCommit}`, "--", ...diff.codePaths])
    if (!res.ok) {
      throw new GitCommandError(["diff", `${mergeBaseCommit}..${headCommit}`], res.stderr.trim() || `exited ${res.code}`)
    }
    codePatch = res.stdout
  }
  return { mergeBaseCommit, codeBlobs, codePatch }
}

export function ensureBranchForWrite(
  dir: string,
  base: BaseInfo,
  itemId: string,
  mode: "claim" | "update",
): string {
  if (!isClean(dir)) {
    throw new GitCommandError(["status"], "working tree has uncommitted changes; commit or stash them first")
  }
  const localTip = refCommit(dir, `refs/heads/${itemId}`)
  const remoteTip = refCommit(dir, `refs/remotes/origin/${itemId}`)

  if (mode === "claim") {
    if (localTip || remoteTip) {
      throw new GitCommandError(
        ["checkout", "-b", itemId],
        `branch ${itemId} already exists (${localTip ? "local" : "origin"}); item may already be claimed`,
      )
    }
    gitText(dir, ["checkout", "-q", "-b", itemId, base.tip])
    return gitText(dir, ["rev-parse", "HEAD"])
  }

  // mode === "update"
  const activeLocalTip = localTip && !isAncestor(dir, localTip, base.tip) ? localTip : undefined
  const activeRemoteTip = remoteTip && !isAncestor(dir, remoteTip, base.tip) ? remoteTip : undefined

  if (activeLocalTip && activeRemoteTip && activeLocalTip !== activeRemoteTip) {
    if (isAncestor(dir, activeLocalTip, activeRemoteTip)) {
      gitText(dir, ["checkout", "-q", itemId])
      gitText(dir, ["merge", "--ff-only", "-q", activeRemoteTip])
      return gitText(dir, ["rev-parse", "HEAD"])
    }
    if (!isAncestor(dir, activeRemoteTip, activeLocalTip)) {
      throw new GitCommandError(
        ["checkout", itemId],
        `local branch ${itemId} (${activeLocalTip.slice(0, 8)}) has diverged from origin/${itemId} (${activeRemoteTip.slice(0, 8)})`,
      )
    }
  }

  if (activeLocalTip) {
    if (currentBranch(dir) !== itemId) {
      gitText(dir, ["checkout", "-q", itemId])
    }
    return gitText(dir, ["rev-parse", "HEAD"])
  }
  if (activeRemoteTip) {
    gitText(dir, ["checkout", "-q", "-B", itemId, activeRemoteTip])
    return gitText(dir, ["rev-parse", "HEAD"])
  }
  // No active unmerged branch exists (new branch or previously merged into base).
  gitText(dir, ["checkout", "-q", "-B", itemId, base.tip])
  return gitText(dir, ["rev-parse", "HEAD"])
}

export function commitFiles(
  dir: string,
  files: Readonly<Record<string, string>>,
  message: string,
): string {
  const paths = Object.keys(files)
  for (const rel of paths) {
    const abs = join(dir, rel)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, files[rel]!, "utf8")
  }
  gitText(dir, ["add", "--", ...paths])
  gitText(dir, ["commit", "-q", "-m", message])
  return gitText(dir, ["rev-parse", "HEAD"])
}

export function mergeBranchToBase(
  dir: string,
  base: BaseInfo,
  itemId: string,
  message: string,
  opts: { readonly squash?: boolean } = {},
): string {
  if (!isClean(dir)) {
    throw new GitCommandError(["status"], "working tree has uncommitted changes")
  }
  const localBaseTip = refCommit(dir, `refs/heads/${base.branch}`)
  if (!localBaseTip) {
    gitText(dir, ["checkout", "-q", "-b", base.branch, base.tip])
  } else {
    gitText(dir, ["checkout", "-q", base.branch])
    if (localBaseTip !== base.tip && isAncestor(dir, localBaseTip, base.tip)) {
      gitText(dir, ["merge", "--ff-only", "-q", base.tip])
    }
  }
  if (opts.squash) {
    gitText(dir, ["merge", "--squash", "-q", itemId])
    gitText(dir, ["commit", "-q", "-m", message])
  } else {
    gitText(dir, ["merge", "--no-ff", "-q", "-m", message, itemId])
  }
  return gitText(dir, ["rev-parse", "HEAD"])
}

export function listBranchNames(dir: string): string[] {
  const r = git(dir, ["for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/remotes/origin"])
  if (!r.ok) return []
  const names = new Set<string>()
  for (const raw of r.stdout.split("\n")) {
    const line = raw.trim()
    if (!line || line === "origin/HEAD") continue
    if (line.startsWith("origin/")) names.add(line.slice("origin/".length))
    else names.add(line)
  }
  return [...names]
}
