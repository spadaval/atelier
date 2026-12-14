// Durable Git-friendly YAML + Markdown storage in an opt-in layout
// (`.atelier/work/<id>/item.yaml` with optional `body.md` and companion files).
// Validates item IDs and paths strictly, rejects duplicate creation atomically,
// preserves prose and history, and leaves unconverted v3 records untouched.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { parseDocument, stringify } from "yaml"
import { normalizeMarkdown, randomSuffix } from "@atelier/core"
import type { ItemProblem, RawRecordSnapshot } from "./errors.ts"
import { type HistoryEntry, isPlainRecord } from "./model.ts"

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
    return lstatSync(filePath)
  } catch {
    return undefined
  }
}

function assertNoSymlinkEscape(baseDir: string, targetPath: string, label: string): void {
  const resolvedBase = existsSync(baseDir) ? realpathSync(baseDir) : resolve(baseDir)
  let probe = resolve(targetPath)
  const resolvedTarget = probe
  while (probe !== resolve(baseDir) && probe !== dirname(probe)) {
    const stat = tryLstat(probe)
    if (stat) {
      if (stat.isSymbolicLink()) {
        throw new Error(`${label} "${targetPath}" cannot traverse a symbolic link.`)
      }
      const real = realpathSync(probe)
      if (real !== resolvedBase && !isWithin(resolvedBase, real)) {
        throw new Error(`${label} "${targetPath}" escapes "${baseDir}".`)
      }
    }
    probe = dirname(probe)
  }
  if (resolvedTarget !== resolve(baseDir) && !isWithin(resolve(baseDir), resolvedTarget)) {
    throw new Error(`${label} "${targetPath}" escapes "${baseDir}".`)
  }
}

/** Resolve and validate the root and opt-in work directory. */
export function resolveWorkLayout(
  root: string,
  workDir: string = DEFAULT_WORK_DIR,
): { readonly rootDir: string; readonly workDir: string } {
  assertSafePathInput(root, "Project root")
  assertSafePathInput(workDir, "Work directory")
  const rootDir = resolve(root)
  const resolvedWork = isAbsolute(workDir) ? resolve(workDir) : resolve(rootDir, workDir)
  if (!isAbsolute(workDir)) {
    const rel = relative(rootDir, resolvedWork)
    if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
      throw new Error(
        `Work directory "${workDir}" must stay inside project root "${rootDir}".`,
      )
    }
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
  return { rootDir, workDir: resolvedWork }
}

/** Resolve `.atelier/work/<id>` after strictly validating `id` and path containment. */
export function resolveItemDirectory(workDir: string, id: string): string {
  const checked = validateItemId(id)
  if (!checked.ok) throw new Error(checked.message)
  const resolvedWork = resolve(workDir)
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
    if (!existsSync(join(workDir, candidate))) {
      return candidate
    }
  }
  throw new Error(`Could not allocate a free item ID with prefix "${base}" after 128 attempts.`)
}

// ---------------------------------------------------------------------------
// YAML serialization and strict parsing
// ---------------------------------------------------------------------------

function normalizeForYaml(value: unknown): unknown {
  if (value === undefined) return undefined
  if (value === null || typeof value !== "object") return value
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : normalizeForYaml(v)))
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) out[k] = normalizeForYaml(v)
  }
  return out
}

/** Serialize a workflow item envelope to deterministic, Git-friendly YAML. */
export function serializeRecord(record: StoredRecordEnvelope): string {
  const normalized = normalizeForYaml({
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
  })
  const text = stringify(normalized, YAML_OPTIONS)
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
export function parseRecordText(rawYaml: string, filePath = ITEM_FILE): ParseRecordOutcome {
  let doc
  try {
    doc = parseDocument(rawYaml, { uniqueKeys: true, prettyErrors: false })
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

  const parsed = doc.toJS()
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

function writeFileAtomic(filePath: string, content: string): void {
  const dir = dirname(filePath)
  const tmpPath = join(dir, `.${basename(filePath)}.${process.pid}.${randomSuffix()}.tmp`)
  try {
    writeFileSync(tmpPath, content, "utf8")
    renameSync(tmpPath, filePath)
  } catch (err) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath)
    } catch {}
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

export function loadRawRecord(rootDir: string, workDir: string, id: string): LoadedRawRecord | undefined {
  const itemDir = resolveItemDirectory(workDir, id)
  if (!existsSync(itemDir)) return undefined
  const stat = lstatSync(itemDir)
  if (!stat.isDirectory()) return undefined

  const itemFile = join(itemDir, ITEM_FILE)
  const bodyFile = join(itemDir, BODY_FILE)
  const relPath = toPosixRelative(rootDir, itemFile)
  const relBodyPath = toPosixRelative(rootDir, bodyFile)

  let body = ""
  if (existsSync(bodyFile)) {
    assertNoSymlinkEscape(itemDir, bodyFile, "Item body file")
    body = readFileSync(bodyFile, "utf8")
  }

  if (!existsSync(itemFile)) {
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
  const rawYaml = readFileSync(itemFile, "utf8")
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

export function listRawRecords(rootDir: string, workDir: string): readonly LoadedRawRecord[] {
  if (!existsSync(workDir)) return []
  const entries = readdirSync(workDir, { withFileTypes: true })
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
    const rec = loadRawRecord(rootDir, workDir, id)
    if (rec) out.push(rec)
  }
  return out
}

/**
 * Create a new item directory and write `item.yaml` (and optional `body.md`)
 * atomically. Throws with `code === "EEXIST"` if the item directory already exists.
 */
export function createRecordOnDisk(
  workDir: string,
  id: string,
  record: StoredRecordEnvelope,
  body?: string,
): { readonly duplicate: boolean } {
  mkdirSync(workDir, { recursive: true })
  const itemDir = resolveItemDirectory(workDir, id)
  try {
    mkdirSync(itemDir)
  } catch (err: any) {
    if (err && err.code === "EEXIST") {
      return { duplicate: true }
    }
    throw err
  }
  try {
    writeFileAtomic(join(itemDir, ITEM_FILE), serializeRecord(record))
    if (body !== undefined) {
      const normalized = normalizeMarkdown(body)
      if (normalized.length > 0) {
        writeFileAtomic(join(itemDir, BODY_FILE), normalized)
      }
    }
    return { duplicate: false }
  } catch (err) {
    try {
      rmSync(itemDir, { recursive: true, force: true })
    } catch {}
    throw err
  }
}

/** Atomically overwrite `item.yaml` (and update `body.md` only when `body` is provided). */
export function writeRecordOnDisk(
  workDir: string,
  id: string,
  record: StoredRecordEnvelope,
  body?: string,
): void {
  const itemDir = resolveItemDirectory(workDir, id)
  writeFileAtomic(join(itemDir, ITEM_FILE), serializeRecord(record))
  if (body !== undefined) {
    const bodyFile = join(itemDir, BODY_FILE)
    const normalized = normalizeMarkdown(body)
    if (normalized.length === 0) {
      if (existsSync(bodyFile)) unlinkSync(bodyFile)
    } else {
      writeFileAtomic(bodyFile, normalized)
    }
  }
}
