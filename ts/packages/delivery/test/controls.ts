// Negative controls for delivery: removes each guard of setup, prune, the
// merge's cleanup and publish in turn, runs only the test files that cover
// it, and puts the guard back. Every guard must make a named test in its
// files fail when removed; the run exits non-zero naming any that does not.
// test/run-controls.ts says how a run is judged.
//
//   bun test/controls.ts           (from ts/packages/delivery)
//   bun test/controls.ts --texts   only checks each guard's text is in its file once, in seconds
//
// With ATELIER_BASELINE set, setup's tests also compare with the Rust tool.
import { join } from "node:path"
import { type Guard, runControls } from "./run-controls.ts"

// The test files a guard can name.
const PRUNE = "test/prune.test.ts"
const INTERRUPTED = "test/interrupted.test.ts"
const SETUP = "test/setup.test.ts"
const FORGE = "test/forge.test.ts"
const PUBLISH = "test/publish.test.ts"

const guards: readonly Guard[] = [
  // Which branches landed.
  { name: "a branch the base does not hold", file: "src/prune.ts", guarded: "if (!merged || branch === view.config.baseBranch", removed: "if (branch === view.config.baseBranch", tests: [PRUNE] },
  { name: "the base, whatever its name", file: "src/prune.ts", guarded: " || branch === view.config.baseBranch || branch.startsWith(\"t3/\")) return false", removed: " || branch.startsWith(\"t3/\")) return false", tests: [PRUNE] },
  { name: "the harness's t3/ branches", file: "src/prune.ts", guarded: " || branch.startsWith(\"t3/\")) return false", removed: ") return false", tests: [PRUNE] },
  { name: "a backlog branch's merge", file: "src/prune.ts", guarded: "return tip !== view.baseTip && parents.has(tip)", removed: "return true", tests: [PRUNE] },
  { name: "a record finished on the base", file: "src/prune.ts", guarded: "if (item) return [\"done\", \"dropped\"].includes(statusOnBase(item.item.status))", removed: "if (item) return true", tests: [PRUNE] },
  { name: "a mission finished on the base", file: "src/prune.ts", guarded: "return mission !== undefined && [\"done\", \"dropped\"].includes(mission.mission.status)", removed: "return mission !== undefined", tests: [PRUNE] },
  // Which checkouts are kept.
  { name: "the main checkout", file: "src/prune.ts", guarded: "if (main) return { kept: \"main checkout\" }", removed: "", tests: [PRUNE] },
  { name: "the current checkout", file: "src/prune.ts", guarded: "|| (e.invoking !== undefined && within(e.invoking, w.path))) return { kept: \"current checkout\" }", removed: ") return { kept: \"current checkout\" }", tests: [PRUNE] },
  { name: "a locked checkout", file: "src/prune.ts", guarded: "if (w.locked !== null) return { kept: `locked", removed: "if (false) return { kept: `locked", tests: [PRUNE] },
  { name: "a private checkout", file: "src/prune.ts", guarded: "if (within(w.path, e.common)) return { kept: \"a private", removed: "if (false) return { kept: \"a private", tests: [PRUNE] },
  { name: "the harness's and caches' places", file: "src/prune.ts", guarded: "if (protectedPlace(w.path, e.home)) return", removed: "if (false) return", tests: [PRUNE] },
  { name: "no home directory", file: "src/prune.ts", guarded: "  if (!home) return true", removed: "  if (!home) return false", tests: [PRUNE] },
  { name: "a checkout that is not there", file: "src/prune.ts", guarded: "if (!isDir(w.path)) return { kept: \"unavailable checkout\" }", removed: "", tests: [PRUNE] },
  { name: "a moved checkout", file: "src/prune.ts", guarded: "if (real(w.path) !== w.path) return { kept: \"worktree path has moved\" }", removed: "", tests: [PRUNE] },
  { name: "a registration that does not match", file: "src/prune.ts", guarded: "if (top.code !== 0 || real(new TextDecoder().decode(top.stdout).trim()) !== w.path || real(itsCommon) !== real(e.common)) return", removed: "if (false) return", tests: [INTERRUPTED] },
  { name: "a branch with no landing evidence", file: "src/prune.ts", guarded: "if (!b?.landed || b.tip !== w.head) return", removed: "if (false) return", tests: [PRUNE] },
  { name: "a detached HEAD outside the base", file: "src/prune.ts", guarded: "} else if (!w.detached || !w.head || !(yield* e.git.isAncestor(w.head, e.view.baseTip)) || !(yield* e.held(w.head))) return { kept: \"HEAD is outside the base history\" }", removed: "}", tests: [PRUNE] },
  { name: "a process working there", file: "src/prune.ts", guarded: "    if (pids?.length) return { kept: `in use", removed: "    if (false) return { kept: `in use", tests: [PRUNE] },
  { name: "a Git operation under way", file: "src/prune.ts", guarded: "    if (op) return { kept: `Git operation in progress", removed: "    if (false) return { kept: `Git operation in progress", tests: [PRUNE] },
  { name: "unsaved work", file: "src/prune.ts", guarded: "    if (d.unsaved.length) return { kept: d.unsaved.join", removed: "    if (false) return { kept: d.unsaved.join", tests: [PRUNE] },
  // What is checked again just before a removal.
  { name: "a checkout that moved meanwhile", file: "src/prune.ts", guarded: "if (now.head !== w.head || now.branch !== w.branch) return { kept: \"checkout moved during inspection\" }", removed: "", tests: [PRUNE] },
  { name: "a process that started meanwhile", file: "src/prune.ts", guarded: "return yield* judge(e, now, main, processesIn([w.path]))", removed: "return yield* judge(e, now, main, e.using)", tests: [PRUNE] },
  { name: "the last judgment of a user's checkout", file: "src/prune.ts", guarded: "const final: Final = yield* last(e, w, i === 0)", removed: "const final: Final = judged; yield* last(e, w, i === 0)", tests: [PRUNE] },
  // Which branches are kept.
  { name: "a kept checkout's branch", file: "src/prune.ts", guarded: "        if (w.branch) held.add(w.branch)\n        worktrees.push", removed: "        worktrees.push", tests: [PRUNE] },
  { name: "a branch a rebase reserved", file: "src/prune.ts", guarded: "    const held = reservedBranches(e.common)\n\n", removed: "    const held = new Set<string>()\n\n", tests: [PRUNE] },
  { name: "a branch checked out meanwhile", file: "src/prune.ts", guarded: ".some((w) => w.branch === branch) || reservedBranches(e.common).has(branch)) kept = \"checked out\"", removed: ".some(() => false)) kept = \"checked out\"", tests: [PRUNE] },
  { name: "a branch moved meanwhile", file: "src/prune.ts", guarded: "`refs/heads/${branch}`, tip])", removed: "`refs/heads/${branch}`])", tests: [PRUNE] },
  // The forge's merge (atelier-00p7) ends with the same cleanup, after its catch-up, first and when run again.
  { name: "the cleanup after the forge's merge", file: "src/merge.ts", guarded: "return { ...m, cleanup: [...m.cleanup, ...(yield* afterMerge(dir))] } satisfies Merged", removed: "return m", tests: [FORGE], filter: "atelier-65c9" },
  { name: "the cleanup when the forge already merged", file: "src/merge.ts", guarded: "      const done = [...(yield* cleanup(g, branch, head, baseRef)), ...(yield* afterMerge(dir))]\n      return {", removed: "      const done = yield* cleanup(g, branch, head, baseRef)\n      return {", tests: [FORGE], filter: "atelier-65c9" },
  // A local base the catch-up left behind (atelier-00p7) holds nothing new yet.
  { name: "a branch the local base lacks", file: "src/prune.ts", guarded: "r.merged && (yield* held(r.tip))", removed: "r.merged", tests: [FORGE], filter: "atelier-65c9" },
  { name: "a detached checkout the local base lacks", file: "src/prune.ts", guarded: " || !(yield* e.held(w.head))) return", removed: ") return", tests: [FORGE], filter: "atelier-65c9" },
  { name: "the cleanup after a merge", file: "src/merge.ts", guarded: "    const done = [...(yield* cleanup(g, branch, head, baseRef)), ...(yield* afterMerge(dir))]\n    return {", removed: "    const done = yield* cleanup(g, branch, head, baseRef)\n    return {", tests: [INTERRUPTED] },
  // The lock and the base.
  { name: "an anchored base for --apply", file: "src/prune.ts", guarded: "if (apply && !e.view.base?.anchored)", removed: "if (false)", tests: [PRUNE] },
  { name: "the merge lock for --apply", file: "src/prune.ts", guarded: "return withLock(new Git(dir), inventory(dir, options, true), options.lockWait)", removed: "return inventory(dir, options, true)", tests: [PRUNE] },
  // What a checkout holds.
  { name: "ignored local files", file: "src/worktrees.ts", guarded: "if (!disposable(file)) unsaved.push", removed: "if (false) unsaved.push", tests: [PRUNE] },
  { name: "build output goes", file: "src/worktrees.ts", guarded: "return parts.slice(0, -1).some((d) => BUILD.has(d))", removed: "return false", tests: [PRUNE] },
  { name: "untracked files", file: "src/worktrees.ts", guarded: "} else if (xy === \"??\") unsaved.push(`untracked ${file}`)", removed: "} else if (xy === \"??\") {}", tests: [PRUNE] },
  { name: "missing files lose nothing", file: "src/worktrees.ts", guarded: "else if (/^[ D][ D]$/.test(xy)) missing.push(file)", removed: "", tests: [INTERRUPTED] },
  { name: "changed files", file: "src/worktrees.ts", guarded: "else unsaved.push(`uncommitted ${file}`)", removed: "else {}", tests: [PRUNE] },
  { name: "files Git skips checking", file: "src/worktrees.ts", guarded: "if (flag === \"S\" || (flag >= \"a\" && flag <= \"z\")) unsaved.push", removed: "if (false) unsaved.push", tests: [PRUNE] },
  { name: "processes found by their files", file: "src/worktrees.ts", guarded: "      if (within(target, p)) {", removed: "      if (false) {", tests: [PRUNE] },
  // A merge's checkout a killed merge left.
  { name: "a merge checkout's name", file: "src/worktrees.ts", guarded: "return !name.includes(sep) && LEFTOVER.some((p) => name.startsWith(p) && /^\\d+$/.test(name.slice(p.length)))", removed: "return true", tests: [PRUNE] },
  { name: "a lock someone put on a leftover", file: "src/worktrees.ts", guarded: "if (w.locked !== null && w.locked !== \"initializing\") return", removed: "if (false) return", tests: [INTERRUPTED] },
  { name: "a leftover's link gone", file: "src/worktrees.ts", guarded: "if (top.code !== 0 || real(new TextDecoder().decode(top.stdout).trim()) !== real(w.path)) return", removed: "if (false) return", tests: [INTERRUPTED] },
  { name: "a process in a leftover", file: "src/worktrees.ts", guarded: "    const busy = inUse(w.path)\n    if (busy) return { kept: busy }\n", removed: "", tests: [INTERRUPTED] },
  { name: "a Git operation in a leftover", file: "src/worktrees.ts", guarded: "    if (op) return { kept: `a Git operation is under way there", removed: "    if (false) return { kept: `a Git operation is under way there", tests: [INTERRUPTED] },
  { name: "a commit made in a leftover", file: "src/worktrees.ts", guarded: "    if (only.length) return { kept: `it holds", removed: "    if (false) return { kept: `it holds", tests: [INTERRUPTED] },
  { name: "a commit in a leftover's reflog", file: "src/worktrees.ts", guarded: "...(log.code === 0 ? new TextDecoder().decode(log.stdout).split(\"\\n\") : [])", removed: "", tests: [INTERRUPTED] },
  { name: "an amended trial merge", file: "src/worktrees.ts", guarded: "return rebuilt.code === 0 && new TextDecoder().decode(rebuilt.stdout).trim() === tree", removed: "return true", tests: [INTERRUPTED] },
  { name: "the current checkout among leftovers", file: "src/worktrees.ts", guarded: "if (protect.some((p) => within(p, w.path) || within(p, real(w.path) ?? w.path))) return { kept: \"current checkout\" }", removed: "", tests: [INTERRUPTED] },
  { name: "an unregistered leftover", file: "src/worktrees.ts", guarded: "        out.push({ path, kept: \"Git has not registered it", removed: "        if (false) out.push({ path, kept: \"Git has not registered it", tests: [INTERRUPTED] },
  { name: "unsaved work in a leftover's last read", file: "src/worktrees.ts", guarded: "    if (d.unsaved.length) return { kept: d.unsaved.join(\", \") }\n    return { force: lockForce", removed: "    return { force: lockForce", tests: [INTERRUPTED] },
  { name: "a leftover judged again before it goes", file: "src/worktrees.ts", guarded: "      const last = yield* judgeLeftover(git, l.path, common, guard)", removed: "      const last: Final = l", tests: [INTERRUPTED] },
  { name: "only a merge's registrations", file: "src/worktrees.ts", guarded: "for (const w of all) if (isMergeCheckout(w, common)) out.push", removed: "for (const w of all) if (true) out.push", tests: [PRUNE] },
  { name: "a leftover someone switched to a branch", file: "src/worktrees.ts", guarded: "if (!w || !isMergeCheckout(w, common)) return { kept:", removed: "if (!w) return { kept:", tests: [INTERRUPTED] },
  // setup.
  { name: "a hooks path outside the clone", file: "src/setup.ts", guarded: "if (!within(hooks, common)) {", removed: "if (false) {", tests: [SETUP] },
  { name: "a kept hook's name taken", file: "src/setup.ts", guarded: "else if (lstat(`${hook}.local`)) taken.push(name)", removed: "", tests: [SETUP] },
  { name: "Atelier's hook is left as it is", file: "src/setup.ts", guarded: "if (ours && runs(hook)) steps.push([name, \"unchanged\"])", removed: "if (false) steps.push([name, \"unchanged\"])", tests: [SETUP] },
  { name: "a hook of the clone's own is kept", file: "src/setup.ts", guarded: "else if (ours || !lstat(hook)) steps.push([name, \"written\"])", removed: "else if (true) steps.push([name, \"written\"])", tests: [SETUP] },
  { name: "a hook that is not executable", file: "src/setup.ts", guarded: "return s.isFile() && (s.mode & 0o111) !== 0", removed: "return s.isFile()", tests: [SETUP] },
  { name: "a symbolic link for settings", file: "src/setup.ts", guarded: "if (lstat(candidate)?.isSymbolicLink()) return refused(", removed: "if (false) return refused(", tests: [SETUP] },
  { name: "settings that are not an object", file: "src/setup.ts", guarded: "if (!isObject(settings)) return { refused:", removed: "if (false) return { refused:", tests: [SETUP] },
  { name: "hooks that are not an object", file: "src/setup.ts", guarded: "if (!isObject(events)) return { refused:", removed: "if (false) return { refused:", tests: [SETUP] },
  { name: "an event that is not a list", file: "src/setup.ts", guarded: "if (!Array.isArray(groups)) return { refused:", removed: "if (false) return { refused:", tests: [SETUP] },
  { name: "a group with no hooks list", file: "src/setup.ts", guarded: "if (!Array.isArray(handlers)) return { refused:", removed: "if (false) return { refused:", tests: [SETUP] },
  { name: "an older setup's handler", file: "src/setup.ts", guarded: "return typeof c !== \"string\" || !c.endsWith(marker) || c === command", removed: "return true", tests: [SETUP] },
  { name: "a hook already in place", file: "src/setup.ts", guarded: "if (!present) keep.push(", removed: "keep.push(", tests: [SETUP] },
  { name: "keys in the Rust tool's order", file: "src/setup.ts", guarded: "return { after: JSON.stringify(sorted(settings), null, 2)", removed: "return { after: JSON.stringify(settings, null, 2)", tests: [SETUP] },
  { name: "a null hooks object", file: "src/setup.ts", guarded: "if (!Object.hasOwn(settings, \"hooks\")) settings.hooks = {}", removed: "settings.hooks ??= {}", tests: [SETUP] },
  { name: "a null event list", file: "src/setup.ts", guarded: "if (!Object.hasOwn(events, event)) events[event] = []", removed: "events[event] ??= []", tests: [SETUP] },
  { name: "the settings file's mode", file: "src/setup.ts", guarded: "const mode = lstat(path) ? statSync(path).mode & 0o7777 : 0o644", removed: "const mode = 0o644", tests: [SETUP] },
  // publish (atelier-tjyv): the guards its Report names, and those of its two review rounds.
  { name: "ownership by branch", file: "src/publish.ts", guarded: "if (o.branch !== branch) return { owned: false as const, why:", removed: "if (false) return { owned: false as const, why:", tests: [PUBLISH] },
  { name: "the ownership record's schema", file: "src/publish.ts", guarded: "if (v.schema !== SCHEMA || typeof v.branch !== \"string\")", removed: "if (typeof v.branch !== \"string\")", tests: [PUBLISH] },
  { name: "the publish lock", file: "src/publish.ts", guarded: "return fd === undefined ? Effect.fail(new Locked(", removed: "return false ? Effect.fail(new Locked(", tests: [PUBLISH] },
  { name: "finalRead's dirt check", file: "src/publish.ts", guarded: "if (dirt.length) return { keep: `${path} holds uncommitted", removed: "if (false) return { keep: `${path} holds uncommitted", tests: [PUBLISH] },
  { name: "finalRead's operation check", file: "src/publish.ts", guarded: "if (op) return { keep: `${path} is in the middle of a Git operation (${op})` }", removed: "", tests: [PUBLISH] },
  { name: "finalRead's head the base holds", file: "src/publish.ts", guarded: "if (!(yield* git.isAncestor(w.head, baseTip))) return { keep:", removed: "if (false) return { keep:", tests: [PUBLISH] },
  { name: "never-wrote detection", file: "src/publish.ts", guarded: "    if ((yield* git.isAncestor(tip, baseTip)) && !(yield* landedAt(git, tip, baseTip))) {", removed: "    if (false) {", tests: [PUBLISH] },
  { name: "taking the base in", file: "src/publish.ts", guarded: "    if (!(yield* git.isAncestor(tip, baseTip)) && !(yield* git.isAncestor(baseTip, tip))) {", removed: "    if (false) {", tests: [PUBLISH] },
  { name: "removal on refusal", file: "src/publish.ts", guarded: "        if (\"remove\" in f) yield* remove(s.git, f.remove)\n        return yield* Effect.fail(r.failure)", removed: "        return yield* Effect.fail(r.failure)", tests: [PUBLISH] },
  { name: "the mission close refusal", file: "src/publish.ts", guarded: "if (c.kind === \"close\" && s.work.mission(c.id) && !s.work.item(c.id))", removed: "if (false)", tests: [PUBLISH] },
  { name: "a clone ahead of the forge", file: "src/publish.ts", guarded: "      if (theirs !== s.view.baseTip)\n", removed: "      if (false)\n", tests: [PUBLISH] },
  { name: "records only", file: "src/publish.ts", guarded: "if (!planning(file)) problems.push(", removed: "if (false) problems.push(", tests: [PUBLISH] },
  { name: "staged and unstaged at once", file: "src/publish.ts", guarded: "else if (xy !== \"??\" && xy[0] !== \" \" && xy[1] !== \" \") problems.push(", removed: "else if (false) problems.push(", tests: [PUBLISH] },
  { name: "a partly staged batch", file: "src/publish.ts", guarded: "else if (anyStaged && !staged(row)) problems.push(", removed: "else if (false) problems.push(", tests: [PUBLISH] },
  { name: "unfinished items", file: "src/publish.ts", guarded: "if (unfinished.length) return yield* keep(", removed: "if (false) return yield* keep(", tests: [PUBLISH] },
  { name: "trimming", file: "src/publish.ts", guarded: "      if (trimmed !== text) writeFileSync(join(path, p), trimmed)\n", removed: "", tests: [PUBLISH] },
  { name: "nothing to publish", file: "src/publish.ts", guarded: "      if ((yield* s.git.isAncestor(head, s.view.baseTip)) && !(yield* landedAt(s.git, head, s.view.baseTip)))\n        return", removed: "      if (false)\n        return", tests: [PUBLISH] },
  { name: "removal after landing", file: "src/publish.ts", guarded: "\"remove\" in f ? yield* remove(git, f.remove) : `Kept the private checkout ${path}: ${f.keep}. Resume", removed: "false ? yield* remove(git, f.remove) : `Kept the private checkout ${path}: ${f.keep}. Resume", tests: [PUBLISH] },
  { name: "the detached path", file: "src/publish.ts", guarded: "    if (!w?.branch || !tip) {", removed: "    if (false) {", tests: [PUBLISH] },
  { name: "ownership on resume", file: "src/publish.ts", guarded: "if (!o.owned) return yield* no(refusal(\"branch\", \"human\", `${o.why}, so publish will not act on it", removed: "if (false) return yield* no(refusal(\"branch\", \"human\", `${o.why}, so publish will not act on it", tests: [PUBLISH] },
  { name: "the backlog-branch rule", file: "src/publish.ts", guarded: "if (!branch || branch === config.baseBranch || n?.kind !== \"backlog\")", removed: "if (!branch)", tests: [PUBLISH] },
  { name: "a private checkout without ownership", file: "src/publish.ts", guarded: "if (w && w.path.startsWith(common + \"/\")) return yield* no(", removed: "if (false) return yield* no(", tests: [PUBLISH] },
  { name: "land's branch check", file: "src/publish.ts", guarded: "    if (w.branch !== branch)\n      return yield* keep(", removed: "    if (false)\n      return yield* keep(", tests: [PUBLISH] },
  { name: "the batch's checkout check", file: "src/publish.ts", guarded: "if (held.length) return yield* keep(new Refused(action, held), null)", removed: "if (false) return yield* keep(new Refused(action, held), null)", tests: [PUBLISH] },
  { name: "the regular-file check", file: "src/publish.ts", guarded: "if (odd.length) return yield* keep(", removed: "if (false) return yield* keep(", tests: [PUBLISH] },
  { name: "the operation check before a write", file: "src/publish.ts", guarded: "    if (op) return [refusal(\"unfinished\"", removed: "    if (false) return [refusal(\"unfinished\"", tests: [PUBLISH] },
  // Not here: unwritable's branch check. land and bare publish each read the
  // checkout's branch just before it, so only a switch between the two reads
  // reaches it, and no test stages that race.
  { name: "the trim list read again after the batch (2-kbbr.4)", file: "src/publish.ts", guarded: "yield* commitTrimmed(w.path, now, \"Trim published records\")", removed: "yield* commitTrimmed(w.path, committed, \"Trim published records\")", tests: [PUBLISH] },
]

runControls(join(import.meta.dir, ".."), guards)
