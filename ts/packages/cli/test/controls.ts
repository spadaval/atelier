// Negative controls for the pre-commit hook's record rules and the pre-push
// hook's rule for a base with no forge: removes each
// guard in turn, runs only the test files that cover it, and puts the guard
// back. Every guard must make a named test fail when removed; the run exits
// non-zero naming any that does not. ../../delivery/test/run-controls.ts
// says how a run is judged.
//
//   bun test/controls.ts           (from ts/packages/cli)
//   bun test/controls.ts --texts   only checks each guard's text is in its file once, in seconds
import { join } from "node:path"
import { type Guard, runControls } from "../../delivery/test/run-controls.ts"

const HOOKS = "test/hooks.test.ts"
const READER = "../core/test/reader.test.ts"
const PRE_PUSH = "test/pre-push.test.ts"

const guards: readonly Guard[] = [
  { name: "the hook's validity rule", file: "src/hooks.ts", guarded: "for (const p of validate(snap.items, snap.missions, snap.unreadReviews))", removed: "for (const p of [] as { file: string; field: string; message: string }[])", tests: [HOOKS] },
  { name: "a review that does not read drops only itself when read for validation", file: "../core/src/repository.ts", guarded: "if (!lenient) throw name ? e : new RecordProblem(problem)", removed: "throw name ? e : new RecordProblem(problem)", tests: [HOOKS] },
  { name: "a mission with a conditional plan review is kept for validation", file: "../core/src/repository.ts", guarded: "const conditional = !lenient && reviews.find(", removed: "const conditional = reviews.find(", tests: [HOOKS] },
  { name: "validate's conditional plan review check", file: "../core/src/validate.ts", guarded: "if (r.review.verdict === \"conditional\") problems.push(", removed: "if (false) problems.push(", tests: [HOOKS] },
  { name: "validate's Outcome check", file: "../core/src/validate.ts", guarded: "if (section(mission.body, 2, \"Outcome\") === undefined) problems.push(", removed: "if (false) problems.push(", tests: [HOOKS] },
  { name: "validate's Goal check", file: "../core/src/validate.ts", guarded: "if (section(item.body, 2, \"Goal\") === undefined) problem(", removed: "if (false) problem(", tests: [HOOKS] },
  { name: "validate's blocked_by check", file: "../core/src/validate.ts", guarded: "for (const blocker of item.blockedBy) if (!items.has(blocker))", removed: "for (const blocker of item.blockedBy) if (false)", tests: [HOOKS] },
  { name: "the schema version read from its decoded TOML key", file: "../core/src/records.ts", guarded: "const version = topLevelSource(text, \"schema_version\")", removed: "const version = /^[ \\t]*schema_version[ \\t]*=[ \\t]*([^\\s#]+)/m.exec(text)?.[1]", tests: [READER] },
  { name: "pre-push passes only the merges merge recorded", file: "src/hooks.ts", guarded: "if (!landed.has(commit)) out.push(", removed: "if (false) out.push(", tests: [PRE_PUSH] },
  { name: "pre-push refuses a push that drops the remote's commits", file: "src/hooks.ts", guarded: "if (!fresh && (yield* git.exec([...STORED, \"merge-base\", \"--is-ancestor\", remote, local])).code !== 0) out.push(", removed: "if (false) out.push(", tests: [PRE_PUSH] },
  { name: "pre-push refuses a shallow clone", file: "src/hooks.ts", guarded: "if ((yield* git.text([\"rev-parse\", \"--is-shallow-repository\"])).trim() === \"true\")", removed: "if (false)", tests: [PRE_PUSH] },
  { name: "pre-push refuses a remote tip this clone does not hold", file: "src/hooks.ts", guarded: "if (!fresh && (yield* git.exec([...STORED, \"cat-file\", \"-e\", `${remote}^{commit}`])).code !== 0) {", removed: "if (false) {", tests: [PRE_PUSH] },
  { name: "pre-push reads history without replacement refs", file: "src/hooks.ts", guarded: 'const STORED = ["--no-replace-objects"]', removed: "const STORED: string[] = []", tests: [PRE_PUSH] },
  { name: "pre-push refuses a grafts file", file: "src/hooks.ts", guarded: "if (existsSync(grafts)) return [", removed: "if (false) return [", tests: [PRE_PUSH] },
  { name: "pre-push refuses every base move with a forge named", file: "src/hooks.ts", guarded: "if (config.forgeRemote !== null)\n          return {", removed: "if (false)\n          return {", tests: [PRE_PUSH] },
  { name: "merge takes back the record of a merge that did not land", file: "../delivery/src/merge.ts", guarded: "yield* forgetLanded(g, commit).pipe(Effect.ignore)", removed: "void forgetLanded", tests: [PRE_PUSH] },
]

runControls(join(import.meta.dir, ".."), guards)
