// What a clone's checkouts hold, read from Git each time it is asked: which
// checkouts Git has registered, whether one holds work no commit has, whether
// Git or another process is in the middle of something there, and the
// checkouts a killed merge left in the Git directory. Shared by `prune`, the
// cleanup after a merge, and the merge's own sweep. Ported from
// crates/atelier-cli/src/prune.rs (`worktrees`, `dirt`, `reserved_branches`)
// and merge.rs (`MergedCheckout::sweep`).
//
// Nothing here keeps a record of what an earlier run meant to do: a checkout
// a killed command left is recognised by what Git shows of it now, and
// removed only when nothing in it is unsaved.
import { Effect } from "effect"
import { existsSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync } from "node:fs"
import { join, sep } from "node:path"
import { Git, GitError } from "@atelier/core"
import { MERGE_DIR } from "./checks.ts"

/** One checkout as `git worktree list --porcelain` registers it. */
export interface Checkout {
  readonly path: string
  readonly head: string | null
  readonly branch: string | null
  readonly detached: boolean
  /** Why it is locked (empty when no reason was given), or null when it is not. */
  readonly locked: string | null
  /** Git's reason it could prune the registration, as when the directory is gone, or null. */
  readonly prunable: string | null
}

/** Every checkout of the clone, the main one first. */
export function checkouts(git: Git): Effect.Effect<Checkout[], GitError> {
  return git.text(["worktree", "list", "--porcelain", "-z"]).pipe(
    Effect.map((out) => {
      const found: Checkout[] = []
      let at: { -readonly [K in keyof Checkout]: Checkout[K] } | undefined
      for (const field of out.split("\0")) {
        if (field.startsWith("worktree ")) {
          at = { path: field.slice(9), head: null, branch: null, detached: false, locked: null, prunable: null }
          found.push(at)
        } else if (!at) continue
        else if (field.startsWith("HEAD ")) at.head = field.slice(5)
        else if (field.startsWith("branch refs/heads/")) at.branch = field.slice("branch refs/heads/".length)
        else if (field === "detached") at.detached = true
        else if (field === "locked" || field.startsWith("locked ")) at.locked = field.slice(7)
        else if (field === "prunable" || field.startsWith("prunable ")) at.prunable = field.slice(9)
      }
      return found
    }),
  )
}

/** Whether `path` is `dir` or inside it, by whole components. */
export const within = (path: string, dir: string) => path === dir || path.startsWith(dir.endsWith(sep) ? dir : dir + sep)

/** Directories of build output that a checkout's removal may take with it, when Git ignores them. */
const BUILD = new Set(["target", "node_modules", "dist", ".vite", "playwright-report", "test-results", "__pycache__", ".pytest_cache", "artifacts"])

/** Whether an ignored `path` is build output: under a directory named for one, never a file so named. */
export function disposable(path: string): boolean {
  const parts = path.split("/")
  return parts.slice(0, -1).some((d) => BUILD.has(d))
}

/** What a checkout holds that its commit does not. */
export interface Dirt {
  /** Work no commit holds: a changed or new file, an ignored local file, or a file Git was told not to check. */
  readonly unsaved: readonly string[]
  /** Tracked files missing from the checkout. Their content is in the commit, so removing the checkout loses nothing. */
  readonly missing: readonly string[]
}

/**
 * What the checkout at `path` holds beyond its commit. Git's own removal
 * checks changed and new files but deletes ignored ones without asking, so
 * every ignored file is named too, except build output under a directory in
 * `BUILD`. A file Git skips checking (assume-unchanged or skip-worktree)
 * could hide a change, so it counts as unsaved.
 */
export function dirt(path: string): Effect.Effect<Dirt, GitError> {
  const git = new Git(path)
  return Effect.gen(function* () {
    const status = yield* git.text(["status", "--porcelain=v1", "-z", "--no-renames", "--ignored=matching", "--untracked-files=all", "--ignore-submodules=none"])
    const unsaved: string[] = []
    const missing: string[] = []
    for (const row of status.split("\0").filter(Boolean)) {
      const xy = row.slice(0, 2)
      const file = row.slice(3)
      if (xy === "!!") {
        if (!disposable(file)) unsaved.push(`ignored local file ${file}`)
      } else if (xy === "??") unsaved.push(`untracked ${file}`)
      else if (/^[ D][ D]$/.test(xy)) missing.push(file)
      else unsaved.push(`uncommitted ${file}`)
    }
    const index = yield* git.text(["ls-files", "-v", "-z"])
    for (const row of index.split("\0").filter(Boolean)) {
      const flag = row[0]!
      if (flag === "S" || (flag >= "a" && flag <= "z")) unsaved.push(`Git skips checking ${row.slice(2)}`)
    }
    return { unsaved, missing }
  })
}

/** The Git operation under way in the checkout at `path`, by the files Git keeps for it, or undefined. */
export function operationUnderWay(path: string): Effect.Effect<string | undefined, GitError> {
  return new Git(path).text(["rev-parse", "--absolute-git-dir"]).pipe(
    Effect.map((admin) => ["rebase-merge", "rebase-apply", "BISECT_START", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer"].find((m) => existsSync(join(admin.trim(), m)))),
  )
}

/**
 * The branches Git still reserves while HEAD is detached for a rebase or a
 * bisect in some checkout, read from each checkout's Git directory.
 */
export function reservedBranches(common: string): Set<string> {
  const admins = [common]
  const registered = join(common, "worktrees")
  if (existsSync(registered)) for (const name of readdirSync(registered)) admins.push(join(registered, name))
  const held = new Set<string>()
  for (const admin of admins)
    for (const file of ["rebase-merge/head-name", "rebase-apply/head-name", "BISECT_START", "rebase-merge/update-refs"]) {
      let text: string
      try {
        text = readFileSync(join(admin, file), "utf8")
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT" || (e as NodeJS.ErrnoException).code === "ENOTDIR") continue
        throw e
      }
      for (const line of text.split("\n").filter(Boolean)) {
        if (line.startsWith("refs/heads/")) held.add(line.slice("refs/heads/".length))
        else if (file === "BISECT_START") held.add(line)
      }
    }
  return held
}

/**
 * The processes on this host whose working directory, root or an open file is
 * inside one of `paths`, by path: a shell, an editor or an agent working
 * there. Read from /proc where the system has it, else from `lsof`. Undefined
 * when neither can be read, so the caller cannot tell and keeps the checkout.
 * Processes of other users this one may not inspect are not seen.
 */
export function processesIn(paths: readonly string[]): Map<string, number[]> | undefined {
  const found = new Map<string, number[]>()
  const note = (target: string, pid: number) => {
    for (const p of paths)
      if (within(target, p)) {
        const list = found.get(p) ?? []
        if (!list.includes(pid)) list.push(pid)
        found.set(p, list)
      }
  }
  if (existsSync("/proc/self/cwd")) {
    for (const name of readdirSync("/proc")) {
      if (!/^\d+$/.test(name)) continue
      const pid = Number(name)
      if (pid === process.pid) continue
      for (const link of ["cwd", "root"])
        try {
          note(readlinkSync(`/proc/${name}/${link}`), pid)
        } catch {}
      let fds: string[] = []
      try {
        fds = readdirSync(`/proc/${name}/fd`)
      } catch {}
      for (const fd of fds)
        try {
          note(readlinkSync(`/proc/${name}/fd/${fd}`), pid)
        } catch {}
    }
    return found
  }
  const r = Bun.spawnSync(["lsof", "-w", "-n", "-P", "-F", "pn"], { stdout: "pipe", stderr: "ignore" })
  if (!r.success) return undefined
  let pid = 0
  for (const line of r.stdout.toString().split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1))
    else if (line.startsWith("n/") && pid !== process.pid) note(line.slice(1), pid)
  }
  return found
}

/** Why no process may be using `path`, or the reason to keep it. */
export function inUse(path: string): string | undefined {
  const seen = processesIn([path])
  if (!seen) return "this host cannot tell whether a process is using it"
  const pids = seen.get(path)
  return pids?.length ? `in use by process ${pids.slice(0, 3).join(", ")}${pids.length > 3 ? " and others" : ""}` : undefined
}

/** The canonical form of `path`, or undefined when it cannot be resolved. */
export function real(path: string): string | undefined {
  try {
    return realpathSync(path)
  } catch {
    return undefined
  }
}

/** Whether `path` is a directory. */
export function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

const LEFTOVER = [MERGE_DIR, "atelier-merge-"]

/** Whether `w` is a merge's private checkout of the merged tree, by where Git registered it: `atelier-next-merge-<pid>` or the Rust tool's `atelier-merge-<pid>`, detached, in the common Git directory. */
export function isMergeCheckout(w: Checkout, common: string): boolean {
  if (w.branch !== null || !within(w.path, common)) return false
  const name = w.path.slice(common.length + 1)
  return !name.includes(sep) && LEFTOVER.some((p) => name.startsWith(p) && /^\d+$/.test(name.slice(p.length)))
}

/**
 * Whether `commit` is a merge checkout's trial merge, exactly as `merge`
 * made it: two parents whose clean merge Git rebuilds into the same tree. A
 * merge commit someone amended or made with other content is not.
 */
function trialMerge(g: Git, commit: string): Effect.Effect<boolean, GitError> {
  return Effect.gen(function* () {
    const parents = (yield* g.text(["rev-list", "--parents", "-n", "1", commit])).trim().split(" ").slice(1)
    if (parents.length !== 2) return false
    const rebuilt = yield* g.exec(["merge-tree", "--write-tree", "--no-messages", parents[0]!, parents[1]!])
    const tree = (yield* g.text(["rev-parse", `${commit}^{tree}`])).trim()
    return rebuilt.code === 0 && new TextDecoder().decode(rebuilt.stdout).trim() === tree
  })
}

/**
 * The commits only a merge checkout holds: those its HEAD and HEAD's reflog
 * reach that no branch, remote-tracking branch or tag does, apart from its
 * unchanged trial merge. Nobody works there, so any other is someone's
 * recovery, which removing the checkout and its reflog would strand. (A
 * user's checkout is removed only with HEAD on landed work, and its reflog's
 * amended-away commits are not counted, as the Rust tool does not.)
 */
export function stranded(path: string): Effect.Effect<string[], GitError> {
  return Effect.gen(function* () {
    const g = new Git(path)
    const log = yield* g.exec(["reflog", "show", "--format=%H", "HEAD"])
    const head = (yield* g.exec(["rev-parse", "--verify", "-q", "HEAD"])).stdout
    const tips = [...new Set([new TextDecoder().decode(head).trim(), ...(log.code === 0 ? new TextDecoder().decode(log.stdout).split("\n") : [])].filter(Boolean))]
    if (!tips.length) return []
    const only = (yield* g.text(["rev-list", "--stdin", "--not", "--branches", "--remotes", "--tags"], tips.join("\n") + "\n")).split("\n").filter(Boolean)
    const out: string[] = []
    for (const c of only) if (!(yield* trialMerge(g, c))) out.push(c)
    return out
  })
}

/**
 * The final word on one checkout, from one read of it: why it stays, or the
 * whole instruction to remove it. A removal uses this and nothing else, so
 * no earlier read can authorize it. `force` is 1 only when tracked files are
 * missing and that same read found nothing unsaved, and 2 only for Git's own
 * `initializing` lock.
 */
export type Final = { readonly kept: string } | { readonly force: 0 | 1 | 2 }

/**
 * Judges the merge checkout at `path`, which a killed merge left, from its
 * registration and contents as they are now. Run under the merge lock, so no
 * live merge owns it. Git marks a checkout it is still creating as locked
 * `initializing`; any other lock was put there by someone and is respected.
 * A checkout inside which one of `protect` lies (the command's own directory
 * and repository) is kept.
 */
export function judgeLeftover(git: Git, path: string, common: string, protect: readonly string[] = []): Effect.Effect<Final, GitError> {
  return Effect.gen(function* () {
    const w = (yield* checkouts(git)).find((x) => x.path === path)
    if (!w || !isMergeCheckout(w, common)) return { kept: "its registration changed while it was judged" }
    if (protect.some((p) => within(p, w.path) || within(p, real(w.path) ?? w.path))) return { kept: "current checkout" }
    if (w.locked !== null && w.locked !== "initializing") return { kept: `locked${w.locked ? ` (${w.locked})` : ""}` }
    const lockForce = w.locked === "initializing" ? 2 : 0
    if (!isDir(w.path)) return { force: lockForce }
    const g = new Git(w.path)
    const top = yield* g.exec(["rev-parse", "--show-toplevel"])
    if (top.code !== 0 || real(new TextDecoder().decode(top.stdout).trim()) !== real(w.path)) return { kept: "its link to the repository is gone, so Git cannot say what in it is saved" }
    const busy = inUse(w.path)
    if (busy) return { kept: busy }
    const op = yield* operationUnderWay(w.path)
    if (op) return { kept: `a Git operation is under way there (${op})` }
    const only = yield* stranded(w.path)
    if (only.length) return { kept: `it holds ${only.length === 1 ? "a commit" : `${only.length} commits`} no branch has (${only.map((c) => c.slice(0, 12)).join(", ")})` }
    const d = yield* dirt(w.path)
    if (d.unsaved.length) return { kept: d.unsaved.join(", ") }
    return { force: lockForce || (d.missing.length ? 1 : 0) }
  })
}

/** Removes the registered checkout at `path` from `git`'s repository; `force` once for missing files, twice for Git's `initializing` lock. */
export function removeCheckout(git: Git, path: string, force: 0 | 1 | 2 = 0): Effect.Effect<void, GitError> {
  return git.run(["worktree", "remove", ...Array<string>(force).fill("--force"), "--", path]).pipe(Effect.asVoid)
}

/** One checkout a killed merge left, with its judgment. */
export type Leftover = { readonly path: string } & Final

/**
 * The merge checkouts killed merges left, each judged by `judgeLeftover`. A
 * directory with a merge checkout's name that Git has not registered is
 * kept: nothing tells what in it is saved.
 */
export function leftovers(git: Git, common: string, protect: readonly string[]): Effect.Effect<Leftover[], GitError> {
  return Effect.gen(function* () {
    const out: Leftover[] = []
    const all = yield* checkouts(git)
    for (const w of all) if (isMergeCheckout(w, common)) out.push({ path: w.path, ...(yield* judgeLeftover(git, w.path, common, protect)) })
    const registered = new Set(all.map((w) => w.path))
    if (existsSync(common))
      for (const name of readdirSync(common)) {
        const path = join(common, name)
        if (registered.has(path) || !isMergeCheckout({ path, head: null, branch: null, detached: true, locked: null, prunable: null }, common)) continue
        out.push({ path, kept: "Git has not registered it, so nothing says what in it is saved" })
      }
    return out
  })
}

/**
 * Removes the merge checkouts that killed merges left, each only when nothing
 * in it is unsaved, and says which it kept and why. Run under the merge lock.
 * Each candidate is judged again by `judgeLeftover` just before it goes, since
 * someone may have started recovering it while the others were judged, and
 * Git is told exactly what that last judgment says. A window of a few Git
 * commands remains between that read and Git's removal. Only these
 * registrations are touched: a user's checkout whose directory is gone, as on
 * a disk that is not mounted, stays registered. `protect` holds the command's
 * own directory and repository (default: the process's).
 */
export function sweep(git: Git, common: string, protect: readonly string[] = [real(process.cwd()) ?? process.cwd()], beforeRemove?: (path: string) => void): Effect.Effect<string[], GitError> {
  return Effect.gen(function* () {
    const said: string[] = []
    const guard = [...protect, real(git.root) ?? git.root]
    const kept = (path: string, why: string) => said.push(`Kept ${path}, which a killed merge left: ${why}. Remove it by hand once nothing there is wanted.`)
    for (const l of yield* leftovers(git, common, guard)) {
      if ("kept" in l) {
        kept(l.path, l.kept)
        continue
      }
      beforeRemove?.(l.path)
      const last = yield* judgeLeftover(git, l.path, common, guard)
      if ("kept" in last) {
        kept(l.path, last.kept)
        continue
      }
      yield* removeCheckout(git, l.path, last.force)
      said.push(`Removed ${l.path}, which a killed merge left.`)
    }
    return said
  })
}
