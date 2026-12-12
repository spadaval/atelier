// `check --hook <name>`: what the Git hooks `setup` writes run, so a clone set
// up by either tool keeps committing and pushing once `atelier` is this build.
// Each runs this build's rule for its hook and then the clone's own hook,
// which `setup` kept as `<name>.local`, with Git's arguments and input, as
// the Rust tool does (crates/atelier-cli/src/check.rs).
//
// The rules are a part of the Rust tool's, and each hook says what it leaves
// out (atelier-b5ms ports or drops the rest):
// - pre-commit checks the component descriptors the index holds, as `check
//   --staged` does. It does not validate the staged records or the status
//   changes they make.
// - pre-push refuses a push that moves the base, which only `merge` moves.
//   The Rust tool lets a base with no forge receive its own merge commits;
//   this one refuses those too, since its `merge` moves the base without a
//   hook. `ATELIER_SKIP="<reason>"` passes it.
// - post-checkout prints nothing and never fails; the Rust tool prints
//   `status` on a branch switch.
import { Effect } from "effect"
import { Git, SKIP_VARIABLE, openRepository } from "@atelier/core"
import { HOOKS, hooksDir, runs } from "@atelier/delivery"
import { closeSync, openSync, readSync } from "node:fs"
import { join } from "node:path"
import { checkDescriptors, descriptorText } from "./components.ts"

export type HookName = (typeof HOOKS)[number]

export const isHook = (name: string): name is HookName => (HOOKS as readonly string[]).includes(name)

const ZERO = /^0+$/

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
    if (name === "pre-commit") {
      const d = yield* checkDescriptors(git, { kind: "index" })
      if (d.problems.length) return { out: `The commit is refused by Atelier's pre-commit hook.\n${descriptorText(d)}`, code: 1 }
    } else {
      stdin = yield* Effect.promise(input)
      const config = (yield* openRepository(repo)).config
      const target = `refs/heads/${config.baseBranch}`
      const moves = stdin
        .split("\n")
        .filter(Boolean)
        .some((line) => {
          const [, local = "", remoteRef = "", remote = ""] = line.split(" ")
          return remoteRef === target && !ZERO.test(local) && local !== remote
        })
      if (moves && !env[SKIP_VARIABLE])
        return {
          out: `The push is refused by Atelier's pre-push hook: it moves ${config.baseBranch}, which only \`atelier merge\` moves. Push your own branch instead; to pass this on purpose, put ATELIER_SKIP="<reason>" in front of the push.`,
          code: 1,
        }
    }
    const failed = yield* kept(git, name, args, stdin)
    return failed ? { out: `The clone's own ${name} hook, kept as ${name}.local, refused: ${failed}.`, code: 1 } : { out: "", code: 0 }
  })
}

/** Runs the clone's own hook `<name>.local` where Git would run it, and says how it failed, if it did. */
function kept(git: Git, name: HookName, args: readonly string[], input: string | undefined) {
  return Effect.gen(function* () {
    const path = join(yield* hooksDir(git), `${name}.local`)
    if (!runs(path)) return undefined
    // Git runs a script with no `#!` line through the shell; so does this.
    const command = shebang(path) ? [path, ...args] : ["/bin/sh", path, ...args]
    const code = yield* Effect.tryPromise({
      try: () => {
        const p = Bun.spawn(command, { cwd: git.root, stdin: input === undefined ? "inherit" : new TextEncoder().encode(input), stdout: "inherit", stderr: "inherit" })
        return p.exited
      },
      catch: (e) => new Error(`it could not start: ${e instanceof Error ? e.message : String(e)}`),
    })
    return code === 0 ? undefined : `it exited with ${code}`
  })
}

function shebang(path: string): boolean {
  const fd = openSync(path, "r")
  try {
    const head = Buffer.alloc(2)
    return readSync(fd, head, 0, 2, 0) === 2 && head.toString() === "#!"
  } finally {
    closeSync(fd)
  }
}
