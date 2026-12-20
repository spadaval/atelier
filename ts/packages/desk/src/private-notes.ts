// Independent of Library, public repositories, origins and caches. Never log
// an exception here: filesystem diagnostics can contain private selectors.
import { PrivateNotesReader, PrivateRoot, pinPrivateFile, privateNotesSupported } from "@atelier/core"
import { createHash, timingSafeEqual } from "node:crypto"
import type { PrivateNotesResponse } from "./api.ts"
import type { Config } from "./config.ts"

export const PRIVATE_NOTES_BODY_BYTES = 8192
export const PRIVATE_NOTES_GRANT_BYTES = 32768
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
const unavailable = () => new Error("unavailable")
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)
const exact = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k))
const hex = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v)
const inside = (path: string, root: string) => path === root || path.startsWith(root + "/")
function canonical(path: unknown): path is string {
  return typeof path === "string" && path.startsWith("/") && path !== "/" && Buffer.byteLength(path) <= 1024 &&
    path.slice(1).split("/").every((p) => p && p !== "." && p !== ".." && !/[\\\p{Cc}\p{Cs}]/u.test(p))
}

/** JSON.parse validates syntax; this bounded token walk also rejects duplicate
 * object keys (including escaped aliases), rather than accepting the last. */
function strictJson(bytes: Uint8Array): unknown {
  const text = decoder.decode(bytes)
  const value: unknown = JSON.parse(text)
  const stack: ({ keys: Set<string>; key: boolean } | null)[] = []
  for (const token of text.matchAll(/"(?:[^"\\]|\\[\s\S])*"|[{}[\],:]|[^\s{}[\],:"]+/g)) {
    const t = token[0]
    if (t === "{") stack.push({ keys: new Set(), key: true })
    else if (t === "[") stack.push(null)
    else if (t === "}" || t === "]") stack.pop()
    else {
      const top = stack.at(-1)
      if (top && t === ",") top.key = true
      else if (top?.key && t.startsWith('"')) {
        const key = JSON.parse(t) as string
        if (top.keys.has(key)) throw unavailable()
        top.keys.add(key); top.key = false
      }
    }
  }
  return value
}

interface Grant { readonly root: string; readonly sha256: string }
function grants(bytes: Uint8Array, file: string): Grant[] {
  const v = strictJson(bytes)
  if (!record(v) || !exact(v, ["version", "grants"]) || v.version !== 1 || !Array.isArray(v.grants) || v.grants.length > 64) throw unavailable()
  const result: Grant[] = []
  for (const g of v.grants) {
    if (!record(g) || !exact(g, ["root", "sha256"]) || !canonical(g.root) || !hex(g.sha256) || inside(file, g.root) ||
      result.some((r) => inside(r.root, g.root as string) || inside(g.root as string, r.root) || r.sha256 === g.sha256)) throw unavailable()
    result.push({ root: g.root, sha256: g.sha256 })
  }
  return result
}

/** The grant stays pinned until the reader's after check. Fingerprints are
 * proved before even pinning a root. Desk never reads workspace key bytes. */
class GrantSession {
  private constructor(readonly held: ReturnType<typeof pinPrivateFile>, readonly path: string, readonly root: string, readonly fingerprint: Buffer) {}
  static async authenticate(path: string, root: unknown, key: unknown): Promise<GrantSession> {
    if (!canonical(path) || !canonical(root) || !hex(key)) throw unavailable()
    const held = pinPrivateFile(path)
    try {
      const session = new GrantSession(held, path, root, createHash("sha256").update(Buffer.from(key, "hex")).digest())
      await session.verify(false)
      return session
    } catch (e) { held.close(); throw e }
  }
  async verify(checkRoots = true): Promise<void> {
    this.held.verify()
    const m = this.held.file.metadata
    if (typeof process.geteuid !== "function" || m.uid !== BigInt(process.geteuid()) || ![0o600n, 0o400n].includes(m.mode & 0o7777n)) throw unavailable()
    const entries = grants(await this.held.file.read(PRIVATE_NOTES_GRANT_BYTES), this.path)
    let matched = false
    for (const g of entries) {
      const proof = timingSafeEqual(this.fingerprint, Buffer.from(g.sha256, "hex"))
      if (proof && g.root === this.root) matched = true
    }
    if (!matched) throw unavailable()
    // Verify every root is canonical without following aliases, only after
    // proof. Sequential handles bound descriptors even for a full grant file.
    if (checkRoots) {
      const seen: { id: string; ancestors: Set<string> }[] = []
      const identity = (m: PrivateRoot["metadata"]) => `${m.dev}:${m.ino}`
      const grantAncestors = new Set<string>()
      for (let dir: typeof this.held.file.parent | undefined = this.held.file.parent; dir; dir = dir.parent) grantAncestors.add(identity(dir.metadata))
      for (const g of entries) {
        const root = PrivateRoot.pin(g.root)
        try {
          root.verify()
          // Mount IDs distinguish escapes below a root. For overlap, compare
          // device/inode too, so a bind alias cannot grant the same tree twice.
          const id = identity(root.metadata), ancestors = new Set<string>()
          for (let dir = root.directory.parent; dir; dir = dir.parent) ancestors.add(identity(dir.metadata))
          if (grantAncestors.has(id) || seen.some((s) => s.id === id || s.ancestors.has(id) || ancestors.has(s.id))) throw unavailable()
          seen.push({ id, ancestors })
        } finally { root.close() }
      }
    }
    this.held.verify()
  }
  close(): void { this.held.close() }
}

async function body(request: Request): Promise<unknown> {
  if (!/^application\/json(?:\s*;\s*charset=(?:utf-8|"utf-8"))?\s*$/i.test(request.headers.get("content-type") ?? "")) throw unavailable()
  const length = request.headers.get("content-length")
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > PRIVATE_NOTES_BODY_BYTES)) throw unavailable()
  const reader = request.body?.getReader()
  if (!reader) throw unavailable()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > PRIVATE_NOTES_BODY_BYTES) throw unavailable()
      chunks.push(value)
    }
  } catch (e) { await reader.cancel().catch(() => {}); throw e }
  finally { reader.releaseLock() }
  return strictJson(Buffer.concat(chunks, size))
}

export async function privateNotes(request: Request, config: Config, boundHost?: string): Promise<Response> {
  const answer = (status: number, value: PrivateNotesResponse) => Response.json(value, { status, headers: { "cache-control": "no-store" } })
  const denied = () => answer(404, { error: "unavailable" })
  // Use the listener's actual binding supplied by serveDesk, never a header.
  if (!config.privateNotesFile || !privateNotesSupported() || (boundHost !== "127.0.0.1" && boundHost !== "::1")) return denied()
  const host = /^(localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?$/i.exec(request.headers.get("host") ?? "")
  if (!host || (host[2] !== undefined && (Number(host[2]) < 1 || Number(host[2]) > 65535)) ||
    !config.hosts.some((h) => h.toLowerCase() === host[1]!.toLowerCase())) return denied()
  if (request.headers.has("origin") || [...request.headers.keys()].some((k) => k === "forwarded" || k.startsWith("x-forwarded-"))) return denied()
  const url = URL.parse(request.url)
  const own = url && /^https?:$/.test(url.protocol) ? URL.parse(`${url.protocol}//${host[0]}`) : null
  if (!url || !own || own.host !== url.host || url.username || url.password ||
    url.pathname !== "/api/private-notes" || /[?#]/.test(url.href) || request.method !== "POST") return denied()
  let input: unknown
  try { input = await body(request) }
  catch { return answer(400, { error: "invalid" }) }
  if (!record(input)) return answer(400, { error: "invalid" })
  let session: GrantSession
  try { session = await GrantSession.authenticate(config.privateNotesFile, input.root, input.key) }
  catch { return denied() }
  try {
    const authorize = async (root: PrivateRoot) => { root.verify(); await session.verify(); root.verify(); return true }
    const reader = new PrivateNotesReader()
    const search = input.op === "search" && exact(input, ["op", "root", "key", "query"])
    const open = input.op === "open" && exact(input, ["op", "root", "key", "path", "digest"])
    // Invalid selections still pass the reader's before/after checks; a lost
    // grant wins over invalid, stale and busy outcomes too.
    const result = open
      ? await reader.open(session.root, input.path as string, input.digest as string, authorize)
      : await reader.search(session.root, search ? input.query as string : "", authorize)
    return answer("error" in result ? { unavailable: 404, invalid: 400, stale: 409, busy: 503 }[result.error] : 200, result)
  } catch { return denied() }
  finally { session.close() }
}
