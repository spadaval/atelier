// What a change declares in its own `atelier.ts`: a branch's, a merged tree's,
// the index's or the checkout's. `declaredIn` is the one function that answers
// it, and with `mayRunChange` (`trust.ts`) the one place that knows the answer
// comes from running the file. Every caller takes the data and nothing else,
// so another way of getting it changes these two alone.
//
// What it gives never judges the change itself: the base's project does
// (`projectAtBase`). It tells an added component from a moved or deleted one,
// and a file that would not load once merged.
import { Effect } from "effect"
import type { ConfigError } from "./base.ts"
import type { Git, GitError } from "./git.ts"
import { type SourceFiles, digestOf, readModules } from "./project-files.ts"
import { type Declared, orDoesNotLoad, runModules } from "./project.ts"
import { type Env, mayRunChange } from "./trust.ts"

/**
 * What `files` declare, or undefined where they hold no `atelier.ts`. Where
 * that file and everything it imports are `base`'s byte for byte, `base`
 * answers and nothing of the change runs. `base` is null only where the base
 * has no project. A file that throws, hangs or exports anything else is a
 * `DoesNotLoad` naming `files.where`.
 */
export function declaredIn(git: Git, base: Declared | null, files: SourceFiles, env: Env): Effect.Effect<Declared | undefined, GitError | ConfigError> {
  return Effect.gen(function* () {
    const modules = yield* orDoesNotLoad(readModules(files), files.where)
    if (!modules) return undefined
    if (base && digestOf(modules) === base.digest) return base
    yield* mayRunChange(git, files.where, env)
    return yield* runModules(modules, files.where)
  })
}
