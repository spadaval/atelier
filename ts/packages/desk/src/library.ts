// A private transport for ProjectLibrary. This gate grants no public route,
// uses no ambient repository discovery and never caches an answer.
import { ProjectLibrary } from "@atelier/core"
import type { LibraryRequest, LibraryResponse } from "./api.ts"
import type { Config } from "./config.ts"

export const LIBRARY_BODY_BYTES = 32 * 1024
class InvalidBody extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

/** Flat, exact shapes only. Semantic address/query bounds stay in core. */
export function parseLibraryRequest(value: unknown): LibraryRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new InvalidBody(422, "Invalid Library request.")
  const v = value as Record<string, unknown>
  const shapes: Record<string, readonly string[]> = {
    sources: [], open: ["address", "expectedCommit?"], follow: ["address", "expectedCommit", "href"],
    search: ["query", "mode?"], backlinks: ["address"],
  }
  const shape = typeof v.operation === "string" && Object.hasOwn(shapes, v.operation) ? shapes[v.operation] : undefined
  if (!shape || Object.keys(v).some((key) => key !== "operation" && !shape.some((s) => s.replace(/\?$/, "") === key)) ||
    shape.some((s) => { const key = s.replace(/\?$/, ""); return !(s.endsWith("?") && !Object.hasOwn(v, key)) && typeof v[key] !== "string" }) ||
    (v.operation === "search" && v.mode !== undefined && !["text", "path", "both"].includes(v.mode as string)))
    throw new InvalidBody(422, "Invalid Library request.")
  return value as LibraryRequest
}

async function body(request: Request): Promise<LibraryRequest> {
  if (!/^application\/json(?:\s*;\s*charset=(?:utf-8|"utf-8"))?\s*$/i.test(request.headers.get("content-type") ?? ""))
    throw new InvalidBody(415, "A Library request is sent as application/json.")
  const length = request.headers.get("content-length")
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > LIBRARY_BODY_BYTES))
    throw new InvalidBody(413, "Library request body is too large.")
  const reader = request.body?.getReader()
  if (!reader) throw new InvalidBody(400, "The body is not UTF-8 JSON.")
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > LIBRARY_BODY_BYTES) throw new InvalidBody(413, "Library request body is too large.")
      chunks.push(value)
    }
  } catch (e) {
    await reader.cancel().catch(() => undefined)
    if (e instanceof InvalidBody) throw e
    throw new InvalidBody(400, "The body is not UTF-8 JSON.")
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  let parsed: unknown
  try { parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) }
  catch { throw new InvalidBody(400, "The body is not UTF-8 JSON.") }
  return parseLibraryRequest(parsed)
}

export async function library(request: Request, config: Config, boundHost?: string): Promise<Response> {
  const headers = new Headers({ "cache-control": "no-store", vary: "Origin" })
  const answer = (status: number, value: LibraryResponse) => Response.json(value, { status, headers })
  if (!config.librarySources || (boundHost !== "127.0.0.1" && boundHost !== "::1")) return answer(404, { error: "No such route." })
  const host = /^(localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?$/i.exec(request.headers.get("host") ?? "")
  if (!host || (host[2] !== undefined && (Number(host[2]) < 1 || Number(host[2]) > 65535)) ||
    !config.hosts.some((h) => h.toLowerCase() === host[1]!.toLowerCase()))
    return answer(403, { error: "Library requires a configured loopback Host." })
  if ([...request.headers.keys()].some((key) => key === "forwarded" || key.startsWith("x-forwarded-")))
    return answer(403, { error: "Library does not accept forwarded requests." })
  const url = URL.parse(request.url)
  // The accepted Host and the request URL must describe the same authority,
  // including port. An absolute-form request target cannot invent an origin.
  const own = url && /^https?:$/.test(url.protocol) ? URL.parse(`${url.protocol}//${host[0]}`) : null
  if (!url || !own || own.host !== url.host) return answer(403, { error: "Library requires a matching loopback request URL." })
  const origin = request.headers.get("origin")
  if (origin !== null) {
    if (origin !== url.origin && !config.libraryOrigins.includes(origin)) return answer(403, { error: "Library does not accept that origin." })
    headers.set("access-control-allow-origin", origin)
  }
  if (url.search || url.href.includes("?") || url.hash) return answer(400, { error: "Library does not accept URL selectors." })
  if (request.method === "OPTIONS") {
    const fields = (request.headers.get("access-control-request-headers") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
    if (origin === null || request.headers.get("access-control-request-method") !== "POST" || fields.some((s) => s !== "content-type"))
      return answer(403, { error: "Library preflight requires POST and only Content-Type." })
    headers.set("access-control-allow-methods", "POST")
    headers.set("access-control-allow-headers", "Content-Type")
    return new Response(null, { status: 204, headers })
  }
  if (request.method !== "POST") {
    headers.set("allow", "POST,OPTIONS")
    return answer(405, { error: "Method Not Allowed." })
  }
  try {
    const input = await body(request)
    const reader = new ProjectLibrary(config.librarySources)
    switch (input.operation) {
      case "sources": return answer(200, await reader.sources())
      case "open": return answer(200, await reader.open(input.address, input.expectedCommit))
      case "follow": return answer(200, await reader.follow(input.address, input.expectedCommit, input.href))
      case "search": return answer(200, await reader.search(input.query, input.mode))
      case "backlinks": return answer(200, await reader.backlinks(input.address))
    }
  } catch (e) {
    return e instanceof InvalidBody ? answer(e.status, { error: e.message }) : answer(500, { error: "Cannot read the Library." })
  }
}
