// Negative controls for setup and prune: removes each guard in turn, runs
// their tests, and puts the guard back. Every guard must make a test fail
// when removed; the script exits non-zero naming any that does not.
//
//   bun test/controls.ts        (from ts/packages/delivery)
//   bun test/controls.ts --texts   only checks each guard's text is in its file once, in seconds
//
// With ATELIER_BASELINE set, setup's tests also compare with the Rust tool.
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const here = join(import.meta.dir, "..")
const TESTS = ["test/prune.test.ts", "test/interrupted.test.ts", "test/setup.test.ts"]
const FORGE_TEST = ["test/forge.test.ts", "-t", "atelier-65c9"]

/** A guard: its file, the text that guards, and that text with the guard removed. */
const guards: readonly (readonly [name: string, file: string, guarded: string, removed: string, tests?: readonly string[]])[] = [
  // Which branches landed.
  ["a branch the base does not hold", "src/prune.ts", "if (!merged || branch === view.config.baseBranch", "if (branch === view.config.baseBranch"],
  ["the base, whatever its name", "src/prune.ts", ' || branch === view.config.baseBranch || branch.startsWith("t3/")) return false', ' || branch.startsWith("t3/")) return false'],
  ["the harness's t3/ branches", "src/prune.ts", ' || branch.startsWith("t3/")) return false', ") return false"],
  ["a backlog branch's merge", "src/prune.ts", "return tip !== view.baseTip && parents.has(tip)", "return true"],
  ["a record finished on the base", "src/prune.ts", 'if (item) return ["done", "dropped"].includes(statusOnBase(item.item.status))', "if (item) return true"],
  ["a mission finished on the base", "src/prune.ts", 'return mission !== undefined && ["done", "dropped"].includes(mission.mission.status)', "return mission !== undefined"],
  // Which checkouts are kept.
  ["the main checkout", "src/prune.ts", 'if (main) return { kept: "main checkout" }', ""],
  ["the current checkout", "src/prune.ts", '|| (e.invoking !== undefined && within(e.invoking, w.path))) return { kept: "current checkout" }', ') return { kept: "current checkout" }'],
  ["a locked checkout", "src/prune.ts", "if (w.locked !== null) return { kept: `locked", "if (false) return { kept: `locked"],
  ["a private checkout", "src/prune.ts", 'if (within(w.path, e.common)) return { kept: "a private', 'if (false) return { kept: "a private'],
  ["the harness's and caches' places", "src/prune.ts", 'if (protectedPlace(w.path, e.home)) return', "if (false) return"],
  ["no home directory", "src/prune.ts", "  if (!home) return true", "  if (!home) return false"],
  ["a checkout that is not there", "src/prune.ts", 'if (!isDir(w.path)) return { kept: "unavailable checkout" }', ""],
  ["a moved checkout", "src/prune.ts", 'if (real(w.path) !== w.path) return { kept: "worktree path has moved" }', ""],
  ["a registration that does not match", "src/prune.ts", 'if (top.code !== 0 || real(new TextDecoder().decode(top.stdout).trim()) !== w.path || real(itsCommon) !== real(e.common)) return', "if (false) return"],
  ["a branch with no landing evidence", "src/prune.ts", "if (!b?.landed || b.tip !== w.head) return", "if (false) return"],
  ["a detached HEAD outside the base", "src/prune.ts", '} else if (!w.detached || !w.head || !(yield* e.git.isAncestor(w.head, e.view.baseTip)) || !(yield* e.held(w.head))) return { kept: "HEAD is outside the base history" }', "}"],
  ["a process working there", "src/prune.ts", "    if (pids?.length) return { kept: `in use", "    if (false) return { kept: `in use"],
  ["a Git operation under way", "src/prune.ts", "    if (op) return { kept: `Git operation in progress", "    if (false) return { kept: `Git operation in progress"],
  ["unsaved work", "src/prune.ts", "    if (d.unsaved.length) return { kept: d.unsaved.join", "    if (false) return { kept: d.unsaved.join"],
  // What is checked again just before a removal.
  ["a checkout that moved meanwhile", "src/prune.ts", 'if (now.head !== w.head || now.branch !== w.branch) return { kept: "checkout moved during inspection" }', ""],
  ["a process that started meanwhile", "src/prune.ts", "return yield* judge(e, now, main, processesIn([w.path]))", "return yield* judge(e, now, main, e.using)"],
  ["the last judgment of a user's checkout", "src/prune.ts", "const final: Final = yield* last(e, w, i === 0)", "const final: Final = judged; yield* last(e, w, i === 0)"],
  // Which branches are kept.
  ["a kept checkout's branch", "src/prune.ts", "        if (w.branch) held.add(w.branch)\n        worktrees.push", "        worktrees.push"],
  ["a branch a rebase reserved", "src/prune.ts", "    const held = reservedBranches(e.common)\n\n", "    const held = new Set<string>()\n\n"],
  ["a branch checked out meanwhile", "src/prune.ts", '.some((w) => w.branch === branch) || reservedBranches(e.common).has(branch)) kept = "checked out"', ".some(() => false)) kept = \"checked out\""],
  ["a branch moved meanwhile", "src/prune.ts", '`refs/heads/${branch}`, tip])', "`refs/heads/${branch}`])"],
  // The forge's merge (atelier-00p7) ends with the same cleanup, after its catch-up, first and when run again.
  ["the cleanup after the forge's merge", "src/merge.ts", "return { ...m, cleanup: [...m.cleanup, ...(yield* afterMerge(dir))] } satisfies Merged", "return m", FORGE_TEST],
  ["the cleanup when the forge already merged", "src/merge.ts", "      const done = [...(yield* cleanup(g, branch, head, baseRef)), ...(yield* afterMerge(dir))]\n      return {", "      const done = yield* cleanup(g, branch, head, baseRef)\n      return {", FORGE_TEST],
  // A local base the catch-up left behind (atelier-00p7) holds nothing new yet.
  ["a branch the local base lacks", "src/prune.ts", "r.merged && (yield* held(r.tip))", "r.merged", FORGE_TEST],
  ["a detached checkout the local base lacks", "src/prune.ts", " || !(yield* e.held(w.head))) return", ") return", FORGE_TEST],
  ["the cleanup after a merge", "src/merge.ts", "    const done = [...(yield* cleanup(g, branch, head, baseRef)), ...(yield* afterMerge(dir))]\n    return {", "    const done = yield* cleanup(g, branch, head, baseRef)\n    return {"],
  // The lock and the base.
  ["an anchored base for --apply", "src/prune.ts", "if (apply && !e.view.base?.anchored)", "if (false)"],
  ["the merge lock for --apply", "src/prune.ts", "return withLock(new Git(dir), inventory(dir, options, true), options.lockWait)", "return inventory(dir, options, true)"],
  // What a checkout holds.
  ["ignored local files", "src/worktrees.ts", "if (!disposable(file)) unsaved.push", "if (false) unsaved.push"],
  ["build output goes", "src/worktrees.ts", "return parts.slice(0, -1).some((d) => BUILD.has(d))", "return false"],
  ["untracked files", "src/worktrees.ts", '} else if (xy === "??") unsaved.push(`untracked ${file}`)', '} else if (xy === "??") {}'],
  ["missing files lose nothing", "src/worktrees.ts", "else if (/^[ D][ D]$/.test(xy)) missing.push(file)", ""],
  ["changed files", "src/worktrees.ts", "else unsaved.push(`uncommitted ${file}`)", "else {}"],
  ["files Git skips checking", "src/worktrees.ts", 'if (flag === "S" || (flag >= "a" && flag <= "z")) unsaved.push', "if (false) unsaved.push"],
  ["processes found by their files", "src/worktrees.ts", "      if (within(target, p)) {", "      if (false) {"],
  // A merge's checkout a killed merge left.
  ["a merge checkout's name", "src/worktrees.ts", "return !name.includes(sep) && LEFTOVER.some((p) => name.startsWith(p) && /^\\d+$/.test(name.slice(p.length)))", "return true"],
  ["a lock someone put on a leftover", "src/worktrees.ts", 'if (w.locked !== null && w.locked !== "initializing") return', "if (false) return"],
  ["a leftover's link gone", "src/worktrees.ts", "if (top.code !== 0 || real(new TextDecoder().decode(top.stdout).trim()) !== real(w.path)) return", "if (false) return"],
  ["a process in a leftover", "src/worktrees.ts", "    const busy = inUse(w.path)\n    if (busy) return { kept: busy }\n", ""],
  ["a Git operation in a leftover", "src/worktrees.ts", "    if (op) return { kept: `a Git operation is under way there", "    if (false) return { kept: `a Git operation is under way there"],
  ["a commit made in a leftover", "src/worktrees.ts", "    if (only.length) return { kept: `it holds", "    if (false) return { kept: `it holds"],
  ["a commit in a leftover's reflog", "src/worktrees.ts", '...(log.code === 0 ? new TextDecoder().decode(log.stdout).split("\\n") : [])', ""],
  ["an amended trial merge", "src/worktrees.ts", 'return rebuilt.code === 0 && new TextDecoder().decode(rebuilt.stdout).trim() === tree', "return true"],
  ["the current checkout among leftovers", "src/worktrees.ts", 'if (protect.some((p) => within(p, w.path) || within(p, real(w.path) ?? w.path))) return { kept: "current checkout" }', ""],
  ["an unregistered leftover", "src/worktrees.ts", '        out.push({ path, kept: "Git has not registered it', '        if (false) out.push({ path, kept: "Git has not registered it'],
  ["unsaved work in a leftover's last read", "src/worktrees.ts", "    if (d.unsaved.length) return { kept: d.unsaved.join(\", \") }\n    return { force: lockForce", "    return { force: lockForce"],
  ["a leftover judged again before it goes", "src/worktrees.ts", "      const last = yield* judgeLeftover(git, l.path, common, guard)", "      const last: Final = l"],
  ["only a merge's registrations", "src/worktrees.ts", "for (const w of all) if (isMergeCheckout(w, common)) out.push", "for (const w of all) if (true) out.push"],
  ["a leftover someone switched to a branch", "src/worktrees.ts", "if (!w || !isMergeCheckout(w, common)) return { kept:", "if (!w) return { kept:"],
  // setup.
  ["a hooks path outside the clone", "src/setup.ts", "if (!within(hooks, common)) {", "if (false) {"],
  ["a kept hook's name taken", "src/setup.ts", "else if (lstat(`${hook}.local`)) taken.push(name)", ""],
  ["Atelier's hook is left as it is", "src/setup.ts", 'if (ours && runs(hook)) steps.push([name, "unchanged"])', 'if (false) steps.push([name, "unchanged"])'],
  ["a hook of the clone's own is kept", "src/setup.ts", 'else if (ours || !lstat(hook)) steps.push([name, "written"])', 'else if (true) steps.push([name, "written"])'],
  ["a hook that is not executable", "src/setup.ts", "return s.isFile() && (s.mode & 0o111) !== 0", "return s.isFile()"],
  ["a symbolic link for settings", "src/setup.ts", "if (lstat(candidate)?.isSymbolicLink()) return refused(", "if (false) return refused("],
  ["settings that are not an object", "src/setup.ts", "if (!isObject(settings)) return { refused:", "if (false) return { refused:"],
  ["hooks that are not an object", "src/setup.ts", "if (!isObject(events)) return { refused:", "if (false) return { refused:"],
  ["an event that is not a list", "src/setup.ts", "if (!Array.isArray(groups)) return { refused:", "if (false) return { refused:"],
  ["a group with no hooks list", "src/setup.ts", "if (!Array.isArray(handlers)) return { refused:", "if (false) return { refused:"],
  ["an older setup's handler", "src/setup.ts", 'return typeof c !== "string" || !c.endsWith(marker) || c === command', "return true"],
  ["a hook already in place", "src/setup.ts", "if (!present) keep.push(", "keep.push("],
  ["keys in the Rust tool's order", "src/setup.ts", "return { after: JSON.stringify(sorted(settings), null, 2)", "return { after: JSON.stringify(settings, null, 2)"],
  ["a null hooks object", "src/setup.ts", 'if (!Object.hasOwn(settings, "hooks")) settings.hooks = {}', "settings.hooks ??= {}"],
  ["a null event list", "src/setup.ts", "if (!Object.hasOwn(events, event)) events[event] = []", "events[event] ??= []"],
  ["the settings file's mode", "src/setup.ts", "const mode = lstat(path) ? statSync(path).mode & 0o7777 : 0o644", "const mode = 0o644"],
]

const missed: string[] = []
const textsOnly = process.argv.includes("--texts")
for (const [name, rel, guarded, removed, tests = TESTS] of guards) {
  const file = join(here, rel)
  const text = readFileSync(file, "utf8")
  const count = text.split(guarded).length - 1
  if (count !== 1) {
    missed.push(`${name}: its text is in ${rel} ${count} times, not once`)
    console.log(`TEXT: ${name}`)
    continue
  }
  if (textsOnly) continue
  writeFileSync(file, text.replace(guarded, removed))
  let failed: boolean
  try {
    failed = Bun.spawnSync(["bun", "test", ...tests], { cwd: here, stdout: "ignore", stderr: "ignore" }).exitCode !== 0
  } finally {
    writeFileSync(file, text)
  }
  console.log(`${failed ? "caught" : "MISSED"}: ${name}`)
  if (!failed) missed.push(`${name}: no test fails without it`)
}
if (missed.length) {
  console.error(`\n${missed.length} guard(s) not covered:\n${missed.map((m) => `- ${m}`).join("\n")}`)
  process.exit(1)
}
console.log(textsOnly ? `Every one of the ${guards.length} guards' texts is in its file once.` : `\nEvery one of the ${guards.length} guards is caught by a test.`)
