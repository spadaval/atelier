// Git, read through child processes. Every read names a commit, so what is
// read never depends on the checkout's files. Asynchronous, so a long-running
// service can share it.
import { Effect, Schema as S } from "effect"
import { feed } from "./feed.ts"

export class GitError extends S.TaggedError<GitError>()("GitError", {
  args: S.Array(S.String),
  message: S.String,
}) {}

export interface Ref {
  /** The full ref name, as `refs/heads/x` or `refs/remotes/origin/x`. */
  readonly name: string
  readonly tip: string
  /** Whether the tip is in the history of the commit the listing was judged by. */
  readonly merged: boolean
}

export interface Blob {
  readonly path: string
  readonly text: string
}

const decoder = new TextDecoder()
// A path keeps a leading U+FEFF: in a file name it is part of the name, not a byte-order mark.
const strictDecoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })

/** A path as Git names it, and whether its bytes are UTF-8 (when not, `path` writes each bad byte `\xNN`). */
export interface ChangedPath {
  readonly path: string
  readonly utf8: boolean
}

/** A NUL-separated listing of paths, each decoded strictly, or escaped where it is not UTF-8. */
export function pathNames(bytes: Uint8Array): ChangedPath[] {
  const out: ChangedPath[] = []
  let start = 0
  for (let i = 0; i <= bytes.length; i++) {
    if (i < bytes.length && bytes[i] !== 0) continue
    const name = bytes.subarray(start, i)
    start = i + 1
    if (!name.length) continue
    try {
      out.push({ path: strictDecoder.decode(name), utf8: true })
    } catch {
      out.push({ path: escaped(name), utf8: false })
    }
  }
  return out
}

/** `bytes` as text, each byte outside printable ASCII written `\xNN`, and `\` doubled. */
function escaped(bytes: Uint8Array): string {
  let s = ""
  for (const b of bytes) s += b >= 0x20 && b < 0x7f ? (b === 0x5c ? "\\\\" : String.fromCharCode(b)) : `\\x${b.toString(16).padStart(2, "0")}`
  return s
}

/** Git's setting that a partial clone does not fetch an object it lacks: the read fails instead (Git 2.45 and later). */
export const OFFLINE = { GIT_NO_LAZY_FETCH: "1" } as const

export class Git {
  /** `env` is added to each Git process's environment. */
  constructor(
    readonly root: string,
    readonly env: Readonly<Record<string, string>> = {},
  ) {}

  /** Runs git, failing on a non-zero exit. */
  run(args: readonly string[], input?: string, env?: Readonly<Record<string, string>>): Effect.Effect<Uint8Array, GitError> {
    return this.exec(args, input, env).pipe(
      Effect.flatMap(({ code, stdout, stderr }) =>
        code === 0
          ? Effect.succeed(stdout)
          : Effect.fail(new GitError({ args: [...args], message: stderr.trim() || `git ${args[0]} exited ${code}` })),
      ),
    )
  }

  text(args: readonly string[], input?: string, env?: Readonly<Record<string, string>>): Effect.Effect<string, GitError> {
    return this.run(args, input, env).pipe(Effect.map((b) => decoder.decode(b)))
  }

  exec(args: readonly string[], input?: string, env?: Readonly<Record<string, string>>) {
    return Effect.tryPromise({
      try: async () => {
        const p = Bun.spawn(["git", "-C", this.root, ...args], {
          stdin: input === undefined ? "ignore" : "pipe",
          stdout: "pipe",
          stderr: "pipe",
          env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C", ...this.env, ...env },
        })
        try {
          const [stdout, stderr, code] = await Promise.all([new Response(p.stdout).bytes(), new Response(p.stderr).text(), p.exited, feed(p, input)])
          return { code, stdout, stderr }
        } catch (e) {
          p.kill()
          await p.exited
          throw e
        }
      },
      catch: (e) => new GitError({ args: [...args], message: e instanceof Error ? e.message : String(e) }),
    })
  }

  /** The commit `rev` names, if it names one. */
  commit(rev: string): Effect.Effect<string | undefined, GitError> {
    return this.exec(["rev-parse", "--verify", "--quiet", "--end-of-options", `${rev}^{commit}`]).pipe(
      Effect.map(({ code, stdout }) => (code === 0 ? decoder.decode(stdout).trim() : undefined)),
    )
  }

  /**
   * Every ref under `prefix` with its target and, for a symbolic ref, what it
   * names. Git leaves a broken ref out of the listing with only a warning;
   * here a broken ref is an error that names it, never an absent one.
   */
  listRefs(prefix: string): Effect.Effect<{ name: string; target: string; symref: string }[], GitError> {
    const git = this
    return Effect.gen(function* () {
      const r = yield* git.exec(["for-each-ref", "--format=%(refname)%00%(objectname)%00%(symref)", prefix])
      const broken = r.stderr.split("\n").find((l) => /ignoring (broken|dangling)/.test(l))
      if (r.code !== 0 || broken) return yield* Effect.fail(new GitError({ args: ["for-each-ref", prefix], message: broken?.replace(/^warning: /, "") ?? (r.stderr.trim() || `git for-each-ref exited ${r.code}`) }))
      return decoder
        .decode(r.stdout)
        .split("\n")
        .filter(Boolean)
        .map((l) => {
          const [name = "", target = "", symref = ""] = l.split("\0")
          return { name, target, symref }
        })
    })
  }

  /**
   * The commit the ref `name` (spelled in full) points at, or undefined only
   * when there is no such ref. A ref Git cannot read (malformed contents, a
   * symbolic ref to nothing or in a cycle, or a target that is not a readable commit) is
   * an error that names it: it must not pass for a branch that does not exist.
   */
  ref(name: string): Effect.Effect<string | undefined, GitError> {
    const git = this
    return Effect.gen(function* () {
      const target = (yield* git.listRefs(name)).find((r) => r.name === name)?.target
      if (!target) {
        // Git lists neither a symbolic ref to nothing nor one in a cycle, so ask whether the name exists as a symbolic ref at all before calling it absent.
        const sym = yield* git.exec(["symbolic-ref", "--no-recurse", "-q", name])
        if (sym.code !== 0) return undefined
        const next = decoder.decode(sym.stdout).trim()
        const full = yield* git.exec(["symbolic-ref", "-q", name])
        const why = full.code === 0 ? `which does not exist` : `which Git cannot resolve (a cycle of symbolic refs?)`
        return yield* Effect.fail(new GitError({ args: ["symbolic-ref", name], message: `${name} is a symbolic ref to ${next}, ${why}` }))
      }
      const r = yield* git.exec(["cat-file", "-e", `${target}^{commit}`])
      if (r.code !== 0) return yield* Effect.fail(new GitError({ args: ["cat-file", "-e", target], message: `${name} points at ${target}, which this clone cannot read as a commit` }))
      return target
    })
  }

  /**
   * The text of `path` at `commit`, or undefined only when the commit's tree
   * has no such file. A listed file Git cannot read is an error.
   */
  file(commit: string, path: string): Effect.Effect<string | undefined, GitError> {
    const git = this
    return Effect.gen(function* () {
      const listed = yield* git.text(["ls-tree", "-z", "--name-only", commit, "--", path])
      if (!listed.split("\0").includes(path)) return undefined
      const r = yield* git.exec(["cat-file", "blob", `${commit}:${path}`])
      if (r.code !== 0) return yield* Effect.fail(new GitError({ args: ["cat-file", "blob", `${commit}:${path}`], message: `${path} at ${commit.slice(0, 12)} cannot be read: ${r.stderr.trim() || `git cat-file exited ${r.code}`}` }))
      return decoder.decode(r.stdout)
    })
  }

  isAncestor(ancestor: string, of: string): Effect.Effect<boolean, GitError> {
    return this.exec(["merge-base", "--is-ancestor", ancestor, of]).pipe(
      Effect.flatMap(({ code, stderr }) =>
        code === 0
          ? Effect.succeed(true)
          : code === 1
            ? Effect.succeed(false)
            : Effect.fail(new GitError({ args: ["merge-base", "--is-ancestor"], message: stderr.trim() })),
      ),
    )
  }

  /** Local branches and `remote`'s remote-tracking branches, with whether each is merged into `base`. */
  refs(remote: string | null, base: string): Effect.Effect<Ref[], GitError> {
    const patterns = ["refs/heads/", ...(remote ? [`refs/remotes/${remote}/`] : [])]
    const git = this
    return Effect.gen(function* () {
      const merged = new Set(
        (yield* git.text(["for-each-ref", "--format=%(refname)", `--merged=${base}`, ...patterns]))
          .split("\n")
          .filter(Boolean),
      )
      const listed = yield* git.text(["for-each-ref", "--format=%(refname)%00%(objectname)%00%(symref)", ...patterns])
      return listed
        .split("\n")
        .filter(Boolean)
        .flatMap((line) => {
          const [name, tip, symref] = line.split("\0")
          if (!name || !tip || symref) return []
          return [{ name, tip, merged: merged.has(name) }]
        })
    })
  }

  /** Record paths under `paths` that `tip` changes since it forked from `base`. */
  changedSince(base: string, tip: string, paths: readonly string[]): Effect.Effect<string[], GitError> {
    return this.text(["diff", "--name-only", "-z", "--no-renames", `${base}...${tip}`, "--", ...paths]).pipe(
      Effect.map((out) => out.split("\0").filter(Boolean)),
    )
  }

  /**
   * Every path that differs between the commits `from` and `to`, whatever
   * its bytes. A name that is not UTF-8 is never decoded into another one:
   * it comes back with `utf8: false` and its bad bytes written `\xNN`, so a
   * caller can name it in a refusal or treat it as a path it cannot read,
   * and an unrelated odd name does not break the listing (atelier-cpfn).
   * A submodule's pointer counts even where `.gitmodules` or local
   * configuration says to ignore it, as in Rust's `diff_paths`.
   */
  changedPaths(from: string, to: string): Effect.Effect<ChangedPath[], GitError> {
    return this.run(["diff", "--name-only", "-z", "--no-renames", "--ignore-submodules=none", from, to]).pipe(Effect.map(pathNames))
  }

  /** The text of `path` at `commit`, if it exists. */
  show(commit: string, path: string): Effect.Effect<string | undefined, GitError> {
    return this.exec(["show", `${commit}:${path}`]).pipe(
      Effect.map(({ code, stdout }) => (code === 0 ? decoder.decode(stdout) : undefined)),
    )
  }

  /**
   * Every blob under `paths` at `commit` whose path passes `keep`: one
   * `ls-tree` and one `cat-file --batch`, however many records there are.
   */
  blobs(commit: string, paths: readonly string[], keep: (path: string) => boolean): Effect.Effect<Blob[], GitError> {
    const git = this
    return Effect.gen(function* () {
      const listing = yield* git.text(["ls-tree", "-r", "-z", "--full-tree", commit, "--", ...paths])
      const rows = listing
        .split("\0")
        .filter(Boolean)
        .flatMap((row) => {
          const tab = row.indexOf("\t")
          const [, type, oid] = row.slice(0, tab).split(" ")
          const path = row.slice(tab + 1)
          return type === "blob" && oid && keep(path) ? [{ oid, path }] : []
        })
      return yield* git.readBlobs(rows)
    })
  }

  /** Read selected object IDs from a tree listing without resolving paths again. */
  readBlobs(rows: readonly { oid: string; path: string }[]): Effect.Effect<Blob[], GitError> {
    const git = this
    return Effect.gen(function* () {
      if (!rows.length) return []
      const data = yield* git.run(["cat-file", "--batch"], rows.map((r) => r.oid + "\n").join(""))
      let offset = 0
      const out: Blob[] = []
      for (const { oid, path } of rows) {
        const end = data.indexOf(10, offset)
        const [id, kind, size] = decoder.decode(data.subarray(offset, end)).split(" ")
        const start = end + 1
        const stop = start + Number(size)
        if (id !== oid || kind !== "blob" || data[stop] !== 10)
          return yield* new GitError({ args: ["cat-file", "--batch"], message: `unexpected response for ${path}` })
        out.push({ path, text: decoder.decode(data.subarray(start, stop)) })
        offset = stop + 1
      }
      return out
    })
  }

  /** Each worktree of the repository with the branch it has out, if any. */
  worktrees(): Effect.Effect<{ readonly path: string; readonly head: string | null; readonly branch: string | null }[], GitError> {
    return this.text(["worktree", "list", "--porcelain", "-z"]).pipe(
      Effect.map((out) => {
        const found: { path: string; head: string | null; branch: string | null }[] = []
        let at: { path: string; head: string | null; branch: string | null } | undefined
        for (const field of out.split("\0")) {
          if (field.startsWith("worktree ")) {
            at = { path: field.slice(9), head: null, branch: null }
            found.push(at)
          } else if (at && field.startsWith("HEAD ")) at.head = field.slice(5)
          else if (at && field.startsWith("branch refs/heads/")) at.branch = field.slice("branch refs/heads/".length)
        }
        return found
      }),
    )
  }

  /** The commits of `tip` since `base`, oldest first, that change `path`. */
  commitsTouching(base: string | null, tip: string, path: string): Effect.Effect<string[], GitError> {
    return this.text(["log", "--format=%H", "--reverse", base ? `${base}..${tip}` : tip, "--", path]).pipe(
      Effect.map((out) => out.split("\n").filter(Boolean)),
    )
  }
}
