// `check --hook <name>`: what the Git hooks `setup` writes run, so a clone set
// up by either tool keeps committing and pushing once `atelier` is this build.
// Each runs this build's rule for its hook and then the clone's own hook,
// which `setup` kept as `<name>.local`, with Git's arguments and input, as
// the Rust tool does (crates/atelier-cli/src/check.rs).
//
// The rules are the Rust tool's, except where a hook says otherwise:
// - pre-commit and pre-push need the project at the base's tip, and refuse in
//   one line where it does not load or this clone has not trusted it.
//   `ATELIER_SKIP="<reason>"` passes that too. A base with no project is the
//   one case that needs no reason: the commit that brings the first
//   `atelier.ts` passes.
// - pre-commit refuses a commit whose staged records do not read, whose
//   index holds an `atelier.ts` that does not load or validate, that changes a
//   record's status as no action of the lifecycle does, or that changes a
//   record on the base, which only a merge writes, or that changes a declared
//   document into one that does not hold (`documentProblems`). It reads no
//   other document, unless the commit changes `atelier.ts` or a file it
//   imports: `check` and `merge` read them all. `ATELIER_SKIP="<reason>"`
//   passes the last three. A record that does not read is refused whatever
//   the reason, where the Rust tool passed one that parsed but did not
//   validate; it checks each staged record alone, as an operation and a
//   merge do, where the Rust tool also read it against the index's others.
// - pre-push refuses a push that moves the base, which only `merge` moves,
//   when the project names a forge, since the forge makes the merges.
//   With no forge, `merge` moves only the local base, so the push that
//   publishes it passes when each commit it adds to the base's first-parent
//   line is a merge this clone's `merge` recorded making (landed.ts in
//   @atelier/delivery), and it drops none of the remote's; a shallow clone,
//   a remote tip it does not hold, or a grafts file, is refused, and
//   replacement refs are ignored, since each hides part of what the push
//   sends. The Rust tool
//   passed any two-parent commit with an `Atelier-Merge:` trailer, which a
//   merge made by hand can carry. `ATELIER_SKIP="<reason>"` passes either.
// - post-checkout prints nothing and never fails; the Rust tool prints
//   `status` on a branch switch (dropped: ts/README.md says why).
import { Effect } from "effect"
import { type Base, ConfigError, Git, GitError, type ItemStatus, type MissionStatus, PROJECT_FILE, SKIP_VARIABLE, baseNamed, feed, itemStatusChanges, missionStatusChanges, namedBase, parseItem, parseMission, pathNames, projectAtBase, readForValidation, trusted, validate, validateRecord } from "@atelier/core"
import { existsSync } from "node:fs"
import { HOOKS, documentLine, hooksDir, landedMerges, runs } from "@atelier/delivery"
import { join } from "node:path"
import { checkProject, projectText } from "./components.ts"

export type HookName = (typeof HOOKS)[number]

export const isHook = (name: string): name is HookName => (HOOKS as readonly string[]).includes(name)

const ZERO = /^0+$/
/** Reads objects as stored, without replacement refs, as `git push` sends them. */
const STORED = ["--no-replace-objects"]

/** Runs the hook `name` in `repo` with Git's arguments and, for pre-push, its input. */
export function runHook(name: HookName, repo: string, args: readonly string[], env: Readonly<Record<string, string | undefined>>, input: () => Promise<string>) {
  return Effect.gen(function* () {
    const git = new Git(repo)
    if (name === "post-checkout") {
      // Nothing this hook finds may fail the checkout.
      const failed = yield* kept(git, name, args, undefined).pipe(Effect.orElseSucceed(() => "it could not be run"))
      return { out: failed ? `The clone's own post-checkout hook failed: ${failed}.` : "", code: 0 }
    }
    let stdin: string | undefined
    let note = ""
    if (name === "pre-commit") {
      const judged = yield* preCommit(git, env)
      if (judged.refused !== undefined) return { out: judged.refused, code: 1 }
      note = judged.note ?? ""
    } else {
      stdin = yield* Effect.promise(input)
      const pushed = stdin
        .split("\n")
        .filter(Boolean)
        .map((line) => line.split(" "))
        .map(([, local = "", ref = "", remote = ""]) => ({ local, ref, remote }))
        .filter(({ local, remote }) => !ZERO.test(local) && local !== remote)
      if (pushed.length && !env[SKIP_VARIABLE]) {
        const { config } = (yield* projectAtBase(git, env)).project
        const moves = pushed.filter((p) => p.ref === `refs/heads/${config.baseBranch}`)
        const pass = `Push your own branch instead; to pass this on purpose, put ${SKIP_VARIABLE}="<reason>" in front of the push.`
        if (moves.length && config.forgeRemote !== null)
          return {
            out: `The push is refused by Atelier's pre-push hook: it moves ${config.baseBranch}, which only \`atelier merge\` moves, through the forge. ${pass}`,
            code: 1,
          }
        const outside = yield* notMerged(git, moves)
        if (outside.length)
          return {
            out: [
              `The push is refused by Atelier's pre-push hook: ${config.baseBranch} takes only the merges \`atelier merge\` made in this clone, and this push brings more:`,
              ...outside.map((o) => `  ${o}`),
              `Put ${config.baseBranch} back where the remote has it, and land the work through a branch of its own. ${pass}`,
            ].join("\n"),
            code: 1,
          }
      }
    }
    const failed = yield* kept(git, name, args, stdin)
    return failed ? { out: `The clone's own ${name} hook, kept as ${name}.local, refused: ${failed}.`, code: 1 } : { out: note, code: 0 }
  })
}

/**
 * What each push of the base in `moves` brings that is not a merge this
 * clone's `merge` made: each commit on the pushed commit's first-parent line
 * the remote's tip does not hold, unless recorded, and a remote tip the
 * pushed commit does not hold, which the push would drop. Commits the remote
 * already has are its own. A shallow clone, or a remote tip this clone does
 * not hold, is refused, since either hides part of what the push changes.
 */
function notMerged(git: Git, moves: readonly { local: string; remote: string }[]) {
  return Effect.gen(function* () {
    // A shallow clone's history stops at its boundary, so neither what a push adds nor what it drops can be read whole.
    if ((yield* git.text(["rev-parse", "--is-shallow-repository"])).trim() === "true")
      return ["this clone is shallow, so the commits the push brings cannot all be read: run git fetch --unshallow, then push again"]
    // Git pushes the objects as stored, so history is read as stored: replacement refs are ignored, and a grafts file, which nothing turns off, refuses.
    const grafts = (yield* git.text(["rev-parse", "--path-format=absolute", "--git-path", "info/grafts"])).trim()
    if (existsSync(grafts)) return [`this clone has ${grafts}, which changes how its history reads, so the commits the push brings cannot be read as Git sends them: remove it, or convert it with git replace --convert-graft-file, then push again`]
    const landed = yield* landedMerges(git)
    const out: string[] = []
    for (const { local, remote } of moves) {
      const fresh = ZERO.test(remote)
      // A remote tip this clone does not hold may be work the push would drop, which cannot be told.
      if (!fresh && (yield* git.exec([...STORED, "cat-file", "-e", `${remote}^{commit}`])).code !== 0) {
        out.push(`the remote's branch is at ${remote.slice(0, 12)}, which this clone does not hold, so what the push would drop cannot be told: fetch it, bring it in through a merge, and push again`)
        continue
      }
      if (!fresh && (yield* git.exec([...STORED, "merge-base", "--is-ancestor", remote, local])).code !== 0) out.push(`it drops ${remote.slice(0, 12)}, which the remote's branch holds and ${local.slice(0, 12)} does not`)
      const line = yield* git.text([...STORED, "log", "--first-parent", "--format=%H %s", local, ...(fresh ? [] : [`^${remote}`]), "--"])
      for (const entry of line.split("\n").filter(Boolean)) {
        const [commit = "", subject = ""] = entry.split(/ (.*)/s)
        if (!landed.has(commit)) out.push(`${commit.slice(0, 12)} ${subject}, which is no merge \`atelier merge\` made here`)
      }
    }
    return out
  })
}

/** Runs the clone's own hook `<name>.local` where Git would run it, and says how it failed, if it did. */
function kept(git: Git, name: HookName, args: readonly string[], input: string | undefined) {
  return Effect.gen(function* () {
    const path = join(yield* hooksDir(git), `${name}.local`)
    if (!runs(path)) return undefined
    const spawn = (command: string[]) => Bun.spawn(command, { cwd: git.root, stdin: input === undefined ? "inherit" : "pipe", stdout: "inherit", stderr: "inherit" })
    const code = yield* Effect.tryPromise({
      try: () => {
        let p
        try {
          p = spawn([path, ...args])
        } catch (e) {
          // Git runs a file the kernel will not execute (a script with no `#!` line) through the shell, and only that; so does this.
          if ((e as NodeJS.ErrnoException).code !== "ENOEXEC") throw e
          p = spawn(["/bin/sh", path, ...args])
        }
        return Promise.all([p.exited, feed(p, input)]).then(([code]) => code)
      },
      catch: (e) => new Error(`it could not be run: ${e instanceof Error ? e.message : String(e)}`),
    })
    return code === 0 ? undefined : `it exited with ${code}`
  })
}

const RECORD = /^\.atelier\/(?:items|missions)\/[^/]+\/(?:item\.md|mission\.md|reviews\/[^/]+\.md)$/
const decoder = new TextDecoder()

/** Whether the index holds an `atelier.ts` and the base none, so that this branch is what brings the project. */
function bringsProject(git: Git): Effect.Effect<boolean, GitError> {
  return Effect.gen(function* () {
    if ((yield* git.exec(["cat-file", "-e", `:${PROJECT_FILE}`])).code !== 0) return false
    const named = yield* namedBase(git)
    // With nothing naming the base, HEAD is where a project would be found.
    const base = named ? yield* Effect.result(baseNamed(git, named)) : undefined
    if (base?._tag === "Failure") return base.failure instanceof GitError ? yield* Effect.fail(base.failure) : false
    return (yield* git.file(base?.success.tip ?? "HEAD", PROJECT_FILE)) === undefined
  })
}

/** Why pre-commit refuses the commit the index holds; with no `refused` it may go ahead, and `note` is what to know then. */
function preCommit(git: Git, env: Readonly<Record<string, string | undefined>>): Effect.Effect<{ readonly refused?: string; readonly note?: string }, GitError> {
  return Effect.gen(function* () {
    const reason = env[SKIP_VARIABLE]?.trim()
    const head = yield* git.commit("HEAD")
    // Before the first commit there is no base to judge by.
    const read = head ? yield* Effect.result(projectAtBase(git, env)) : undefined
    if (read?._tag === "Failure") {
      if (!(read.failure instanceof ConfigError)) return yield* Effect.fail(read.failure)
    }
    const { base, project = null } = read?._tag === "Success" ? read.success : {}
    const first = !project && (!head || (yield* bringsProject(git)))
    if (read?._tag === "Failure" && !first && !reason) return { refused: `Atelier's pre-commit hook refused this commit: ${read.failure.message}` }
    // Each record the commit adds or changes, as staged.
    const listed = decoder.decode(yield* git.run(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z", "--", ".atelier"])).split("\0").filter(Boolean)
    const staged = new Map<string, string>()
    for (const path of listed) if (RECORD.test(path)) staged.set(path, yield* git.text(["cat-file", "blob", `:${path}`]))
    const unread: string[] = []
    for (const [path, text] of staged) {
      try {
        validateRecord(path, text)
      } catch (e) {
        unread.push(`  ${(e as Error).message.replace(/^the record would not read, so nothing was written: /, "")}`)
      }
    }
    const invalid: string[] = []
    // Every record the index holds, read together, so a staged record is judged against the others; only the staged records' problems are this commit's.
    // A file that does not read drops only itself (a staged one is refused above), so its siblings are still judged.
    // write-tree fails only on an unmerged index, which Git refuses to commit before any hook runs.
    const tree = yield* git.exec(["write-tree"])
    if (tree.code === 0) {
      const snap = yield* readForValidation(git, decoder.decode(tree.stdout).trim())
      for (const p of validate(snap.items, snap.missions, snap.unreadReviews)) if (staged.has(p.file)) invalid.push(`  ${p.file}: ${p.field}: ${p.message}`)
    }
    // `atelier trust` needs a project on the base, so the commit that brings the first one is made in a clone that may not run it: it passes, with a note.
    // A base that does not load, passed with a reason, leaves nothing to compare the index's file with, and that is likely the file being mended.
    const unrun = first && !(yield* trusted(git, env)).trusted
    // With a reason no document is read, so nothing about one may stop the commit.
    const changed = new Set(reason ? [] : pathNames(yield* git.run(["diff", "--cached", "--name-only", "-z", "--no-renames", "--ignore-submodules=none"])).map((p) => p.path))
    const declared = project || (first && !unrun) ? yield* checkProject(git, project, "index", env, changed) : undefined
    // A branch older than the base's first `atelier.ts` still commits: it brings the file by taking the base in.
    const broken = !!declared?.problems.length && declared.missing !== "never had"
    const documents = declared?.documents.problems ?? []

    // Statuses changed as no action changes them. A commit that takes the base in, as a merge of it does, may bring a record as the base has it.
    const catchUp = base ? yield* caughtUpTo(git, base) : undefined
    const actions: string[] = []
    if (head) {
      for (const [path, now] of staged) {
        if (/\/reviews\//.test(path)) continue
        const before = yield* git.file(head, path)
        if (before === undefined) continue
        const change = statusChange(path, before, now)
        if (!change) continue
        if (catchUp !== undefined && (yield* git.file(catchUp, path)) === now) continue
        actions.push(`  ${path}: status: ${change[0]} to ${change[1]}. Put back the status HEAD has; atelier status names the command for what comes next.`)
      }
    }

    // Only a merge writes the base, so no commit on it changes a record.
    const branch = (yield* git.exec(["symbolic-ref", "-q", "--short", "HEAD"])).stdout
    const onBase = base !== undefined && decoder.decode(branch).trim() === base.branch
    const onBaseRecords = onBase ? decoder.decode(yield* git.run(["diff", "--cached", "--name-only", "-z", "--", ".atelier"])).split("\0").filter(Boolean) : []

    const skippable = invalid.length > 0 || actions.length > 0 || onBaseRecords.length > 0 || documents.length > 0
    if (!unread.length && !broken && (!skippable || reason))
      return unrun && head ? { note: `The base has no ${PROJECT_FILE}, and this clone has not trusted one, so the one in this commit was not run: once it is on the base, run \`atelier trust\` and \`atelier check\`.` } : {}

    const out = ["Atelier's pre-commit hook refused this commit; nothing was committed."]
    if (unread.length) out.push("These staged records do not read:", ...unread)
    if (invalid.length) out.push("Rule: a record is valid against the others the index holds. These staged records are not:", ...invalid)
    if (broken) out.push(projectText(declared!))
    if (documents.length) out.push(`Rule: a document ${PROJECT_FILE} declares is there, has its headings, and its links lead somewhere. In the index these do not hold:`, ...documents.map((p) => `  ${documentLine(p)}`))
    if (onBaseRecords.length)
      out.push(
        `Rule: only a merge writes the base branch ${base!.branch}, so no record changes in a commit on it. This commit changes:`,
        ...onBaseRecords.map((p) => `  ${p}`),
        'Make the branch the change belongs on and commit it there: `atelier start --backlog <slug>` for a record change tied to no item or mission, or `atelier plan "<title>"` for a new mission. `git stash` carries the change across.',
      )
    if (actions.length) out.push("Rule: a status changes only as an action of the lifecycle changes it. These change it as no action does:", ...actions)
    out.push("Fix each file named, stage it with git add, and commit again.")
    if (skippable && !unread.length && !broken) out.push(`To pass the rules on purpose, put ${SKIP_VARIABLE}="<reason>" in front of the commit.`)
    return { refused: out.join("\n") }
  })
}

/** The status `now` changes the record at `path` from and to, when no action of the lifecycle makes that change; undefined otherwise, or when either does not read. */
function statusChange(path: string, before: string, now: string): readonly [string, string] | undefined {
  try {
    if (path.endsWith("/mission.md")) {
      const [a, b] = [parseMission(path, before).status as MissionStatus, parseMission(path, now).status as MissionStatus]
      return a !== b && !missionStatusChanges(a, b) ? [a, b] : undefined
    }
    const [a, b] = [parseItem(path, before).status as ItemStatus, parseItem(path, now).status as ItemStatus]
    return a !== b && !itemStatusChanges(a, b) ? [a.replace("_", " "), b.replace("_", " ")] : undefined
  } catch {
    return undefined
  }
}

/** The base's tip a merge under way takes in, when that is what MERGE_HEAD names: its one incoming parent, at the local base or the forge's copy of it. */
function caughtUpTo(git: Git, base: Base): Effect.Effect<string | undefined, GitError> {
  return Effect.gen(function* () {
    const merging = yield* git.exec(["rev-parse", "-q", "--verify", "MERGE_HEAD"])
    if (merging.code !== 0) return undefined
    const parents = decoder.decode(merging.stdout).trim().split("\n")
    if (parents.length !== 1) return undefined
    const tips = [base.tip, yield* git.ref(`refs/heads/${base.branch}`), yield* git.ref(`refs/remotes/${base.remote}/${base.branch}`)]
    return tips.includes(parents[0]) ? parents[0] : undefined
  })
}
