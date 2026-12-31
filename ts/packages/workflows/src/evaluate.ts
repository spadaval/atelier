// The child process that runs a repository's `atelier.ts` and leaves what it
// gave where @atelier/core reads it: its default export's data
// (`loadProject`), or one handler's answer to a task (`runHandler`). Both
// executables enter here before they load anything else, and a handler runs
// nowhere else.
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import type { Task } from "@atelier/core/define"
import { ANSWER_FILE, type Answer, EVALUATE, HANDLE, HANDLERS, type HandlerName, KINDS, PROJECT_FILE } from "@atelier/core/evaluation"
import { registerSdk } from "./sdk.ts"

/** An object literal: not a promise, an error, an array or a class instance, any of which could hide what it holds. */
const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && [Object.prototype, null].includes(Object.getPrototypeOf(v))

const describe = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "an array" : typeof v === "object" ? `a ${v.constructor?.name ?? "non-plain"} object` : typeof v === "number" ? String(v) : `of type ${typeof v}`)

/** `v` as JSON can carry it. Anything it cannot is refused by name, since dropping it would read as never written. */
function data(v: unknown, at: string): unknown {
  if (v === null || typeof v === "string" || typeof v === "boolean" || Number.isFinite(v)) return v
  if (Array.isArray(v)) return Array.from(v, (x, i) => data(x, `${at}[${i}]`))
  if (isPlain(v)) return Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (x === undefined ? [] : [[k, data(x, `${at}.${k}`)]])))
  throw new Error(`${at} is ${describe(v)}, where only plain data can be`)
}

/** The names of a project's `handlers`, none of which is called. One that is there and no function is refused, so a handler that was lost never reads as one never written. */
function handlerNames(handlers: unknown): HandlerName[] {
  if (handlers === undefined) return []
  // `import * as handlers` gives a module, which holds what it exports as an object does.
  if (!isPlain(handlers) && Object.prototype.toString.call(handlers) !== "[object Module]") throw new Error(`its \`handlers\` is ${describe(handlers)}; it is an object with any of ${HANDLERS.join(", ")}`)
  for (const [k, v] of Object.entries(handlers as object)) {
    if (!(HANDLERS as readonly string[]).includes(k)) throw new Error(`it has an unknown handler \`${k}\`; the handlers are ${HANDLERS.join(", ")}`)
    if (typeof v !== "function") throw new Error(`its \`${k}\` handler is ${describe(v)}, not a function`)
  }
  return HANDLERS.filter((k) => Object.hasOwn(handlers as object, k))
}

/** What the module `mod` declares as its project, as data. The record kinds are left out: `atelier eval` alone reads them, and their values are code. */
export function projectData(mod: { readonly default?: unknown }): Record<string, unknown> {
  const def = mod.default
  if (def === undefined) throw new Error("it has no default export: write `export default defineProject({ … })`")
  if (!isPlain(def)) throw new Error("its default export is not a project: write `export default defineProject({ … })`")
  const { workflows: _, handlers, ...policy } = def
  return { ...(data(policy, "its default export") as object), handlers: handlerNames(handlers) }
}

/** What the module's handler for `task` returns. */
function handled(mod: { readonly default?: unknown }, task: Task): Record<string, unknown> {
  const { handlers } = projectData(mod) as { handlers: HandlerName[] }
  if (!handlers.includes(task.kind)) throw new Error(`it has no ${task.kind} handler, though it had one when it was first read`)
  const handler = (mod.default as { handlers: Record<HandlerName, (task: Task) => unknown> }).handlers[task.kind]
  let out: unknown
  try {
    out = handler(task)
  } catch (e) {
    throw new Error(`its ${task.kind} handler threw: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (out instanceof Promise) throw new Error(`its ${task.kind} handler returned a promise; handlers are synchronous`)
  if (!isPlain(out)) throw new Error(`its ${task.kind} handler returned a value that is ${describe(out)}, not a plain object`)
  return data(out, `what its ${task.kind} handler returned`) as Record<string, unknown>
}

/** Evaluates the project in `dir`. `flags` holds `KINDS` when it imports the workflow SDK, and `HANDLE` when a handler is to be called. */
export async function evaluateProject(dir: string, ...flags: readonly string[]): Promise<never> {
  let answer: Answer
  try {
    const task = flags.includes(HANDLE) ? (JSON.parse(await Bun.stdin.text()) as Task) : undefined
    await registerSdk(flags.includes(KINDS))
    const mod = (await import(pathToFileURL(join(dir, PROJECT_FILE)).href)) as { default?: unknown }
    answer = { gave: task ? handled(mod, task) : projectData(mod) }
  } catch (e) {
    answer = { error: e instanceof Error ? e.message : String(e) }
  }
  writeFileSync(join(dir, ANSWER_FILE), JSON.stringify(answer))
  // The project may have left a timer or a socket open.
  process.exit(0)
}

if (import.meta.main && process.argv[2] === EVALUATE) await evaluateProject(process.argv[3]!, ...process.argv.slice(4))
