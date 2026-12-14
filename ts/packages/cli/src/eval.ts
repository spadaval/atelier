// Opt-in `atelier eval` command: evaluates inline TypeScript expressions,
// statement sequences, or `--file script.ts` against the accepted base's
// trusted `atelier.ts` workflows and helpers, reading and writing work in the
// current checkout's `.atelier/work/` without staging, committing, or
// publishing Git changes.
import { Effect } from "effect"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import vm from "node:vm"
import { ConfigError, Git, GitError, identity, readable } from "@atelier/core"
import * as workflowsApi from "@atelier/workflows"
import {
  DEFAULT_WORK_DIR,
  WorkflowRefusalError,
  inspectProject,
  inspectWorkflow,
  isWorkflowRefusalError,
  isWorkflowValue,
  openProject,
  type ConditionEvaluation,
  type CreateItemInput,
  type ItemInspection,
  type ProjectStore,
  type Role,
  type State,
  type StateBaseData,
  type StateIdOf,
  type Workflow,
  type WorkflowCollection,
  type WorkflowsMap,
  type WorkItem,
  type WriteOptions,
} from "@atelier/workflows"
import { collectTopLevelDeclaredNames, rewriteModuleSpecifiers } from "./eval-js.ts"
import {
  EVAL_VIRTUAL_NAMESPACE,
  cleanTempPaths,
  ensureEvalSdkPlugin,
  loadTrustedProject,
  registerEvalVirtualModule,
  rewriteSdkSpecifier,
  type EvalLoadFailure,
  type LoadedProjectSource,
} from "./eval-loader.ts"

export const EVAL_COMMANDS = ["eval"] as const

export const EVAL_BUILTIN_NAMES = [
  "store",
  "workflows",
  "collections",
  "actor",
  "inspect",
  "project",
  "api",
  "item",
  "itemId",
  "workflow",
  "collection",
] as const

const EVAL_BUILTIN_SET = new Set<string>(EVAL_BUILTIN_NAMES)

export const EVAL_HELP = `Opt-in project workflows (atelier.ts and .atelier/work/, separate from v3 records):
  eval [<ID>] '<code>' [--actor A]
                                 run inline TypeScript against the accepted base's atelier.ts
  eval [<ID>] --file <PATH> [--actor A]
                                 run a TypeScript script file against the accepted base's atelier.ts
                                 (requires \`atelier trust\`; accepted project code and caller code both
                                 run with your process privileges; writes only to .atelier/work/ and
                                 never stages, commits or publishes; \`atelier eval --help\` for details)`

export const EVAL_DETAIL_HELP = `atelier eval: run TypeScript against the accepted base's atelier.ts and .atelier/work/.

Usage:
  atelier eval '<code>' [options]
  atelier eval <ID> '<code>' [options]
  atelier eval --file <PATH> [options]
  atelier eval <ID> --file <PATH> [options]

Options:
  -f, --file PATH   evaluate a TypeScript script file instead of inline code
  --actor ID        actor identity for this run (default: --thread or Atelier thread identity)
  --thread ID       same as --actor when --actor is omitted
  --repo DIR        checkout path (default: current directory)
  --json            print a structured JSON result envelope
  -h, --help        show this help

Opt-in boundary vs. v3 commands:
  Ordinary v3 commands (status, show, list, check, start, submit, merge, ...) do not load
  atelier.ts or read .atelier/work/. Only \`atelier eval\` opts in to project workflows.

Trust and privileges:
  - Accepted project code (atelier.ts and its statically discoverable transitive relative
    local imports: .ts, .tsx, .mts, .js, .jsx, .mjs, .json, extensionless, .js/.jsx -> .ts/.tsx,
    and /index.*) is loaded strictly from the anchored accepted base commit once this clone
    trusts the repository (\`atelier trust\` or ATELIER_TRUST_EXTENSIONS=1). Branch and dirty
    working-tree edits to atelier.ts or its helpers do not take effect until accepted on the
    base. Dynamic runtime relative imports (e.g. \`import(variable)\`) are not materialized and
    never fall back to the working tree.
  - Caller-specified code (inline '<code>' or --file <PATH>) is explicitly chosen by you.
  - Both trusted project code and caller-specified code execute with your user's normal
    process privileges (no sandbox).

Bindings in scope:
  store             ProjectStore opened on the checkout's .atelier/work/ for the current actor
  workflows         map of workflows exported by atelier.ts
  collections       map of workflow type -> typed WorkflowCollection (store.collection(type))
  actor             resolved current actor string
  inspect           read-only inspection: inspect() -> item inspection (with <ID>) or project
                    graph (without <ID>); inspect(workflow) -> workflow graph;
                    inspect(id, actor?) -> item eligibility, evidence, or invalid-item problems
  project           frozen object with every export of atelier.ts (always available on collision)
  api               the @atelier/workflows public module namespace (Schema, WorkflowRefusalError, ...)
  item              live WorkItem handle for <ID> when given and valid; undefined otherwise.
                    Provides item.update(patch, options?) and item.transition(toState, patch?, options?)
                    delegating directly to the observed public store. Property reads (item.id,
                    item.status, item.data, ...) stay current after writes through item, store, or
                    collections in the same script, and display/serialize as a clean WorkItem snapshot.
  itemId            the <ID> string when given; undefined otherwise
  workflow          the item's Workflow when <ID> is given and its type is registered; else undefined
  collection        the item's WorkflowCollection when <ID> is given and registered; else undefined
  <named exports>   ordinary named exports of atelier.ts (helpers, workflows, constants), scoped
                    locally to caller code without overwriting host JavaScript globals

Collisions:
  Built-in binding names above always win in top-level scope and are never overwritten.
  Any colliding named export from atelier.ts remains reachable on \`project.<name>\`
  (and colliding names are listed in \`--json\`). \`workflows\` matches the project's workflows map.
  In \`--file\` ES modules, the script's own top-level imports and declarations win over injected
  bindings while \`export default (ctx) => ...\` still receives the full bindings object.

Code modes and result display:
  - Inline expressions (including object literals like '{ a: 1 }'), statement sequences
    (returning either an explicit \`return\` value or the final expression statement's value),
    and --file script.ts (plain scripts or ES modules with \`import\` / \`export default\`)
    are supported.
  - Text output: undefined prints nothing; strings print verbatim; scalars print via String();
    Dates print ISO strings; JSON-safe values print pretty JSON; functions/circular/non-JSON
    values print with Bun.inspect.
  - --json prints { ok, hasResult, result?, actor, source, itemId?, collisions?, completedWrites }.

Durability and Git:
  Each successful create, update, or transition persists immediately to .atelier/work/ and
  survives a later uncaught refusal or exception (no rollback). Invalid items stay inspectable
  with inspect() / store.problems() and refuse writes until manually repaired. \`atelier eval\`
  never stages, commits, or publishes Git changes.

Exit statuses:
  0  evaluation succeeded (including when a script catches a refusal)
  1  refusal or failure (unanchored base, missing atelier.ts, untrusted clone, load error,
     unknown item ID, unreadable --file, syntax error, uncaught WorkflowRefusalError, runtime error)
  2  CLI usage error`

export class EvalUsageError extends Error {}

export interface EvalCliValues {
  readonly repo: string
  readonly actor?: string | undefined
  readonly thread?: string | undefined
  readonly file?: string | undefined
  readonly at?: string | undefined
  readonly workflow?: string | undefined
  readonly json: boolean
}

export interface CompletedWrite {
  readonly action: "create" | "update" | "transition"
  readonly id: string
  readonly type: string
  readonly status: string
  readonly actor: string
}

type Out = { out: string; code: number }
type Print = (json: unknown, text: () => string) => string

const JS_RESERVED = new Set([
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "implements",
  "import",
  "in",
  "instanceof",
  "interface",
  "let",
  "new",
  "null",
  "package",
  "private",
  "protected",
  "public",
  "return",
  "static",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "yield",
  "arguments",
  "eval",
  "undefined",
  "NaN",
  "Infinity",
])

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/
const isBindableIdentifier = (name: string): boolean => IDENT.test(name) && !JS_RESERVED.has(name)

// Preserve bare expression statements (e.g. `const x = 1; x`) so completion values work.
const tsEvalTranspiler = new Bun.Transpiler({ loader: "ts", deadCodeElimination: false })
const tsxEvalTranspiler = new Bun.Transpiler({ loader: "tsx", deadCodeElimination: false })
const jsEvalTranspiler = new Bun.Transpiler({ loader: "js", deadCodeElimination: false })
const jsxEvalTranspiler = new Bun.Transpiler({ loader: "jsx", deadCodeElimination: false })

function evalTranspilerFor(filePath?: string): Bun.Transpiler {
  if (!filePath) return tsEvalTranspiler
  if (filePath.endsWith(".tsx")) return tsxEvalTranspiler
  if (filePath.endsWith(".jsx")) return jsxEvalTranspiler
  if (filePath.endsWith(".js") || filePath.endsWith(".mjs") || filePath.endsWith(".cjs")) return jsEvalTranspiler
  return tsEvalTranspiler
}

const WORK_ITEM_SNAPSHOT_KEYS = [
  "id",
  "type",
  "status",
  "data",
  "body",
  "createdAt",
  "updatedAt",
  "createdBy",
  "updatedBy",
  "history",
] as const

export interface EvalItemHandle<Data = unknown, Status extends string = string> extends WorkItem<Data, Status> {
  update(patch: Readonly<Record<string, unknown>>, options?: WriteOptions): WorkItem
  transition<To extends State<any, any, any, any>>(
    toState: To,
    patch?: Partial<StateBaseData<To>>,
    options?: WriteOptions,
  ): WorkItem<StateBaseData<To>, StateIdOf<To>>
}

function createLiveEvalItem(
  getCurrent: () => WorkItem,
  store: ProjectStore<WorkflowsMap>,
  id: string,
): EvalItemHandle {
  const handle: Record<string | symbol, unknown> = {}
  for (const key of WORK_ITEM_SNAPSHOT_KEYS) {
    Object.defineProperty(handle, key, {
      get: () => getCurrent()[key],
      enumerable: true,
      configurable: false,
    })
  }
  Object.defineProperty(handle, "update", {
    value: function update(patch: Readonly<Record<string, unknown>>, options?: WriteOptions) {
      return store.update(id, patch, options)
    },
    enumerable: false,
    writable: false,
    configurable: false,
  })
  Object.defineProperty(handle, "transition", {
    value: function transition<To extends State<any, any, any, any>>(
      toState: To,
      patch?: Partial<StateBaseData<To>>,
      options?: WriteOptions,
    ) {
      return store.transition(id, toState as any, patch as any, options) as WorkItem<StateBaseData<To>, StateIdOf<To>>
    },
    enumerable: false,
    writable: false,
    configurable: false,
  })
  const inspectCustom = () => getCurrent()
  Object.defineProperty(handle, Symbol.for("nodejs.util.inspect.custom"), {
    value: inspectCustom,
    enumerable: false,
    writable: false,
    configurable: false,
  })
  Object.defineProperty(handle, Symbol.for("Bun.inspect.custom"), {
    value: inspectCustom,
    enumerable: false,
    writable: false,
    configurable: false,
  })
  return Object.freeze(handle) as unknown as EvalItemHandle
}

class EvalSyntaxError extends Error {
  constructor(
    readonly source: string,
    message: string,
  ) {
    super(message)
    this.name = "EvalSyntaxError"
  }
}

let slotSeq = 0
let moduleEvalSeq = 0

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  )
}

type ItemSyncCallback = (item: WorkItem) => void

function observeCollection<
  Data,
  Owner extends string,
  States extends Record<string, State<any, Owner, any, Data>>,
  Roles extends Record<string, Role<any, Owner, any, any>>,
>(
  raw: WorkflowCollection<Data, Owner, States, Roles>,
  writes: CompletedWrite[],
  onItemSync?: ItemSyncCallback,
): WorkflowCollection<Data, Owner, States, Roles> {
  const record = (action: CompletedWrite["action"], item: WorkItem<Data, States[keyof States]["id"]>) => {
    writes.push({ action, id: item.id, type: item.type, status: item.status, actor: item.updatedBy })
    onItemSync?.(item)
    return item
  }
  return {
    get type() {
      return raw.type
    },
    get workflow() {
      return raw.workflow
    },
    get actor() {
      return raw.actor
    },
    create(input: CreateItemInput<Data, States[keyof States]>) {
      return record("create", raw.create(input))
    },
    read(id: string) {
      const found = raw.read(id)
      if (found) onItemSync?.(found)
      return found
    },
    list() {
      return raw.list()
    },
    update(id: string, patch: Partial<Data>, options?: WriteOptions) {
      return record("update", raw.update(id, patch, options))
    },
    transition<To extends States[keyof States]>(
      id: string,
      to: To,
      patch?: Partial<Data>,
      options?: WriteOptions,
    ) {
      return record("transition", raw.transition(id, to, patch, options))
    },
    inspect(id: string, actor?: string) {
      return raw.inspect(id, actor)
    },
  }
}

function observeStore<W extends WorkflowsMap>(
  raw: ProjectStore<W>,
  writes: CompletedWrite[],
  onItemSync?: ItemSyncCallback,
): ProjectStore<W> {
  const record = <T extends WorkItem>(action: CompletedWrite["action"], item: T): T => {
    writes.push({ action, id: item.id, type: item.type, status: item.status, actor: item.updatedBy })
    onItemSync?.(item)
    return item
  }
  const wrapped: ProjectStore<W> = {
    get root() {
      return raw.root
    },
    get workDir() {
      return raw.workDir
    },
    get actor() {
      return raw.actor
    },
    get workflows() {
      return raw.workflows
    },
    as(actor: string) {
      return observeStore(raw.as(actor), writes, onItemSync)
    },
    for(workflow) {
      return observeCollection(raw.for(workflow), writes, onItemSync)
    },
    collection(type) {
      return observeCollection(raw.collection(type) as WorkflowCollection<any, any, any, any>, writes, onItemSync) as any
    },
    create(type, input) {
      return record("create", raw.create(type, input))
    },
    get(id: string) {
      const found = raw.get(id)
      if (found) onItemSync?.(found)
      return found
    },
    read(target: any, id: string) {
      const found = raw.read(target, id)
      if (found) onItemSync?.(found)
      return found
    },
    list(target?: any) {
      return target === undefined ? raw.list() : raw.list(target)
    },
    update(id: string, patch: Readonly<Record<string, unknown>>, options?: WriteOptions) {
      return record("update", raw.update(id, patch, options))
    },
    transition(id: string, to: any, patch?: any, options?: WriteOptions) {
      return record("transition", raw.transition(id, to, patch, options)) as any
    },
    inspect(id: string, actor?: string) {
      return raw.inspect(id, actor)
    },
    inspectAll(actor?: string) {
      return raw.inspectAll(actor)
    },
    problems(actor?: string) {
      return raw.problems(actor)
    },
    view() {
      return raw.view()
    },
    itemDir(id: string) {
      return raw.itemDir(id)
    },
    itemPath(id: string) {
      return raw.itemPath(id)
    },
    bodyPath(id: string) {
      return raw.bodyPath(id)
    },
    resolveFile(id: string, relativePath: string) {
      return raw.resolveFile(id, relativePath)
    },
  }
  return wrapped
}

function formatBuildOrSyntaxError(err: unknown): string {
  if (err && typeof err === "object") {
    const pos = (err as { position?: { line?: number; column?: number; lineText?: string } }).position
    const msg = err instanceof Error ? err.message : String((err as { message?: unknown }).message ?? err)
    if (pos && typeof pos.line === "number") {
      const col = typeof pos.column === "number" ? `:${pos.column + 1}` : ""
      const snippet = typeof pos.lineText === "string" && pos.lineText.trim() ? `\n  ${pos.lineText.trimEnd()}` : ""
      return `line ${pos.line}${col}: ${msg}${snippet}`
    }
    return msg
  }
  return String(err)
}

function uniqueSlotVar(keys: readonly string[], seq: number): string {
  const keySet = new Set(keys)
  let candidate = `__atelier_eval_ctx_${seq}`
  let n = 0
  while (keySet.has(candidate)) {
    candidate = `__atelier_eval_ctx_${seq}_${++n}`
  }
  return candidate
}

async function evaluateScriptSource(
  source: string,
  filename: string,
  bindings: Readonly<Record<string, unknown>>,
  isInline: boolean,
  transpiler: Bun.Transpiler = tsEvalTranspiler,
): Promise<unknown> {
  const keys = Object.keys(bindings)
  const values = keys.map((k) => bindings[k])

  // 1. Try single-expression mode (handles object literals like `{ a: 1 }` and simple expressions).
  let exprFn: ((...args: unknown[]) => unknown) | undefined
  try {
    const exprJs = transpiler.transformSync(`(\n${source}\n)`).trim()
    if (exprJs.length > 0) {
      exprFn = new Function(...keys, `"use strict";\nreturn (\n${exprJs.replace(/;$/, "")}\n)`) as (
        ...args: unknown[]
      ) => unknown
    }
  } catch {
    exprFn = undefined
  }
  if (exprFn) {
    const raw = exprFn(...values)
    return isThenable(raw) ? await raw : raw
  }

  // 2. Transpile as statement sequence.
  let stmtJs: string
  let scanned: ReturnType<Bun.Transpiler["scan"]> | undefined
  try {
    scanned = transpiler.scan(source)
    stmtJs = transpiler.transformSync(source)
  } catch (err) {
    throw new EvalSyntaxError(filename, formatBuildOrSyntaxError(err))
  }

  if (isInline && scanned && (scanned.imports.length > 0 || scanned.exports.length > 0)) {
    throw new EvalSyntaxError(
      filename,
      "inline `atelier eval` code cannot use `import` or `export` statements; use the injected bindings (`api`, `project`, `store`, `workflows`, `collections`, `inspect`, `actor`, and named project exports) or run a module file with `--file <path>`",
    )
  }

  // 3. Try ECMAScript completion-value execution in the same realm (no top-level `return`).
  // Fetch the bindings object in an outer block where neither `globalThis` nor `Symbol` is
  // declared, then destructure injected names in a middle block so project exports named
  // `Symbol`, `globalThis`, `Date`, `Object`, etc. never trigger TDZ errors or overwrite globals.
  const seq = ++slotSeq
  const slotName = `__atelier_eval_bindings_${seq}_${Math.random().toString(36).slice(2)}`
  const slotSym = Symbol.for(slotName)
  const ctxVar = uniqueSlotVar(keys, seq)
  const wrappedScript =
    keys.length > 0
      ? `"use strict";\n{\nconst ${ctxVar} = globalThis[Symbol.for(${JSON.stringify(slotName)})];\n{\nconst { ${keys.join(", ")} } = ${ctxVar};\n{\n${stmtJs}\n}\n}\n}`
      : `"use strict";\n{\n${stmtJs}\n}`
  const lineOffset = keys.length > 0 ? -6 : -2

  let compiledScript: vm.Script | undefined
  let vmSyntaxErr: unknown
  try {
    compiledScript = new vm.Script(wrappedScript, { filename, lineOffset })
  } catch (err) {
    vmSyntaxErr = err
  }

  if (compiledScript) {
    ;(globalThis as Record<symbol, unknown>)[slotSym] = bindings
    try {
      const raw = compiledScript.runInThisContext()
      return isThenable(raw) ? await raw : raw
    } finally {
      delete (globalThis as Record<symbol, unknown>)[slotSym]
    }
  }

  // 4. Fallback to function-body mode for explicit top-level `return` statements.
  let bodyFn: ((...args: unknown[]) => unknown) | undefined
  try {
    bodyFn = new Function(...keys, `"use strict";\n{\n${stmtJs}\n}`) as (...args: unknown[]) => unknown
  } catch (fnErr) {
    throw new EvalSyntaxError(filename, formatBuildOrSyntaxError(fnErr ?? vmSyntaxErr))
  }
  const raw = bodyFn(...values)
  return isThenable(raw) ? await raw : raw
}

function isCompileSyntaxError(err: unknown): boolean {
  if (err instanceof EvalSyntaxError) return true
  if (err && typeof err === "object") {
    const name = (err as { name?: unknown }).name
    if (name === "BuildMessage") return true
  }
  return false
}

function resolveLocalDiskFile(fromFile: string, specifier: string): string | undefined {
  const base = resolve(dirname(fromFile), specifier)
  const candidates: string[] = [base]
  if (base.endsWith(".js")) {
    candidates.push(`${base.slice(0, -3)}.ts`, `${base.slice(0, -3)}.tsx`)
  } else if (base.endsWith(".jsx")) {
    candidates.push(`${base.slice(0, -4)}.tsx`)
  } else if (base.endsWith(".mjs")) {
    candidates.push(`${base.slice(0, -4)}.mts`)
  } else if (base.endsWith(".cjs")) {
    candidates.push(`${base.slice(0, -4)}.cts`)
  }
  for (const ext of [".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs", ".json"]) {
    candidates.push(`${base}${ext}`)
  }
  for (const idx of ["/index.ts", "/index.tsx", "/index.mts", "/index.js", "/index.jsx", "/index.mjs"]) {
    candidates.push(`${base}${idx}`)
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      try {
        if (statSync(candidate).isFile()) return candidate
      } catch {
        // ignore unreadable candidate
      }
    }
  }
  return undefined
}

function fileNeedsSdkRewrite(absPath: string, memo: Map<string, boolean>, visiting = new Set<string>()): boolean {
  const cached = memo.get(absPath)
  if (cached !== undefined) return cached
  if (absPath.endsWith(".json") || visiting.has(absPath)) return false
  visiting.add(absPath)
  try {
    const src = readFileSync(absPath, "utf8")
    const scanned = evalTranspilerFor(absPath).scan(src)
    let needed = false
    for (const imp of scanned.imports) {
      if (rewriteSdkSpecifier(imp.path) !== undefined) {
        needed = true
        break
      }
      if (imp.path.startsWith("./") || imp.path.startsWith("../")) {
        const target = resolveLocalDiskFile(absPath, imp.path)
        if (target && fileNeedsSdkRewrite(target, memo, visiting)) {
          needed = true
          break
        }
      }
    }
    memo.set(absPath, needed)
    return needed
  } catch {
    memo.set(absPath, false)
    return false
  } finally {
    visiting.delete(absPath)
  }
}

async function evaluateFile(
  filePath: string,
  bindings: Readonly<Record<string, unknown>>,
  virtualPathMap: Map<string, string>,
): Promise<unknown> {
  const absPath = resolve(filePath)
  const source = readFileSync(absPath, "utf8")
  const transpiler = evalTranspilerFor(absPath)

  // Detect whether the file uses runtime `import` or `export` statements.
  let isModule = false
  try {
    const scanned = transpiler.scan(source)
    isModule = scanned.imports.length > 0 || scanned.exports.length > 0
  } catch {
    // Could be an expression-only file (e.g. `{ a: 1 }`) or a syntax error; let evaluateScriptSource handle it.
    isModule = false
  }

  if (!isModule) {
    return await evaluateScriptSource(source, absPath, bindings, false, transpiler)
  }

  // Transpile up front so compilation/syntax errors are distinguished from runtime SyntaxErrors
  // (e.g. `JSON.parse("{")`) and caught before any module code executes.
  let jsCode: string
  try {
    jsCode = transpiler.transformSync(source)
  } catch (err) {
    throw new EvalSyntaxError(absPath, formatBuildOrSyntaxError(err))
  }

  await ensureEvalSdkPlugin()
  const seq = ++moduleEvalSeq
  const disposers: Array<() => void> = []
  const sdkMemo = new Map<string, boolean>()
  const virtualHelpers = new Map<string, string>()
  let helperSeq = 0

  const rewriteLocalOrSdk = (fromFile: string, spec: string): string | undefined => {
    const sdk = rewriteSdkSpecifier(spec)
    if (sdk) return sdk
    if (!spec.startsWith("./") && !spec.startsWith("../")) return undefined
    const target = resolveLocalDiskFile(fromFile, spec)
    if (!target) {
      return pathToFileURL(resolve(dirname(fromFile), spec)).href
    }
    if (!fileNeedsSdkRewrite(target, sdkMemo)) {
      return pathToFileURL(target).href
    }
    const existing = virtualHelpers.get(target)
    if (existing) return existing
    const helperPath = `file/${seq}/${++helperSeq}`
    const helperSpec = `${EVAL_VIRTUAL_NAMESPACE}:${helperPath}`
    virtualHelpers.set(target, helperSpec)
    virtualPathMap.set(helperSpec, target)
    const helperSrc = readFileSync(target, "utf8")
    const helperJs = evalTranspilerFor(target).transformSync(helperSrc)
    const rewrittenHelper = rewriteModuleSpecifiers(helperJs, (s) => rewriteLocalOrSdk(target, s))
    disposers.push(registerEvalVirtualModule(helperPath, { contents: rewrittenHelper, loader: "js" }))
    return helperSpec
  }

  try {
    const rewrittenEntry = rewriteModuleSpecifiers(jsCode, (spec) => rewriteLocalOrSdk(absPath, spec))
    const declared = collectTopLevelDeclaredNames(jsCode)
    const injectableKeys = Object.keys(bindings).filter((k) => !declared.has(k))

    const ctxPath = `ctx/${seq}`
    const ctxSpec = `${EVAL_VIRTUAL_NAMESPACE}:${ctxPath}`
    const entryPath = `entry/${seq}`
    const entrySpec = `${EVAL_VIRTUAL_NAMESPACE}:${entryPath}`
    virtualPathMap.set(entrySpec, absPath)

    let moduleSource = rewrittenEntry
    if (injectableKeys.length > 0) {
      const ctxExports: Record<string, unknown> = Object.create(null)
      for (const k of injectableKeys) {
        Object.defineProperty(ctxExports, k, {
          value: bindings[k],
          enumerable: true,
          writable: false,
          configurable: false,
        })
      }
      disposers.push(registerEvalVirtualModule(ctxPath, { exports: ctxExports, loader: "object" }))
      moduleSource = `import { ${injectableKeys.join(", ")} } from ${JSON.stringify(ctxSpec)};\n${rewrittenEntry}`
    }

    disposers.push(registerEvalVirtualModule(entryPath, { contents: moduleSource, loader: "js" }))

    let mod: Record<string, unknown>
    try {
      mod = (await import(entrySpec)) as Record<string, unknown>
    } catch (err) {
      if (isCompileSyntaxError(err)) {
        throw new EvalSyntaxError(absPath, formatBuildOrSyntaxError(err))
      }
      throw err
    }

    if (Object.hasOwn(mod, "default")) {
      const def = mod.default
      if (typeof def === "function") {
        const raw = (def as (ctx: Readonly<Record<string, unknown>>) => unknown)(bindings)
        return isThenable(raw) ? await raw : raw
      }
      return isThenable(def) ? await def : def
    }
    return undefined
  } finally {
    for (const dispose of disposers) dispose()
  }
}

/** Converts arbitrary JS values to a safe JSON-serializable representation for `--json`. */
function toJsonValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value === "boolean" || typeof value === "string") return value
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value)
  if (typeof value === "bigint") return value.toString()
  if (typeof value === "symbol") return value.toString()
  if (typeof value === "function") return `[Function${value.name ? `: ${value.name}` : ""}]`
  if (value === undefined) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString()
  if (value instanceof RegExp) return value.toString()
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      ...(isWorkflowRefusalError(value) ? { mode: value.mode, itemId: value.itemId } : {}),
    }
  }
  if (typeof value === "object") {
    if (seen.has(value)) return "[Circular]"
    seen.add(value)
    try {
      if (Array.isArray(value)) {
        return value.map((item) => toJsonValue(item, seen))
      }
      if (value instanceof Map) {
        return [...value.entries()].map(([k, v]) => [toJsonValue(k, seen), toJsonValue(v, seen)])
      }
      if (value instanceof Set) {
        return [...value.values()].map((v) => toJsonValue(v, seen))
      }
      const out: Record<string, unknown> = Object.create(null)
      for (const [k, v] of Object.entries(value)) {
        if (v === undefined) continue
        Object.defineProperty(out, k, {
          value: toJsonValue(v, seen),
          enumerable: true,
          writable: true,
          configurable: true,
        })
      }
      return out
    } finally {
      seen.delete(value)
    }
  }
  return String(value)
}

function isDirectlyJsonDisplayable(value: unknown, seen = new WeakSet<object>()): boolean {
  if (value === null || typeof value === "boolean" || typeof value === "string") return true
  if (typeof value === "number") return Number.isFinite(value)
  if (value === undefined) return true
  if (typeof value !== "object") return false
  if (value instanceof Date) return !Number.isNaN(value.getTime())
  if (value instanceof RegExp || value instanceof Map || value instanceof Set || value instanceof Error) return false
  if (seen.has(value)) return false
  seen.add(value)
  try {
    if (Array.isArray(value)) {
      return value.every((v) => isDirectlyJsonDisplayable(v, seen))
    }
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) return false
    for (const v of Object.values(value)) {
      if (typeof v === "function" || typeof v === "symbol" || typeof v === "bigint") return false
      if (!isDirectlyJsonDisplayable(v, seen)) return false
    }
    return true
  } finally {
    seen.delete(value)
  }
}

function formatTextResult(value: unknown): string {
  if (value === undefined) return ""
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint" || value === null) {
    return String(value)
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString()
  }
  if (isDirectlyJsonDisplayable(value)) {
    return JSON.stringify(value, null, 2)
  }
  return Bun.inspect(value, { depth: 6, colors: false })
}

function formatCompletedWritesText(writes: readonly CompletedWrite[]): string[] {
  if (writes.length === 0) return []
  return [
    "Completed store writes already persisted to disk (not rolled back):",
    ...writes.map((w) => `- ${w.action} ${w.id} (${w.type}, status=${w.status}, actor=${w.actor})`),
  ]
}

function formatConditionLine(c: ConditionEvaluation): string {
  const parts: string[] = [c.kind]
  if (c.role) parts.push(`role=${c.role.id}`)
  if (c.predicate?.status === "available") {
    parts.push(c.predicate.name ? `rule=${c.predicate.name}` : c.predicate.text)
  }
  if (c.evidence.boundArgs && Object.keys(c.evidence.boundArgs).length > 0) {
    parts.push(`args=${JSON.stringify(c.evidence.boundArgs)}`)
  }
  if (c.schemaIssues && c.schemaIssues.length > 0) {
    parts.push(c.schemaIssues.join("; "))
  } else if (c.error) {
    parts.push(c.error)
  } else if (c.detail) {
    const msg = c.detail.message
    parts.push(typeof msg === "string" && msg.length > 0 ? msg : JSON.stringify(c.detail))
  }
  return `- ${parts.join(": ")}`
}

function formatRefusalText(err: WorkflowRefusalError, writes: readonly CompletedWrite[]): string {
  const target =
    err.mode === "transition" && err.toStatus
      ? `${err.mode} ${err.itemId} -> ${err.toStatus}`
      : `${err.mode} ${err.itemId}`
  const lines: string[] = [`\`eval\` refused (${target}, actor=${err.actor}):`]
  if (err.problems.length > 0) {
    for (const p of err.problems) {
      const extra =
        p.knownStates && p.knownStates.length > 0
          ? ` (known states: ${p.knownStates.join(", ")})`
          : p.issues && p.issues.length > 0
            ? ` (${p.issues.join("; ")})`
            : ""
      lines.push(`- ${p.message}${extra}`)
    }
  } else if (err.failedConditions.length > 0) {
    for (const c of err.failedConditions) {
      lines.push(formatConditionLine(c))
    }
  } else {
    lines.push(`- ${err.message}`)
  }
  lines.push(...formatCompletedWritesText(writes))
  return lines.join("\n")
}

function formatLoadFailure(failure: EvalLoadFailure, print: Print): Out {
  const text = () => {
    if (failure.kind === "load_error") {
      return `\`eval\` could not load \`atelier.ts\` from accepted base \`${failure.branch}\` (${failure.commit.slice(0, 12)}):\n- ${failure.message}`
    }
    return `\`eval\` refused: ${failure.message}`
  }
  return {
    out: print({ ok: false, ...failure }, text),
    code: 1,
  }
}

function cleanEvalPaths(text: string, tempDir: string, virtualPathMap: ReadonlyMap<string, string>): string {
  let out = cleanTempPaths(text, tempDir)
  for (const [virtualSpec, realPath] of virtualPathMap) {
    out = out.split(virtualSpec).join(realPath)
  }
  return out
}

function safeReadErrorProp(err: unknown, prop: "name" | "message" | "stack"): string | undefined {
  if (!(err instanceof Error)) return undefined
  try {
    const val = err[prop]
    return typeof val === "string" ? val : undefined
  } catch {
    return undefined
  }
}

function safeStringifyThrown(err: unknown): string {
  try {
    return String(err)
  } catch {
    return "[Unprintable thrown value]"
  }
}

function formatRuntimeError(
  err: unknown,
  sourceLabel: string,
  tempDir: string,
  virtualPathMap: ReadonlyMap<string, string>,
  source: LoadedProjectSource,
  writes: readonly CompletedWrite[],
  print: Print,
): Out {
  const name = safeReadErrorProp(err, "name") ?? "Error"
  const rawMessage = safeReadErrorProp(err, "message") ?? safeStringifyThrown(err)
  const message = cleanEvalPaths(rawMessage, tempDir, virtualPathMap)
  const rawStackProp = safeReadErrorProp(err, "stack")
  const rawStack = rawStackProp ? cleanEvalPaths(rawStackProp, tempDir, virtualPathMap) : undefined
  const stackLines = rawStack
    ? rawStack
        .split("\n")
        .slice(1)
        .filter((line) => !line.includes("eval.ts") && !line.includes("eval-loader.ts") && !line.includes("node:vm"))
        .slice(0, 5)
    : []
  const text = () =>
    [
      `\`eval\` runtime error in ${sourceLabel}:`,
      `- ${name}: ${message}`,
      ...stackLines,
      ...formatCompletedWritesText(writes),
    ].join("\n")
  return {
    out: print(
      {
        ok: false,
        kind: "runtime_error",
        source: sourceLabel,
        projectSource: source,
        name,
        message,
        ...(stackLines.length ? { stack: stackLines } : {}),
        completedWrites: writes,
      },
      text,
    ),
    code: 1,
  }
}

export function runEval(
  args: readonly string[],
  values: EvalCliValues,
  env: Readonly<Record<string, string | undefined>>,
  print: Print,
): Effect.Effect<Out, EvalUsageError | GitError | ConfigError> {
  return Effect.gen(function* () {
    if (values.at !== undefined) {
      return yield* Effect.fail(
        new EvalUsageError("`eval` loads `atelier.ts` from the accepted base and operates on the checkout's `.atelier/work/`: `--at` does not apply"),
      )
    }
    if (values.workflow !== undefined) {
      return yield* Effect.fail(
        new EvalUsageError("`--workflow` selects v3 guidance and does not apply to `atelier eval`"),
      )
    }
    if (values.actor !== undefined && values.thread !== undefined && values.actor !== values.thread) {
      return yield* Effect.fail(
        new EvalUsageError("pass either `--actor` or `--thread`, not both with different values"),
      )
    }
    const actor = values.actor ?? values.thread ?? identity(env)
    if (!readable(actor)) {
      return yield* Effect.fail(
        new EvalUsageError(`the actor \`${actor}\` cannot be used: must be a single non-empty line with no \`: \``),
      )
    }

    let itemId: string | undefined
    let inlineCode: string | undefined
    let filePath: string | undefined

    if (values.file !== undefined) {
      if (args.length > 1) {
        return yield* Effect.fail(
          new EvalUsageError("pass either inline code or `--file <PATH>`, not both (with at most one optional `<ID>`)"),
        )
      }
      filePath = values.file
      itemId = args[0]
    } else {
      if (args.length === 0) {
        return yield* Effect.fail(
          new EvalUsageError("`atelier eval` needs inline `'<code>'` or `--file <PATH>`\n\n" + EVAL_DETAIL_HELP),
        )
      }
      if (args.length > 2) {
        return yield* Effect.fail(
          new EvalUsageError("`atelier eval` takes at most `<ID> '<code>'`\n\n" + EVAL_DETAIL_HELP),
        )
      }
      if (args.length === 1) {
        inlineCode = args[0]!
      } else {
        itemId = args[0]!
        inlineCode = args[1]!
      }
      if (inlineCode.trim().length === 0) {
        return yield* Effect.fail(new EvalUsageError("`atelier eval` inline code cannot be empty"))
      }
    }

    const probe = new Git(values.repo)
    const root = (yield* probe.text(["rev-parse", "--show-toplevel"])).trim()
    const git = new Git(root)

    const loaded = yield* loadTrustedProject(git, env)
    if (!loaded.ok) {
      return formatLoadFailure(loaded.failure, print)
    }
    const proj = loaded.project

    try {
      const completedWrites: CompletedWrite[] = []
      const virtualPathMap = new Map<string, string>()
      let currentItem: WorkItem | undefined
      const onItemSync: ItemSyncCallback | undefined =
        itemId !== undefined
          ? (updated) => {
              if (updated.id === itemId) currentItem = updated
            }
          : undefined

      const rawStore = openProject({
        root,
        workflows: proj.workflows,
        actor,
        env,
      })
      const store = observeStore(rawStore, completedWrites, onItemSync)

      const collectionsObj: Record<string, WorkflowCollection<any, any, any, any>> = {}
      for (const key of Object.keys(proj.workflows)) {
        Object.defineProperty(collectionsObj, key, {
          value: store.collection(key),
          enumerable: true,
          configurable: false,
          writable: false,
        })
      }
      const collections = Object.freeze(collectionsObj)

      let item: EvalItemHandle | undefined
      let workflow: Workflow<any, any, any, any> | undefined
      let collection: WorkflowCollection<any, any, any, any> | undefined

      if (itemId !== undefined) {
        let inspection: ItemInspection | undefined
        try {
          inspection = store.inspect(itemId)
        } catch (err) {
          if (isWorkflowRefusalError(err)) {
            return {
              out: print(
                {
                  ok: false,
                  kind: "unknown_item",
                  itemId,
                  workDir: DEFAULT_WORK_DIR,
                  message: err.message,
                  source: proj.source,
                },
                () => `\`eval\` refused: ${err.message}`,
              ),
              code: 1,
            }
          }
          throw err
        }
        if (inspection === undefined) {
          const message = `unknown item \`${itemId}\` in \`${DEFAULT_WORK_DIR}\` (no record at \`${DEFAULT_WORK_DIR}/${itemId}/item.yaml\`)`
          return {
            out: print(
              {
                ok: false,
                kind: "unknown_item",
                itemId,
                workDir: DEFAULT_WORK_DIR,
                message,
                source: proj.source,
              },
              () => `\`eval\` refused: ${message}`,
            ),
            code: 1,
          }
        }
        if (inspection.valid) {
          currentItem = inspection.item
          item = createLiveEvalItem(() => currentItem!, store, itemId)
          const wfType = inspection.item.type
          if (Object.hasOwn(proj.workflows, wfType)) {
            workflow = proj.workflows[wfType]
            collection = collections[wfType]
          }
        } else {
          item = undefined
          const rawType = inspection.raw.type
          if (typeof rawType === "string" && Object.hasOwn(proj.workflows, rawType)) {
            workflow = proj.workflows[rawType]
            collection = collections[rawType]
          }
        }
      }

      const inspectFn = (target?: string | Workflow<any, any, any, any>, asActor?: string) => {
        if (target === undefined) {
          return itemId !== undefined ? store.inspect(itemId, asActor) : inspectProject({ workflows: proj.workflows })
        }
        if (typeof target === "string") {
          return store.inspect(target, asActor)
        }
        if (isWorkflowValue(target)) {
          return inspectWorkflow(target)
        }
        throw new TypeError("inspect() expects no arguments, an item ID string, or a Workflow object")
      }

      const bindings: Record<string, unknown> = Object.create(null)
      const defineBinding = (key: string, value: unknown) => {
        Object.defineProperty(bindings, key, {
          value,
          enumerable: true,
          writable: false,
          configurable: false,
        })
      }
      defineBinding("store", store)
      defineBinding("workflows", proj.workflows)
      defineBinding("collections", collections)
      defineBinding("actor", actor)
      defineBinding("inspect", inspectFn)
      defineBinding("project", proj.exports)
      defineBinding("api", workflowsApi)
      defineBinding("item", item)
      defineBinding("itemId", itemId)
      defineBinding("workflow", workflow)
      defineBinding("collection", collection)

      const collisions: string[] = []
      for (const [key, value] of Object.entries(proj.namedExports)) {
        if (key === "workflows") continue
        if (EVAL_BUILTIN_SET.has(key)) {
          collisions.push(key)
          continue
        }
        if (!isBindableIdentifier(key)) continue
        defineBinding(key, value)
      }

      const sourceLabel = filePath !== undefined ? resolve(filePath) : "<eval>"

      // Validate file readability up front so missing files produce `file_error` rather than `runtime_error`.
      if (filePath !== undefined) {
        try {
          readFileSync(sourceLabel, "utf8")
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          return {
            out: print(
              {
                ok: false,
                kind: "file_error",
                file: filePath,
                message,
                source: proj.source,
              },
              () => `\`eval\` could not read script \`${filePath}\`: ${message}`,
            ),
            code: 1,
          }
        }
      }

      const evalOutcome = yield* Effect.tryPromise({
        try: async () =>
          filePath !== undefined
            ? await evaluateFile(filePath, bindings, virtualPathMap)
            : await evaluateScriptSource(inlineCode!, "<eval>", bindings, true),
        catch: (e) => e,
      }).pipe(Effect.result)

      if (evalOutcome._tag === "Success") {
        const value = evalOutcome.success
        const hasResult = value !== undefined
        try {
          if (values.json) {
            const jsonPayload = {
              ok: true,
              hasResult,
              ...(hasResult ? { result: toJsonValue(value) } : {}),
              actor,
              source: proj.source,
              ...(itemId !== undefined ? { itemId } : {}),
              ...(collisions.length > 0 ? { collisions } : {}),
              completedWrites,
            }
            return {
              out: print(jsonPayload, () => ""),
              code: 0,
            }
          }
          const rendered = formatTextResult(value)
          return {
            out: print(null, () => rendered),
            code: 0,
          }
        } catch (displayErr) {
          return formatRuntimeError(
            displayErr,
            sourceLabel,
            proj.tempDir,
            virtualPathMap,
            proj.source,
            completedWrites,
            print,
          )
        }
      }

      const err = evalOutcome.failure
      if (err instanceof EvalSyntaxError) {
        return {
          out: print(
            {
              ok: false,
              kind: "syntax_error",
              source: err.source,
              projectSource: proj.source,
              message: err.message,
              completedWrites,
            },
            () =>
              [
                `\`eval\` syntax error in ${err.source}:`,
                `- ${err.message}`,
                ...formatCompletedWritesText(completedWrites),
              ].join("\n"),
          ),
          code: 1,
        }
      }
      if (isWorkflowRefusalError(err)) {
        return {
          out: print(
            values.json
              ? {
                  ok: false,
                  kind: "refusal",
                  message: err.message,
                  refusal: {
                    mode: err.mode,
                    itemId: err.itemId,
                    itemType: err.itemType,
                    actor: err.actor,
                    fromStatus: err.fromStatus,
                    toStatus: err.toStatus,
                    failedConditions: toJsonValue(err.failedConditions),
                    problems: toJsonValue(err.problems),
                    ...(err.dependencies ? { dependencies: err.dependencies } : {}),
                  },
                  completedWrites,
                  source: proj.source,
                }
              : null,
            () => formatRefusalText(err, completedWrites),
          ),
          code: 1,
        }
      }
      return formatRuntimeError(err, sourceLabel, proj.tempDir, virtualPathMap, proj.source, completedWrites, print)
    } finally {
      proj.cleanup()
    }
  })
}
