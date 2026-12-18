// Durable Git-friendly YAML + Markdown storage in an opt-in layout
// (`.atelier/work/<id>/item.yaml` with optional `body.md` and companion files).
// Validates item IDs and paths strictly, rejects duplicate creation atomically,
// preserves prose and history, and leaves unconverted v3 records untouched.
import fs from "node:fs"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { parseDocument, stringify } from "yaml"
import { normalizeMarkdown, randomSuffix } from "@atelier/core"
import type { ItemProblem, RawRecordSnapshot } from "./errors.ts"
import { deepEqual, type HistoryEntry, isPlainRecord } from "./model.ts"

export const DEFAULT_WORK_DIR = ".atelier/work"
export const RECORD_SCHEMA = "atelier.work"
export const RECORD_SCHEMA_VERSION = 1
export const ITEM_FILE = "item.yaml"
export const BODY_FILE = "body.md"

const ITEM_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/
const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const YAML_OPTIONS = { lineWidth: 0, indentSeq: false, nullStr: "null" } as const
const ENVELOPE_KEYS = new Set([
  "schema",
  "schema_version",
  "id",
  "type",
  "status",
  "created_at",
  "updated_at",
  "created_by",
  "updated_by",
  "data",
  "history",
])

export interface StoredRecordEnvelope {
  readonly schema: typeof RECORD_SCHEMA
  readonly schema_version: typeof RECORD_SCHEMA_VERSION
  readonly id: string
  readonly type: string
  readonly status: string
  readonly created_at: string
  readonly updated_at: string
  readonly created_by: string
  readonly updated_by: string
  readonly data: unknown
  readonly history: readonly HistoryEntry[]
}

export interface ParsedRecordResult {
  readonly ok: true
  readonly record: StoredRecordEnvelope
}

export interface ParsedRecordFailure {
  readonly ok: false
  readonly problems: readonly ItemProblem[]
  readonly partial: {
    readonly type?: string
    readonly status?: string
    readonly data?: unknown
    readonly createdAt?: string
    readonly updatedAt?: string
    readonly createdBy?: string
    readonly updatedBy?: string
    readonly history?: readonly unknown[]
    readonly parsed?: unknown
  }
}

export type ParseRecordOutcome = ParsedRecordResult | ParsedRecordFailure

export interface LoadedRawRecord {
  readonly id: string
  readonly itemDir: string
  readonly path: string
  readonly bodyPath: string
  readonly relPath: string
  readonly relBodyPath: string
  readonly rawYaml: string
  readonly body: string
  readonly parsed: ParseRecordOutcome
}

// ---------------------------------------------------------------------------
// ID, actor, and path validation
// ---------------------------------------------------------------------------

/** Validate an item ID for safe, portable, Git-friendly directory naming. */
export function validateItemId(id: unknown): { readonly ok: true; readonly id: string } | { readonly ok: false; readonly message: string } {
  if (typeof id !== "string" || id.length === 0) {
    return { ok: false, message: "Item ID must be a non-empty string." }
  }
  if (id.includes("\0")) {
    return { ok: false, message: "Item ID cannot contain null bytes." }
  }
  if (id.includes("/") || id.includes("\\") || id.includes("..") || id.includes(".")) {
    return {
      ok: false,
      message: `Invalid item ID "${id}": dots and path separators are not allowed.`,
    }
  }
  if (!ITEM_ID_RE.test(id)) {
    return {
      ok: false,
      message: `Invalid item ID "${id}": must start with an ASCII letter or digit and use only letters, digits, '-' or '_' (max 128 chars).`,
    }
  }
  if (WINDOWS_RESERVED_RE.test(id)) {
    return { ok: false, message: `Invalid item ID "${id}": reserved operating-system name.` }
  }
  return { ok: true, id }
}

/** Validate an actor identifier (non-blank single line, no control chars). */
export function validateActor(actor: unknown): string {
  if (typeof actor !== "string" || actor.trim().length === 0) {
    throw new Error("Actor must be a non-blank string.")
  }
  if (/[\r\n\0]/.test(actor)) {
    throw new Error(`Invalid actor "${actor}": must be a single line without control characters.`)
  }
  return actor.trim()
}

function assertSafePathInput(value: string, label: string): void {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty path string.`)
  }
  if (value.includes("\0")) {
    throw new Error(`${label} cannot contain null bytes.`)
  }
}

function isWithin(parentDir: string, targetPath: string): boolean {
  const rel = relative(parentDir, targetPath)
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)
}

function tryLstat(filePath: string) {
  try {
    return fs.lstatSync(filePath)
  } catch {
    return undefined
  }
}

function assertNoSymlinkEscape(baseDir: string, targetPath: string, label: string): void {
  const resolvedBasePath = resolve(baseDir)
  const baseStat = tryLstat(resolvedBasePath)
  if (baseStat?.isSymbolicLink()) {
    throw new Error(`${label} base directory "${baseDir}" cannot be a symbolic link.`)
  }
  const resolvedBase = baseStat ? fs.realpathSync(resolvedBasePath) : resolvedBasePath
  let probe = resolve(targetPath)
  const resolvedTarget = probe
  while (probe !== resolvedBasePath && probe !== dirname(probe)) {
    const stat = tryLstat(probe)
    if (stat) {
      if (stat.isSymbolicLink()) {
        throw new Error(`${label} "${targetPath}" cannot traverse a symbolic link.`)
      }
      const real = fs.realpathSync(probe)
      if (real !== resolvedBase && !isWithin(resolvedBase, real)) {
        throw new Error(`${label} "${targetPath}" escapes "${baseDir}".`)
      }
    }
    probe = dirname(probe)
  }
  if (resolvedTarget !== resolvedBasePath && !isWithin(resolvedBasePath, resolvedTarget)) {
    throw new Error(`${label} "${targetPath}" escapes "${baseDir}".`)
  }
}

/**
 * Validate `workDir` and every existing ancestor component from `rootDir` down
 * to `workDir` (when `workDir` is relative to or lexically inside `rootDir`),
 * rejecting intermediate symlinks, broken symlinks, non-directory components,
 * and realpath escapes even before `workDir` exists on disk.
 */
export function assertWorkDirSafe(
  rootDir: string,
  workDir: string,
  mustStayInRoot = true,
): void {
  const resolvedRoot = resolve(rootDir)
  const resolvedWork = resolve(workDir)
  const rel = relative(resolvedRoot, resolvedWork)
  const lexicallyInsideRoot = rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)

  if (mustStayInRoot && !lexicallyInsideRoot) {
    throw new Error(`Work directory "${workDir}" must stay inside project root "${resolvedRoot}".`)
  }

  if (mustStayInRoot || lexicallyInsideRoot) {
    const rootStat = tryLstat(resolvedRoot)
    const realRoot = rootStat ? fs.realpathSync(resolvedRoot) : resolvedRoot
    const segments = rel.split(sep).filter((segment) => segment.length > 0)
    let probe = resolvedRoot
    for (const segment of segments) {
      probe = join(probe, segment)
      const stat = tryLstat(probe)
      if (!stat) break
      if (stat.isSymbolicLink()) {
        throw new Error(
          `Work directory "${resolvedWork}" cannot traverse symbolic link "${probe}".`,
        )
      }
      if (!stat.isDirectory()) {
        throw new Error(
          `Work directory path component "${probe}" exists and is not a directory.`,
        )
      }
      const realProbe = fs.realpathSync(probe)
      if (realProbe !== realRoot && !isWithin(realRoot, realProbe)) {
        throw new Error(
          `Work directory "${resolvedWork}" escapes project root "${resolvedRoot}".`,
        )
      }
    }
    return
  }

  const stat = tryLstat(resolvedWork)
  if (stat) {
    if (stat.isSymbolicLink()) {
      throw new Error(`Work directory "${resolvedWork}" cannot be a symbolic link.`)
    }
    if (!stat.isDirectory()) {
      throw new Error(`Work directory "${resolvedWork}" exists and is not a directory.`)
    }
  }
}

/** Resolve and validate the root and opt-in work directory. */
export function resolveWorkLayout(
  root: string,
  workDir: string = DEFAULT_WORK_DIR,
): { readonly rootDir: string; readonly workDir: string; readonly workIsRelative: boolean } {
  assertSafePathInput(root, "Project root")
  assertSafePathInput(workDir, "Work directory")
  const rootDir = resolve(root)
  const workIsRelative = !isAbsolute(workDir)
  const resolvedWork = workIsRelative ? resolve(rootDir, workDir) : resolve(workDir)
  assertWorkDirSafe(rootDir, resolvedWork, workIsRelative)
  return { rootDir, workDir: resolvedWork, workIsRelative }
}

/** Resolve `.atelier/work/<id>` after strictly validating `id` and path containment. */
export function resolveItemDirectory(workDir: string, id: string): string {
  const checked = validateItemId(id)
  if (!checked.ok) throw new Error(checked.message)
  const resolvedWork = resolve(workDir)
  const workStat = tryLstat(resolvedWork)
  if (workStat?.isSymbolicLink()) {
    throw new Error(`Work directory "${resolvedWork}" cannot be a symbolic link.`)
  }
  const dir = resolve(resolvedWork, checked.id)
  if (relative(resolvedWork, dir) !== checked.id) {
    throw new Error(`Item ID "${id}" escapes work directory "${resolvedWork}".`)
  }
  const stat = tryLstat(dir)
  if (stat?.isSymbolicLink()) {
    throw new Error(`Item directory for "${id}" cannot be a symbolic link.`)
  }
  return dir
}

/** Resolve a companion file path inside `.atelier/work/<id>/` safely. */
export function resolveCompanionPath(workDir: string, id: string, relativePath: string): string {
  assertSafePathInput(relativePath, "Companion file path")
  if (isAbsolute(relativePath) || relativePath.includes("\\")) {
    throw new Error(
      `Companion file path "${relativePath}" must be a relative POSIX path inside item "${id}".`,
    )
  }
  const segments = relativePath.split("/")
  if (segments.some((s) => s === "" || s === "." || s === "..")) {
    throw new Error(
      `Companion file path "${relativePath}" cannot contain empty, "." or ".." segments.`,
    )
  }
  const itemDir = resolveItemDirectory(workDir, id)
  const full = resolve(itemDir, relativePath)
  assertNoSymlinkEscape(itemDir, full, "Companion file path")
  return full
}

function sanitizePrefix(prefix: string): string {
  const cleaned = prefix
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return cleaned.length > 0 ? cleaned.slice(0, 32) : "work"
}

/** Allocate a collision-free stable ID (`<prefix>-<4 base-36 chars>`) against disk. */
export function allocateWorkId(
  workDir: string,
  prefix: string,
  suffix: () => string = randomSuffix,
): string {
  const base = sanitizePrefix(prefix)
  for (let i = 0; i < 128; i++) {
    const candidate = `${base}-${suffix()}`
    const checked = validateItemId(candidate)
    if (!checked.ok) continue
    if (!tryLstat(join(workDir, candidate))) {
      return candidate
    }
  }
  throw new Error(`Could not allocate a free item ID with prefix "${base}" after 128 attempts.`)
}

// ---------------------------------------------------------------------------
// YAML serialization and strict parsing
// ---------------------------------------------------------------------------

/**
 * Verify that an encoded value consists exclusively of plain YAML-persistable
 * scalars, dense arrays, and plain mappings with no undefined entries, Date
 * instances, or non-plain objects that YAML serialization would silently alter.
 */
export function validateYamlValue(
  value: unknown,
  path = "data",
  seen = new WeakSet<object>(),
): string | undefined {
  if (value === undefined) {
    return `Encoded value at "${path}" is undefined, which YAML cannot persist losslessly (omit optional keys or use null with Schema.NullOr).`
  }
  if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number") {
    return undefined
  }
  if (typeof value === "bigint") {
    return `Encoded value at "${path}" is a bigint, which cannot be persisted directly in YAML without a string/number codec.`
  }
  if (typeof value === "symbol" || typeof value === "function") {
    return `Encoded value at "${path}" has unsupported YAML type "${typeof value}".`
  }
  if (value instanceof Date) {
    return `Encoded value at "${path}" is a Date instance, which cannot be persisted directly in YAML without a string/number codec (for example, Schema.DateFromString).`
  }
  if (typeof value === "object") {
    if (seen.has(value)) {
      return `Encoded value at "${path}" contains a circular reference.`
    }
    seen.add(value)
    try {
      if (Array.isArray(value)) {
        if (Object.getPrototypeOf(value) !== Array.prototype) {
          const ctor = (value as { constructor?: { name?: string } }).constructor?.name ?? "Array"
          return `Encoded value at "${path}" is an Array subclass (${ctor}), which YAML cannot persist losslessly.`
        }
        if (Object.getOwnPropertySymbols(value).length > 0) {
          return `Encoded value at "${path}" is an array with symbol properties, which YAML cannot persist losslessly.`
        }
        for (let i = 0; i < value.length; i++) {
          if (!(i in value)) {
            return `Encoded value at "${path}[${i}]" is a sparse array hole, which YAML cannot persist losslessly.`
          }
          const desc = Object.getOwnPropertyDescriptor(value, i)
          if (!desc || !desc.enumerable || desc.get !== undefined || desc.set !== undefined) {
            return `Encoded value at "${path}[${i}]" uses a non-enumerable element or accessor, which YAML cannot persist losslessly.`
          }
          const issue = validateYamlValue(desc.value, `${path}[${i}]`, seen)
          if (issue) return issue
        }
        if (Object.getOwnPropertyNames(value).length !== value.length + 1) {
          return `Encoded value at "${path}" is an array with extra non-index properties, which YAML cannot persist losslessly.`
        }
        return undefined
      }
      const proto = Object.getPrototypeOf(value)
      if (proto !== Object.prototype) {
        if (proto === null) {
          return `Encoded value at "${path}" is a null-prototype object, which YAML parses back as a plain object (Object.prototype).`
        }
        const ctor = (value as { constructor?: { name?: string } }).constructor?.name ?? "Object"
        return `Encoded value at "${path}" is a non-plain object (${ctor}), which cannot be persisted directly in YAML without a codec.`
      }
      if (Object.getOwnPropertySymbols(value).length > 0) {
        return `Encoded value at "${path}" has symbol properties, which YAML cannot persist losslessly.`
      }
      for (const k of Object.getOwnPropertyNames(value)) {
        const desc = Object.getOwnPropertyDescriptor(value, k)!
        if (!desc.enumerable || desc.get !== undefined || desc.set !== undefined) {
          return `Encoded value at "${path}.${k}" uses a non-enumerable property or accessor, which YAML cannot persist losslessly.`
        }
        const issue = validateYamlValue(desc.value, `${path}.${k}`, seen)
        if (issue) return issue
      }
      return undefined
    } finally {
      seen.delete(value)
    }
  }
  return `Encoded value at "${path}" cannot be persisted in YAML.`
}

/**
 * Verify that an encoded workflow `data` value is YAML-persistable and survives
 * the exact YAML stringify + strict parse round-trip without alteration.
 */
export function roundTripYamlData(
  encoded: unknown,
):
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly issues: readonly string[] } {
  const invalid = validateYamlValue(encoded, "data")
  if (invalid) return { ok: false, issues: [invalid] }

  let text: string
  try {
    text = stringify({ data: encoded }, YAML_OPTIONS)
  } catch (err) {
    return {
      ok: false,
      issues: [`Failed to serialize encoded data to YAML: ${err instanceof Error ? err.message : String(err)}`],
    }
  }

  let doc
  try {
    doc = parseDocument(text, { uniqueKeys: true, prettyErrors: false })
  } catch (err) {
    return {
      ok: false,
      issues: [`Failed to parse serialized YAML data: ${err instanceof Error ? err.message : String(err)}`],
    }
  }
  if (doc.errors.length > 0) {
    return {
      ok: false,
      issues: doc.errors.map((e) => `Serialized YAML error: ${e.message}`),
    }
  }
  const parsed = doc.toJS()
  if (!isPlainRecord(parsed) || !Object.hasOwn(parsed, "data")) {
    return { ok: false, issues: ["Serialized YAML data did not parse back into a data field."] }
  }
  if (!deepEqual(encoded, parsed.data)) {
    return {
      ok: false,
      issues: ["Encoded data changed during YAML serialization round-trip."],
    }
  }
  return { ok: true, value: parsed.data }
}

/** Serialize a workflow item envelope to deterministic, Git-friendly YAML. */
export function serializeRecord(record: StoredRecordEnvelope): string {
  const envelope: StoredRecordEnvelope = {
    schema: record.schema,
    schema_version: record.schema_version,
    id: record.id,
    type: record.type,
    status: record.status,
    created_at: record.created_at,
    updated_at: record.updated_at,
    created_by: record.created_by,
    updated_by: record.updated_by,
    data: record.data,
    history: record.history,
  }
  const invalid = validateYamlValue(envelope, "record")
  if (invalid) {
    throw new Error(invalid)
  }
  const text = stringify(envelope, YAML_OPTIONS)
  return text.endsWith("\n") ? text : `${text}\n`
}

function asIsoString(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim().length > 0) return value
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString()
  return undefined
}

function parseHistoryEntries(
  raw: unknown,
  path: string,
): { readonly ok: true; readonly value: readonly HistoryEntry[] } | { readonly ok: false; readonly problems: readonly ItemProblem[] } {
  if (!Array.isArray(raw)) {
    return {
      ok: false,
      problems: [{ kind: "parse_error", path, message: `${path}: "history" must be a YAML sequence.` }],
    }
  }
  const entries: HistoryEntry[] = []
  const problems: ItemProblem[] = []
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i]
    if (!isPlainRecord(entry)) {
      problems.push({
        kind: "parse_error",
        path,
        message: `${path}: history[${i}] must be a YAML mapping.`,
      })
      continue
    }
    const at = asIsoString(entry.at)
    const by = typeof entry.by === "string" && entry.by.trim().length > 0 ? entry.by : undefined
    const action = entry.action
    if (!at || !by || (action !== "create" && action !== "update" && action !== "transition")) {
      problems.push({
        kind: "parse_error",
        path,
        message: `${path}: history[${i}] requires string "at", non-blank "by", and action "create" | "update" | "transition".`,
      })
      continue
    }
    const parsedEntry: HistoryEntry = {
      at,
      by,
      action,
      ...(typeof entry.from === "string" ? { from: entry.from } : {}),
      ...(typeof entry.to === "string" ? { to: entry.to } : {}),
      ...(typeof entry.status === "string" ? { status: entry.status } : {}),
      ...(Array.isArray(entry.changedFields) && entry.changedFields.every((f) => typeof f === "string")
        ? { changedFields: [...(entry.changedFields as string[])] }
        : {}),
      ...(typeof entry.note === "string" ? { note: entry.note } : {}),
    }
    entries.push(parsedEntry)
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, value: entries }
}

/**
 * Parse a persisted `item.yaml` text strictly (rejecting duplicate keys and
 * malformed envelopes) while preserving any parsed fields on failure for
 * diagnostic inspection or Git historical recovery.
 */
export function parseRecordText(rawYaml: string, filePath = ITEM_FILE, maxAliasCount = 100): ParseRecordOutcome {
  let parsed: unknown
  try {
    const doc = parseDocument(rawYaml, { uniqueKeys: true, prettyErrors: false })
    if (doc.errors.length > 0) {
      return {
        ok: false,
        problems: doc.errors.map((e) => ({
          kind: "parse_error" as const,
          path: filePath,
          message: `${filePath}: YAML error: ${e.message}`,
        })),
        partial: {},
      }
    }
    // Alias expansion can fail even when the document parsed successfully.
    parsed = doc.toJS({ maxAliasCount })
  } catch (err) {
    return {
      ok: false,
      problems: [
        {
          kind: "parse_error",
          path: filePath,
          message: `${filePath}: YAML parse error: ${err instanceof Error ? err.message : String(err)}`,
        },
      ],
      partial: {},
    }
  }
  if (!isPlainRecord(parsed)) {
    return {
      ok: false,
      problems: [
        {
          kind: "parse_error",
          path: filePath,
          message: `${filePath}: root YAML value must be a mapping.`,
        },
      ],
      partial: { parsed },
    }
  }

  const partial = {
    ...(typeof parsed.type === "string" ? { type: parsed.type } : {}),
    ...(typeof parsed.status === "string" ? { status: parsed.status } : {}),
    ...(Object.hasOwn(parsed, "data") ? { data: parsed.data } : {}),
    ...(asIsoString(parsed.created_at) ? { createdAt: asIsoString(parsed.created_at) } : {}),
    ...(asIsoString(parsed.updated_at) ? { updatedAt: asIsoString(parsed.updated_at) } : {}),
    ...(typeof parsed.created_by === "string" ? { createdBy: parsed.created_by } : {}),
    ...(typeof parsed.updated_by === "string" ? { updatedBy: parsed.updated_by } : {}),
    ...(Array.isArray(parsed.history) ? { history: parsed.history } : {}),
    parsed,
  }

  const problems: ItemProblem[] = []
  const unknownKeys = Object.keys(parsed).filter((k) => !ENVELOPE_KEYS.has(k))
  if (unknownKeys.length > 0) {
    problems.push({
      kind: "parse_error",
      path: filePath,
      message: `${filePath}: unknown top-level field(s): ${unknownKeys.join(", ")}.`,
    })
  }
  if (parsed.schema !== RECORD_SCHEMA) {
    problems.push({
      kind: "parse_error",
      path: filePath,
      message: `${filePath}: expected schema "${RECORD_SCHEMA}", got ${JSON.stringify(parsed.schema)}.`,
    })
  }
  if (parsed.schema_version !== RECORD_SCHEMA_VERSION) {
    problems.push({
      kind: "parse_error",
      path: filePath,
      message: `${filePath}: expected schema_version ${RECORD_SCHEMA_VERSION}, got ${JSON.stringify(parsed.schema_version)}.`,
    })
  }
  const idCheck = validateItemId(parsed.id)
  if (!idCheck.ok) {
    problems.push({
      kind: "parse_error",
      path: filePath,
      message: `${filePath}: ${idCheck.message}`,
    })
  }
  if (typeof parsed.type !== "string" || parsed.type.trim().length === 0) {
    problems.push({
      kind: "parse_error",
      path: filePath,
      message: `${filePath}: "type" must be a non-blank string.`,
    })
  }
  if (typeof parsed.status !== "string" || parsed.status.trim().length === 0) {
    problems.push({
      kind: "parse_error",
      path: filePath,
      message: `${filePath}: "status" must be a non-blank string.`,
    })
  }
  const createdAt = asIsoString(parsed.created_at)
  if (!createdAt) {
    problems.push({
      kind: "parse_error",
      path: filePath,
      message: `${filePath}: "created_at" must be a non-blank timestamp string.`,
    })
  }
  const updatedAt = asIsoString(parsed.updated_at)
  if (!updatedAt) {
    problems.push({
      kind: "parse_error",
      path: filePath,
      message: `${filePath}: "updated_at" must be a non-blank timestamp string.`,
    })
  }
  if (typeof parsed.created_by !== "string" || parsed.created_by.trim().length === 0) {
    problems.push({
      kind: "parse_error",
      path: filePath,
      message: `${filePath}: "created_by" must be a non-blank string.`,
    })
  }
  if (typeof parsed.updated_by !== "string" || parsed.updated_by.trim().length === 0) {
    problems.push({
      kind: "parse_error",
      path: filePath,
      message: `${filePath}: "updated_by" must be a non-blank string.`,
    })
  }
  if (!Object.hasOwn(parsed, "data")) {
    problems.push({
      kind: "parse_error",
      path: filePath,
      message: `${filePath}: missing required "data" field.`,
    })
  }
  const historyParsed = parseHistoryEntries(parsed.history, filePath)
  if (!historyParsed.ok) {
    problems.push(...historyParsed.problems)
  }

  if (problems.length > 0) {
    return { ok: false, problems, partial }
  }

  return {
    ok: true,
    record: {
      schema: RECORD_SCHEMA,
      schema_version: RECORD_SCHEMA_VERSION,
      id: idCheck.ok ? idCheck.id : String(parsed.id),
      type: parsed.type as string,
      status: parsed.status as string,
      created_at: createdAt!,
      updated_at: updatedAt!,
      created_by: parsed.created_by as string,
      updated_by: parsed.updated_by as string,
      data: parsed.data,
      history: historyParsed.ok ? historyParsed.value : [],
    },
  }
}

// ---------------------------------------------------------------------------
// Filesystem read/write helpers
// ---------------------------------------------------------------------------

function makeTempPath(filePath: string): string {
  const dir = dirname(filePath)
  return join(dir, `.${basename(filePath)}.${process.pid}.${randomSuffix()}.tmp`)
}

function safeUnlink(filePath: string): void {
  try {
    if (tryLstat(filePath)) fs.unlinkSync(filePath)
  } catch {}
}

function writeFileAtomic(filePath: string, content: string): void {
  const tmpPath = makeTempPath(filePath)
  try {
    fs.writeFileSync(tmpPath, content, "utf8")
    fs.renameSync(tmpPath, filePath)
  } catch (err) {
    safeUnlink(tmpPath)
    throw err
  }
}

function writeBufferAtomic(filePath: string, content: Buffer): void {
  const tmpPath = makeTempPath(filePath)
  try {
    fs.writeFileSync(tmpPath, content)
    fs.renameSync(tmpPath, filePath)
  } catch (err) {
    safeUnlink(tmpPath)
    throw err
  }
}

function toPosixRelative(rootDir: string, absPath: string): string {
  const rel = relative(rootDir, absPath)
  return sep === "\\" ? rel.split("\\").join("/") : rel
}

export function buildRawSnapshot(raw: LoadedRawRecord): RawRecordSnapshot {
  if (raw.parsed.ok) {
    const rec = raw.parsed.record
    return {
      id: raw.id,
      path: raw.relPath,
      bodyPath: raw.relBodyPath,
      type: rec.type,
      status: rec.status,
      data: rec.data,
      body: raw.body,
      createdAt: rec.created_at,
      updatedAt: rec.updated_at,
      createdBy: rec.created_by,
      updatedBy: rec.updated_by,
      history: rec.history,
      rawYaml: raw.rawYaml,
      parsed: rec,
    }
  }
  return {
    id: raw.id,
    path: raw.relPath,
    bodyPath: raw.relBodyPath,
    ...(raw.parsed.partial.type !== undefined ? { type: raw.parsed.partial.type } : {}),
    ...(raw.parsed.partial.status !== undefined ? { status: raw.parsed.partial.status } : {}),
    ...(raw.parsed.partial.data !== undefined ? { data: raw.parsed.partial.data } : {}),
    body: raw.body,
    ...(raw.parsed.partial.createdAt !== undefined ? { createdAt: raw.parsed.partial.createdAt } : {}),
    ...(raw.parsed.partial.updatedAt !== undefined ? { updatedAt: raw.parsed.partial.updatedAt } : {}),
    ...(raw.parsed.partial.createdBy !== undefined ? { createdBy: raw.parsed.partial.createdBy } : {}),
    ...(raw.parsed.partial.updatedBy !== undefined ? { updatedBy: raw.parsed.partial.updatedBy } : {}),
    ...(raw.parsed.partial.history !== undefined ? { history: raw.parsed.partial.history } : {}),
    rawYaml: raw.rawYaml,
    ...(raw.parsed.partial.parsed !== undefined ? { parsed: raw.parsed.partial.parsed } : {}),
  }
}

export function loadRawRecord(
  rootDir: string,
  workDir: string,
  id: string,
  workIsRelative?: boolean,
): LoadedRawRecord | undefined {
  assertWorkDirSafe(rootDir, workDir, workIsRelative ?? isWithin(resolve(rootDir), resolve(workDir)))
  const itemDir = resolveItemDirectory(workDir, id)
  const stat = tryLstat(itemDir)
  if (!stat) return undefined
  if (!stat.isDirectory()) return undefined

  const itemFile = join(itemDir, ITEM_FILE)
  const bodyFile = join(itemDir, BODY_FILE)
  const relPath = toPosixRelative(rootDir, itemFile)
  const relBodyPath = toPosixRelative(rootDir, bodyFile)

  let body = ""
  const bodyStat = tryLstat(bodyFile)
  if (bodyStat) {
    assertNoSymlinkEscape(itemDir, bodyFile, "Item body file")
    body = fs.readFileSync(bodyFile, "utf8")
  }

  const itemStat = tryLstat(itemFile)
  if (!itemStat) {
    return {
      id,
      itemDir,
      path: itemFile,
      bodyPath: bodyFile,
      relPath,
      relBodyPath,
      rawYaml: "",
      body,
      parsed: {
        ok: false,
        problems: [
          {
            kind: "parse_error",
            path: relPath,
            message: `${relPath}: item directory exists for "${id}" but "${ITEM_FILE}" is missing.`,
          },
        ],
        partial: {},
      },
    }
  }

  assertNoSymlinkEscape(itemDir, itemFile, "Item record file")
  const rawYaml = fs.readFileSync(itemFile, "utf8")
  const parsed = parseRecordText(rawYaml, relPath)
  return {
    id,
    itemDir,
    path: itemFile,
    bodyPath: bodyFile,
    relPath,
    relBodyPath,
    rawYaml,
    body,
    parsed,
  }
}

export function listRawRecords(
  rootDir: string,
  workDir: string,
  workIsRelative?: boolean,
): readonly LoadedRawRecord[] {
  const mustStay = workIsRelative ?? isWithin(resolve(rootDir), resolve(workDir))
  assertWorkDirSafe(rootDir, workDir, mustStay)
  if (!tryLstat(workDir)) return []
  const entries = fs.readdirSync(workDir, { withFileTypes: true })
  const ids: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const checked = validateItemId(entry.name)
    if (!checked.ok) continue
    ids.push(checked.id)
  }
  ids.sort()
  const out: LoadedRawRecord[] = []
  for (const id of ids) {
    const rec = loadRawRecord(rootDir, workDir, id, mustStay)
    if (rec) out.push(rec)
  }
  return out
}

/**
 * Create a new item directory and write `item.yaml` (and optional `body.md`),
 * staging temp files before publishing and cleaning up the new directory if any
 * write fails. Returns `{ duplicate: true }` if the item directory already exists.
 */
export function createRecordOnDisk(
  workDir: string,
  id: string,
  record: StoredRecordEnvelope,
  body?: string,
  rootDir?: string,
  workIsRelative?: boolean,
): { readonly duplicate: boolean } {
  if (rootDir !== undefined) {
    assertWorkDirSafe(rootDir, workDir, workIsRelative ?? isWithin(resolve(rootDir), resolve(workDir)))
  } else {
    const workStat = tryLstat(resolve(workDir))
    if (workStat?.isSymbolicLink()) {
      throw new Error(`Work directory "${workDir}" cannot be a symbolic link.`)
    }
  }
  const yamlContent = serializeRecord(record)
  const normalizedBody = body !== undefined ? normalizeMarkdown(body) : ""
  fs.mkdirSync(workDir, { recursive: true })
  const itemDir = resolveItemDirectory(workDir, id)
  try {
    fs.mkdirSync(itemDir)
  } catch (err: any) {
    if (err && err.code === "EEXIST") {
      return { duplicate: true }
    }
    throw err
  }
  const itemFile = join(itemDir, ITEM_FILE)
  const bodyFile = join(itemDir, BODY_FILE)
  const itemTmpPath = makeTempPath(itemFile)
  const bodyTmpPath = normalizedBody.length > 0 ? makeTempPath(bodyFile) : undefined
  try {
    fs.writeFileSync(itemTmpPath, yamlContent, "utf8")
    if (bodyTmpPath !== undefined) {
      fs.writeFileSync(bodyTmpPath, normalizedBody, "utf8")
      fs.renameSync(bodyTmpPath, bodyFile)
    }
    fs.renameSync(itemTmpPath, itemFile)
    return { duplicate: false }
  } catch (err) {
    safeUnlink(itemTmpPath)
    if (bodyTmpPath !== undefined) safeUnlink(bodyTmpPath)
    try {
      fs.rmSync(itemDir, { recursive: true, force: true })
    } catch {}
    throw err
  }
}

/**
 * Update `item.yaml` (and update or remove `body.md` when `body` is provided).
 * Stages all replacement temp files before publishing either target file,
 * publishes `body.md` before `item.yaml`, and best-effort restores `body.md`
 * if publishing `item.yaml` throws so normal I/O failures leave the target
 * item's YAML, history, and prose unchanged.
 */
export function writeRecordOnDisk(
  workDir: string,
  id: string,
  record: StoredRecordEnvelope,
  body?: string,
  rootDir?: string,
  workIsRelative?: boolean,
): void {
  if (rootDir !== undefined) {
    assertWorkDirSafe(rootDir, workDir, workIsRelative ?? isWithin(resolve(rootDir), resolve(workDir)))
  } else {
    const workStat = tryLstat(resolve(workDir))
    if (workStat?.isSymbolicLink()) {
      throw new Error(`Work directory "${workDir}" cannot be a symbolic link.`)
    }
  }
  const itemDir = resolveItemDirectory(workDir, id)
  const itemFile = join(itemDir, ITEM_FILE)
  const bodyFile = join(itemDir, BODY_FILE)
  assertNoSymlinkEscape(itemDir, itemFile, "Item record file")

  const yamlContent = serializeRecord(record)
  if (body === undefined) {
    writeFileAtomic(itemFile, yamlContent)
    return
  }

  assertNoSymlinkEscape(itemDir, bodyFile, "Item body file")
  const normalizedBody = normalizeMarkdown(body)
  const bodyStat = tryLstat(bodyFile)
  const hadBody = bodyStat !== undefined
  const prevBody = hadBody ? fs.readFileSync(bodyFile) : undefined

  const itemTmpPath = makeTempPath(itemFile)
  const bodyTmpPath = normalizedBody.length > 0 ? makeTempPath(bodyFile) : undefined
  let bodyPublished = false

  try {
    fs.writeFileSync(itemTmpPath, yamlContent, "utf8")
    if (bodyTmpPath !== undefined) {
      fs.writeFileSync(bodyTmpPath, normalizedBody, "utf8")
    }

    if (bodyTmpPath !== undefined) {
      fs.renameSync(bodyTmpPath, bodyFile)
      bodyPublished = true
    } else if (hadBody) {
      fs.unlinkSync(bodyFile)
      bodyPublished = true
    }

    fs.renameSync(itemTmpPath, itemFile)
  } catch (err) {
    safeUnlink(itemTmpPath)
    if (bodyTmpPath !== undefined) safeUnlink(bodyTmpPath)
    if (bodyPublished) {
      try {
        if (hadBody && prevBody !== undefined) {
          writeBufferAtomic(bodyFile, prevBody)
        } else if (!hadBody) {
          safeUnlink(bodyFile)
        }
      } catch {}
    }
    throw err
  }
}
