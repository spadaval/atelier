// The child process that runs a repository's `atelier.ts` and leaves its
// default export's data where `loadProject` (@atelier/core) reads it. Both
// executables enter here before they load anything else.
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { ANSWER_FILE, type Answer, EVALUATE, KINDS, PROJECT_FILE } from "@atelier/core/evaluation"
import { registerSdk } from "./sdk.ts"

const isPlain = (v: object) => [Object.prototype, null].includes(Object.getPrototypeOf(v))

/** `v` as JSON can carry it. Anything it cannot is refused by name, since dropping it would read as never written. */
function data(v: unknown, at: string): unknown {
  if (v === null || typeof v === "string" || typeof v === "boolean" || Number.isFinite(v)) return v
  if (Array.isArray(v)) return v.map((x, i) => data(x, `${at}[${i}]`))
  if (typeof v === "object" && isPlain(v)) return Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (x === undefined ? [] : [[k, data(x, `${at}.${k}`)]])))
  throw new Error(`${at} is ${typeof v === "object" ? `a ${v.constructor?.name ?? "non-plain"} object` : typeof v === "number" ? String(v) : `of type ${typeof v}`}, where a project holds plain data`)
}

/** Evaluates the project in `dir`; `kinds` is `KINDS` when it imports the workflow SDK. */
export async function evaluateProject(dir: string, kinds?: string): Promise<never> {
  let answer: Answer
  try {
    await registerSdk(kinds === KINDS)
    const mod = (await import(pathToFileURL(join(dir, PROJECT_FILE)).href)) as { default?: unknown }
    const def = mod.default
    if (def === undefined) throw new Error("it has no default export: write `export default defineProject({ … })`")
    if (typeof def !== "object" || def === null || Array.isArray(def) || !isPlain(def)) throw new Error("its default export is not a project: write `export default defineProject({ … })`")
    // `atelier eval` alone reads the kinds, whose values are code.
    const { workflows: _, ...policy } = def as Record<string, unknown>
    answer = { project: data(policy, "its default export") }
  } catch (e) {
    answer = { error: e instanceof Error ? e.message : String(e) }
  }
  writeFileSync(join(dir, ANSWER_FILE), JSON.stringify(answer))
  // The project may have left a timer or a socket open.
  process.exit(0)
}

if (import.meta.main && process.argv[2] === EVALUATE) await evaluateProject(process.argv[3]!, process.argv[4])
