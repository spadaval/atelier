// `setup`: the three Git hooks that run the installed tracker's
// `atelier check --hook`, and the harness hooks that start a session with
// `atelier status`. Ported from crates/atelier-cli/src/setup.rs
// (docs/design.md, Hooks and the bypass). It writes exactly the files the
// Rust `atelier setup` writes, byte for byte, so either tool's `setup`
// finds the other's hooks its own and changes nothing. Until the cutover the
// hooks run the installed `atelier`, whose `check` holds the rules; then the
// script names the new executable. It writes only inside the repository it
// runs in.
import { Effect } from "effect"
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, statSync, writeSync, chmodSync, unlinkSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { Git, GitError } from "@atelier/core"
import { commonDir } from "./checks.ts"
import { within } from "./worktrees.ts"

/** The Git hooks `setup` installs, each running `atelier check --hook <name>`. */
export const HOOKS = ["pre-commit", "pre-push", "post-checkout"] as const

/** The command the hooks and harness hooks run: the installed tracker until the cutover. */
export const TRACKER = "atelier"

/** The script `setup` writes for the hook `name`. A hook is Atelier's when it is this file, byte for byte, and executable. */
export function hookScript(name: string): string {
  return `#!/bin/sh\nexec ${TRACKER} check --hook ${name} "$@"\n`
}

/** What `setup` did, or why it changed nothing. */
export type SetupResult = { readonly done: true; readonly changed: boolean; readonly said: string } | { readonly done: false; readonly said: string }

function lstat(path: string) {
  try {
    return lstatSync(path)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw e
  }
}

function isOurs(path: string, name: string): boolean {
  const s = lstat(path)
  if (!s?.isFile()) return false
  try {
    return readFileSync(path, "utf8") === hookScript(name)
  } catch {
    return false
  }
}

/** Whether Git would run the hook at `path`: a file, or a link to one, that is executable. */
export function runs(path: string): boolean {
  try {
    const s = statSync(path)
    return s.isFile() && (s.mode & 0o111) !== 0
  } catch {
    return false
  }
}

/** Writes `bytes` to `path` with `mode` in one step: a file written beside it, then renamed over it. */
function replace(path: string, bytes: string, mode: number) {
  const staged = join(dirname(path), `.${Math.random().toString(36).slice(2)}.atelier-setup`)
  const fd = openSync(staged, "wx", mode)
  try {
    writeSync(fd, bytes)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  try {
    chmodSync(staged, mode)
    renameSync(staged, path)
  } catch (e) {
    try {
      unlinkSync(staged)
    } catch {}
    throw e
  }
}

/** The directory Git runs the checkout's hooks from: the clone's shared `hooks`, or where `core.hooksPath` points. */
export function hooksDir(git: Git): Effect.Effect<string, GitError> {
  return git.text(["rev-parse", "--path-format=absolute", "--git-path", "hooks"]).pipe(Effect.map((s) => s.trim()))
}

/** Whether the directory Git runs this clone's hooks from has any of Atelier's. */
export function hooksInstalled(dir: string): Effect.Effect<boolean, GitError> {
  return hooksDir(new Git(dir)).pipe(Effect.map((d) => HOOKS.some((n) => isOurs(join(d, n), n) && runs(join(d, n)))))
}

type Step = "unchanged" | "written" | { kept: boolean }

/**
 * `setup`: Atelier's three hooks in the hooks directory every worktree of the
 * clone shares. A hook it did not write is moved to `<name>.local`, which
 * `check --hook` runs after its own rule; where that name is taken, nothing
 * is changed. Stopped between a move and the write, a second run finds no
 * hook and the kept one in place, and writes Atelier's.
 */
export function setupHooks(dir: string): Effect.Effect<SetupResult, GitError> {
  return Effect.gen(function* () {
    const git = new Git(dir)
    const hooks = yield* hooksDir(git)
    const common = yield* commonDir(git)
    // core.hooksPath can point Git outside the clone, or at a directory of each worktree's own.
    if (!within(hooks, common)) {
      const shared = join(common, "hooks")
      return {
        done: false,
        said: `\`atelier-next setup\` refused; nothing changed.\nGit runs this clone's hooks from ${hooks}, as core.hooksPath says, and setup installs hooks only in the Git directory every worktree of the clone shares.\nCopy any hook this clone needs from there into ${shared}, then run: git config core.hooksPath ${shared} && atelier-next setup`,
      } as const
    }
    const steps: [string, Step][] = []
    const taken: string[] = []
    for (const name of HOOKS) {
      const hook = join(hooks, name)
      const ours = isOurs(hook, name)
      if (ours && runs(hook)) steps.push([name, "unchanged"])
      else if (ours || !lstat(hook)) steps.push([name, "written"])
      else if (lstat(`${hook}.local`)) taken.push(name)
      else steps.push([name, { kept: runs(hook) }])
    }
    if (taken.length)
      return {
        done: false,
        said: `\`atelier-next setup\` refused; nothing changed.\nsetup keeps a hook of this clone's own by moving it to <name>.local, and in ${hooks} that name is taken:\n${taken.map((n) => `  ${n}, and ${n}.local\n`).join("")}For each, put what both files do into <name>.local and remove <name>, then run: atelier-next setup`,
      } as const
    mkdirSync(hooks, { recursive: true })
    for (const [name, step] of steps) {
      const hook = join(hooks, name)
      if (typeof step === "object") renameSync(hook, `${hook}.local`)
      if (step !== "unchanged") replace(hook, hookScript(name), 0o755)
    }
    if (steps.every(([, s]) => s === "unchanged")) return { done: true, changed: false, said: `Atelier's Git hooks are in ${hooks} already; nothing changed.` } as const
    const line = ([name, s]: [string, Step]) =>
      s === "unchanged"
        ? `  ${name}: Atelier's already`
        : s === "written"
          ? `  ${name}: written`
          : s.kept
            ? `  ${name}: written; this clone's own ${name} hook was moved to ${name}.local, and runs after Atelier's rule passes`
            : `  ${name}: written; this clone's own ${name} hook, which is not executable and so did not run, was moved to ${name}.local`
    return { done: true, changed: true, said: `Installed Atelier's Git hooks in ${hooks}, which every worktree of this clone shares:\n${steps.map(line).join("\n")}` } as const
  })
}

export type Harness = "claude" | "codex"

const HARNESS: Record<Harness, { file: string; hooks: readonly (readonly [string, string])[]; what: string }> = {
  // A Stop hook that exits 2 makes Claude Code go on and run it again, so an error of `check` is ended as a plain failure.
  claude: {
    file: ".claude/settings.json",
    hooks: [
      ["SessionStart", `${TRACKER} status`],
      ["Stop", `${TRACKER} check || exit 1`],
    ],
    what: `A Claude Code session started in this repository begins with ${TRACKER} status, and each turn ends with ${TRACKER} check.`,
  },
  // Codex runs a project's SessionStart hooks from .codex/hooks.json, in the form Claude Code's settings use.
  codex: {
    file: ".codex/hooks.json",
    hooks: [["SessionStart", `${TRACKER} status`]],
    what: `A Codex session started in this repository begins with ${TRACKER} status, once Codex trusts the project and you have trusted the hook in its /hooks list.`,
  },
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json }
const isObject = (v: Json | undefined): v is { [k: string]: Json } => typeof v === "object" && v !== null && !Array.isArray(v)

/** `value` with every object's keys in code-point order, as the Rust tool writes JSON. */
function sorted(value: Json): Json {
  if (Array.isArray(value)) return value.map(sorted)
  if (!isObject(value)) return value
  const out: { [k: string]: Json } = {}
  for (const k of Object.keys(value).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) out[k] = sorted(value[k]!)
  return out
}

/**
 * Puts each `(event, command)` of `hooks` into the settings `text`, keeping
 * every other hook there, or says why the file cannot take them. Each
 * command is marked ` # atelier-managed:<event>`, the old tool's marker, so
 * either tool's `setup` replaces the other's hooks; one already in place
 * stays where it is, so a second run changes nothing.
 */
export function mergeHooks(file: string, text: string, hooks: readonly (readonly [string, string])[]): { after: string } | { refused: string } {
  let settings: Json
  if (text === "") settings = {}
  else
    try {
      settings = JSON.parse(text) as Json
    } catch (e) {
      return { refused: `${file} is not valid JSON: ${(e as Error).message}` }
    }
  if (!isObject(settings)) return { refused: `${file} is not an object whose hooks are an object` }
  if (!Object.hasOwn(settings, "hooks")) settings.hooks = {}
  const events = settings.hooks
  if (!isObject(events)) return { refused: `${file} is not an object whose hooks are an object` }
  for (const [event, action] of hooks) {
    const marker = ` # atelier-managed:${event}`
    const command = `${action}${marker}`
    if (!Object.hasOwn(events, event)) events[event] = []
    const groups = events[event]
    if (!Array.isArray(groups)) return { refused: `hooks.${event} in ${file} is not a list` }
    let present = false
    const keep: Json[] = []
    for (const group of groups) {
      const handlers = isObject(group) ? group.hooks : undefined
      if (!Array.isArray(handlers)) return { refused: `an entry of hooks.${event} in ${file} has no hooks list` }
      // Atelier's handlers that are not this one are an older setup's.
      const left = handlers.filter((h) => {
        const c = isObject(h) ? h.command : undefined
        return typeof c !== "string" || !c.endsWith(marker) || c === command
      })
      present ||= left.some((h) => isObject(h) && h.command === command)
      if (left.length === 0 && handlers.length > 0) continue
      ;(group as { [k: string]: Json }).hooks = left
      keep.push(group)
    }
    if (!present) keep.push({ hooks: [{ type: "command", command, timeout: 30 }] })
    events[event] = keep
  }
  return { after: JSON.stringify(sorted(settings), null, 2) + "\n" }
}

/**
 * `setup claude` and `setup codex`: the harness's project hooks that start a
 * session with `status`, and for Claude Code end each turn with `check`,
 * merged into the hook settings the repository has.
 */
export function setupHarness(dir: string, harness: Harness): Effect.Effect<SetupResult, GitError> {
  return Effect.gen(function* () {
    const root = (yield* new Git(dir).text(["rev-parse", "--show-toplevel"])).trim()
    const { file, hooks, what } = HARNESS[harness]
    const refused = (why: string) => ({ done: false, said: `\`atelier-next setup ${harness}\` refused; nothing changed.\n${why}.\nFix ${file}, then run: atelier-next setup ${harness}` }) as const
    const path = join(root, file)
    for (const candidate of [dirname(path), path])
      if (lstat(candidate)?.isSymbolicLink()) return refused(`${relative(root, candidate)} is a symbolic link, which setup would replace with a file`)
    let before = ""
    try {
      before = readFileSync(path, "utf8")
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e
    }
    const merged = mergeHooks(file, before, hooks)
    if ("refused" in merged) return refused(merged.refused)
    if (merged.after === before) return { done: true, changed: false, said: `Atelier's hooks are in ${file} already; nothing changed.\n${what}` } as const
    mkdirSync(dirname(path), { recursive: true })
    // Keep the settings file's mode; a new one gets 0644.
    const mode = lstat(path) ? statSync(path).mode & 0o7777 : 0o644
    let now = ""
    try {
      now = readFileSync(path, "utf8")
    } catch {}
    if (now !== before) return { done: false, said: `\`atelier-next setup ${harness}\` refused; nothing changed.\n${file} changed while setup ran; nothing was written. Run it again.` } as const
    replace(path, merged.after, mode)
    return { done: true, changed: true, said: `Wrote Atelier's hooks into ${file}, keeping every other hook there.\n${what}\nCommit ${file} so that every clone has it.` } as const
  })
}
