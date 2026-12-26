// Shared authorization and bounded local Git reads. No checkout content is executed.
import { lstat, open, realpath } from "node:fs/promises"
import { isAbsolute, relative, resolve, sep } from "node:path"
import { feed } from "./feed.ts"

export const MAX_LINK_BYTES = 1024 * 1024
export const MAX_PATH_BYTES = 4096
export const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
export const BAD_TEXT = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/
const MESSAGES = {
  stale_revision: "The authorized branch no longer names the expected commit.",
  sources_changed: "Project source bindings changed during the read. Discard the answer and read again.",
  invalid_query: "Invalid or oversized Library request.",
  invalid_address: "Invalid project address.",
  denied: "Project document access is not granted.",
  invalid_sources: "Cannot read project source bindings.",
  ambiguous_source: "More than one source is bound to this project key.",
  source_unavailable: "The authorized project source is unavailable.",
  invalid_source: "The authorized source must be a checkout root with an external binding file and a local branch.",
  not_found: "The destination is absent from the authorized revision.",
  invalid_document: "The destination is not a valid bounded UTF-8 Markdown document or matching mission record.",
  heading_not_found: "The heading is absent from the document.",
  ambiguous_heading: "More than one heading matches the fragment.",
} as const
export type FailureKind = keyof typeof MESSAGES
export interface ProjectLinkFailure {
  readonly ok: false
  readonly kind: FailureKind
  readonly message: string
}
export const failure = (kind: FailureKind): ProjectLinkFailure => ({ ok: false, kind, message: MESSAGES[kind] })

export function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

/** Consume no more than cap bytes, terminating the process on overflow or timeout. */
export async function git(root: string, args: readonly string[], cap = MAX_LINK_BYTES, input?: string): Promise<Uint8Array> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")))
  const proc = Bun.spawn(["git", "--no-pager", "-c", "core.fsmonitor=false", "-c", "protocol.allow=never", "-C", root, ...args], {
    env: { ...env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1", GIT_LITERAL_PATHSPECS: "1", LC_ALL: "C" },
    stdin: input === undefined ? "ignore" : "pipe", stdout: "pipe", stderr: "ignore",
  })
  // Its failure is held as a value: nothing awaits it while the output is read, and an unhandled rejection ends the process.
  const fed = feed(proc, input).then(() => null, (error: unknown) => ({ error }))
  const timer = setTimeout(() => proc.kill(), 10_000)
  try {
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of proc.stdout) {
      size += chunk.length
      if (size > cap) throw Error("Git output limit")
      chunks.push(chunk)
    }
    if (await proc.exited !== 0) throw Error("Git read failed")
    const unfed = await fed
    if (unfed) throw unfed.error
    const out = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length }
    return out
  } finally {
    clearTimeout(timer)
    if (proc.exitCode === null) proc.kill()
    await proc.exited
    await fed
  }
}
export const gitText = async (root: string, args: readonly string[], cap?: number) => decoder.decode(await git(root, args, cap))

export interface Bindings { readonly raw: string; readonly mapping: string; readonly sources: unknown[] }
export interface ProjectSource { readonly project: string; readonly root: string; readonly branch: string; readonly commit: string }

export async function readBindings(sourcesFile?: string): Promise<Bindings | ProjectLinkFailure> {
  if (!sourcesFile) return failure("denied")
  try {
    if (!(await lstat(sourcesFile)).isFile()) return failure("invalid_sources")
    const file = await open(sourcesFile, "r")
    let raw: string
    try {
      const bytes = new Uint8Array(MAX_LINK_BYTES + 1)
      const { bytesRead } = await file.read(bytes, 0, bytes.length, 0)
      if (bytesRead > MAX_LINK_BYTES) return failure("invalid_sources")
      raw = decoder.decode(bytes.subarray(0, bytesRead))
    } finally { await file.close() }
    const bindings: unknown = JSON.parse(raw)
    if (!object(bindings) || bindings.version !== 1 || !Array.isArray(bindings.sources) || Object.keys(bindings).some((k) => k !== "version" && k !== "sources")) return failure("invalid_sources")
    return { raw, mapping: await realpath(sourcesFile), sources: bindings.sources }
  } catch { return failure("invalid_sources") }
}

export async function selectSource(project: string, bindings: Bindings): Promise<ProjectSource | ProjectLinkFailure> {
  const choices = bindings.sources.filter((s) => object(s) && s.key === project)
  if (!choices.length) return failure("denied")
  if (choices.length !== 1) return failure("ambiguous_source")
  const source = choices[0] as Record<string, unknown>
  if (source.read !== true) return failure("denied")
  if (Object.keys(source).some((k) => !["key", "root", "branch", "read"].includes(k)) || typeof source.root !== "string" || !isAbsolute(source.root) || typeof source.branch !== "string") return failure("invalid_source")
  const root = resolve(source.root)
  try {
    if (!(await lstat(root)).isDirectory() || await realpath(root) !== root) return failure("invalid_source")
    if ((await lstat(resolve(root, ".git"))).isSymbolicLink()) return failure("invalid_source")
    const top = (await gitText(root, ["rev-parse", "--show-toplevel"])).trimEnd()
    if (await realpath(top) !== root) return failure("invalid_source")
    for (const binding of bindings.sources) {
      if (!object(binding) || typeof binding.root !== "string" || !isAbsolute(binding.root)) continue
      const location = relative(resolve(binding.root), bindings.mapping)
      if (location !== ".." && !location.startsWith(".." + sep) && !isAbsolute(location)) return failure("invalid_source")
    }
    await git(root, ["check-ref-format", `refs/heads/${source.branch}`])
    const commit = (await gitText(root, ["rev-parse", "--verify", "--end-of-options", `refs/heads/${source.branch}^{commit}`])).trim()
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) return failure("source_unavailable")
    return { project, root, branch: source.branch, commit }
  } catch { return failure("source_unavailable") }
}

export async function readDocument(source: ProjectSource, path: string, maxBytes = MAX_LINK_BYTES): Promise<string | ProjectLinkFailure> {
  try {
    const listing = await gitText(source.root, ["ls-tree", "-lz", "--full-tree", source.commit, "--", path])
    const row = listing.split("\0").find((r) => r.slice(r.indexOf("\t") + 1) === path)
    if (!row) return failure("not_found")
    const [mode, kind, oid, size] = row.slice(0, row.indexOf("\t")).split(/ +/)
    const bytes = Number(size)
    if ((mode !== "100644" && mode !== "100755") || kind !== "blob" || !oid || !Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxBytes) return failure("invalid_document")
    const content = await git(source.root, ["cat-file", "blob", oid], bytes)
    if (content.byteLength !== bytes) return failure("invalid_document")
    const text = decoder.decode(content)
    return BAD_TEXT.test(text) ? failure("invalid_document") : text
  } catch { return failure("invalid_document") }
}
