// The follow-up cards API, `/api/v1/cards…` (docs/architecture/server.md,
// "The cards API"). Its paths, bodies and error codes are those of Life on
// Rails, which T3 Code's frontend was written against, so its errors differ
// in shape from this server's other routes. No answer or log line quotes a
// request's path or headers, where a caller may have put the token.
import { CardRefusal, createCard, getCard, listCards, markReplyDelivered, replyToCard, setCardState, snoozeCard } from "./cards.ts"
import { opensCards } from "./cards-token.ts"
import type { Store } from "./store.ts"

/** What the card routes need. Each is null when it could not be had at start, which the log explains. */
export interface CardsAccess {
  readonly store: Store | null
  /** The token's digest. */
  readonly token: Buffer | null
}

const ROOT = "/api/v1/cards"
const PATH = /^\/api\/v1\/cards(?:\/([^/]+)(?:\/([^/]+))?)?$/
/** The largest body read, several times the largest card. */
const BODY_LIMIT = 1024 * 1024

const STATUS = {
  "bad-json": 400,
  "bad-input": 400,
  unauthorized: 401,
  "not-found": 404,
  "no-such-endpoint": 404,
  "card-settled": 409,
  "already-replied": 409,
  "reply-mismatch": 409,
  "too-large": 413,
  "store-unavailable": 503,
  "token-unavailable": 503,
} as const satisfies Record<CardRefusal["code"], number> & Record<string, number>

export const isCardsPath = (path: string) => path === ROOT || path.startsWith(`${ROOT}/`)

/** Never a stream: Bun then sends its Content-Length, by which T3 Code's tunnel, speaking HTTP/1.0, knows an answer is whole. */
const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } })

const refusal = (code: keyof typeof STATUS, message: string) => json(STATUS[code], { error: { code, message } })

const CHANGES = new Map([
  ["state", setCardState],
  ["snooze", snoozeCard],
  ["reply", replyToCard],
  ["delivered", markReplyDelivered],
])

/** What a method and path ask for; null for none of the routes. */
function operation(method: string, url: URL): ((store: Store, body: unknown) => unknown) | null {
  const m = PATH.exec(url.pathname)
  if (!m) return null
  const [, id, action] = m
  if (method === "GET") {
    if (action !== undefined) return null
    if (id !== undefined) return (store) => ({ card: getCard(store, id) })
    return (store) => {
      const state = url.searchParams.get("state") ?? "open"
      if (state !== "open" && state !== "all") throw new CardRefusal("bad-input", "state must be open or all")
      return { cards: listCards(store, { all: state === "all", replied: url.searchParams.get("replied") === "1" }) }
    }
  }
  if (method !== "POST") return null
  if (id === undefined) return createCard
  const change = CHANGES.get(action ?? "")
  return change ? (store, body) => ({ card: change(store, id, body) }) : null
}

/**
 * The request's body, or null for one over the limit. That one is read to its
 * end all the same, keeping none of it: a client still sending when the
 * answer is written sees a broken connection in place of the answer.
 */
async function bodyOf(request: Request): Promise<Buffer | null> {
  let size = 0
  let parts: Uint8Array[] = []
  for await (const part of request.body ?? []) {
    size += part.length
    if (size > BODY_LIMIT) parts = []
    else parts.push(part)
  }
  return size > BODY_LIMIT ? null : Buffer.concat(parts)
}

/** Answers a request for a card path that came in on loopback. */
export async function cards(request: Request, url: URL, { store, token }: CardsAccess): Promise<Response> {
  if (!token) return refusal("token-unavailable", "the server has no usable token file, and its log says why")
  if (!opensCards(request.headers.get("authorization"), token)) return refusal("unauthorized", "missing or wrong bearer token")
  const run = operation(request.method, url)
  if (!run) return refusal("no-such-endpoint", "no card route has this method and path")
  if (!store) return refusal("store-unavailable", "the server could not open its card database, and its log says why")
  let body: unknown = {}
  if (request.method === "POST") {
    try {
      const bytes = await bodyOf(request)
      if (!bytes) return refusal("too-large", "the body is over 1 MiB")
      // Strict, so that bytes that are not UTF-8 are refused and not stored as replacement characters.
      if (bytes.length) body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
    } catch {
      return refusal("bad-json", "the body is not JSON in UTF-8")
    }
  }
  try {
    return json(200, run(store, body))
  } catch (e) {
    if (e instanceof CardRefusal) return refusal(e.code, e.message)
    console.error(`atelier-server: a follow-up card request failed: ${e instanceof Error ? e.message : String(e)}`)
    return refusal("store-unavailable", "the card database failed, and the server's log says why")
  }
}
