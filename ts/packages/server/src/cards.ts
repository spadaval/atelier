// Follow-up cards: what still needs the human after a conversation is
// finished. T3 Code's sidebar shows them and carries the reply back. It and
// the agents that write them retry, so every operation here can be repeated:
// a create by its `origin_key`, a reply and its delivery by the `reply_id`
// the client made. The rules are those of Life on Rails, which kept the cards
// before (.atelier/missions/atelier-5t88/architecture.md, "Operations").
import type { Store } from "./store.ts"

export const KINDS = ["decide", "look", "warning"] as const
export const SOURCES = ["agent", "settle"] as const
export const STATES = ["open", "settled"] as const
/** How many settled cards a list holds. Open ones have no limit. */
const SETTLED_SHOWN = 200

/** The table's columns, in the order of the import and export file. */
export const COLUMNS = [
  "id", "origin_key", "kind", "subject", "body", "links", "project_name", "project_root", "t3_environment_id", "t3_project_id", "t3_thread_id", "thread_title",
  "source", "state", "snoozed_until", "reply_id", "reply_text", "replied_at", "reply_delivered_at", "reply_thread_id", "created_by", "created_at", "updated_at", "settled_at",
] as const

/** A stored card. Each timestamp is the text it arrived as, so compare two by `instant`, never as text. */
export interface CardRow {
  readonly id: string
  readonly origin_key: string | null
  readonly kind: (typeof KINDS)[number]
  readonly subject: string
  readonly body: string
  /** A JSON array of `{ label, url }`. */
  readonly links: string
  readonly project_name: string
  readonly project_root: string | null
  readonly t3_environment_id: string | null
  readonly t3_project_id: string | null
  readonly t3_thread_id: string | null
  readonly thread_title: string | null
  readonly source: (typeof SOURCES)[number]
  readonly state: (typeof STATES)[number]
  readonly snoozed_until: string | null
  readonly reply_id: string | null
  readonly reply_text: string | null
  readonly replied_at: string | null
  readonly reply_delivered_at: string | null
  readonly reply_thread_id: string | null
  readonly created_by: string | null
  readonly created_at: string
  readonly updated_at: string
  readonly settled_at: string | null
}

/** A card as clients read it. Its timestamps are in `Date.prototype.toISOString()`'s form, whatever text is stored. */
export interface Card {
  readonly id: string
  readonly origin_key: string | null
  readonly kind: CardRow["kind"]
  readonly subject: string
  readonly body: string
  readonly links: readonly { readonly label: string; readonly url: string }[]
  readonly project: { readonly name: string; readonly root: string | null; readonly t3_environment_id: string | null; readonly t3_project_id: string | null }
  readonly thread: { readonly t3_environment_id: string | null; readonly id: string; readonly title: string | null } | null
  readonly source: CardRow["source"]
  readonly state: CardRow["state"]
  readonly snoozed_until: string | null
  readonly reply: { readonly id: string; readonly text: string | null; readonly at: string | null; readonly delivered_at: string | null; readonly thread_id: string | null } | null
  readonly created_by: string | null
  readonly created_at: string
  readonly updated_at: string
  readonly settled_at: string | null
}

/** An operation that was refused, with the API's code for why. Nothing was changed. */
export class CardRefusal extends Error {
  constructor(
    readonly code: "bad-json" | "bad-input" | "not-found" | "card-settled" | "already-replied" | "reply-mismatch" | "import-conflict",
    message: string,
  ) {
    super(message)
  }
}

const bad = (message: string) => new CardRefusal("bad-input", message)

// ---- Time

const TIMESTAMP = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?(?:Z|([+-])([01]\d|2[0-3]):([0-5]\d))$/

/**
 * The instant an ISO 8601 timestamp with an offset names, in UTC to the
 * microsecond and always in one width, so that two compare as strings. Null
 * for any other text, a day that does not exist, or a year outside 0 to 9999.
 */
export function instant(text: string): string | null {
  const m = TIMESTAMP.exec(text)
  if (!m) return null
  const [, local, fraction = "", sign, hours, minutes] = m
  const at = new Date(`${local}Z`)
  // Date takes 30 February as 2 March.
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 19) !== local) return null
  const offset = sign ? (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60_000 : 0
  const utc = new Date(at.getTime() - offset).toISOString()
  return /^\d{4}-/.test(utc) ? `${utc.slice(0, 19)}.${fraction.padEnd(6, "0").slice(0, 6)}Z` : null
}

function stored(text: string): string {
  const at = instant(text)
  if (at === null) throw new Error(`the database holds ${JSON.stringify(text)} where a timestamp belongs`)
  return at
}

/** `text`'s instant as `Date.prototype.toISOString()` writes it, to the millisecond. */
const iso = (text: string) => `${stored(text).slice(0, 23)}Z`
const isoOrNull = (text: string | null) => (text === null ? null : iso(text))

// ---- What a request holds. A key that is absent and one that is null mean the same, and an unknown key is ignored.

function object(value: unknown, at: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw bad(`${at} must be an object`)
  return value as Record<string, unknown>
}

/** Every string of a request that is stored is read here, so what a write answers is what a later read gives. */
function text(value: unknown, at: string, max: number): string {
  if (typeof value !== "string") throw bad(`${at} must be a string`)
  // SQLite would store another character in its place, and take two origin_keys that differ only there for one.
  if (!value.isWellFormed()) throw bad(`${at} holds half of a UTF-16 surrogate pair, which cannot be stored`)
  if (value.length > max) throw bad(`${at} must be at most ${max} characters`)
  return value
}

/** A string that is not blank, trimmed. */
function trimmed(value: unknown, at: string, max: number): string {
  const s = text(typeof value === "string" ? value.trim() : value, at, max)
  if (!s) throw bad(`${at} must not be empty`)
  return s
}

/** The name of something outside this server, such as a T3 Code thread or environment, which is not a UUID. */
const reference = (value: unknown, at: string) => trimmed(value, at, 1000)

function oneOf<T extends string>(value: unknown, at: string, known: readonly T[]): T {
  if (!known.includes(value as T)) throw bad(`${at} must be one of ${known.join(", ")}`)
  return value as T
}

const optional = <T>(value: unknown, at: string, read: (value: unknown, at: string) => T): T | null => (value === undefined || value === null ? null : read(value, at))

/** Any 128 bits, whatever version they claim: Postgres's `uuid` columns, whose rows an import brings, check no more. */
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** `value` as a stored UUID, which is lower-case, or null where it is none. */
export function uuid(value: unknown): string | null {
  const id = typeof value === "string" ? value.toLowerCase() : ""
  return UUID.test(id) ? id : null
}

function replyId(value: unknown): string {
  const id = uuid(value)
  if (id === null) throw bad("reply_id must be a UUID")
  return id
}

function links(value: unknown, at: string): Card["links"] {
  if (!Array.isArray(value)) throw bad(`${at} must be a list`)
  if (value.length > 20) throw bad(`${at} must hold at most 20 links`)
  return value.map((entry, i) => {
    const link = object(entry, `${at}[${i}]`)
    return { label: trimmed(link.label, `${at}[${i}].label`, 200), url: trimmed(link.url, `${at}[${i}].url`, 4000) }
  })
}

// ---- The operations

function toCard(r: CardRow): Card {
  return {
    id: r.id,
    origin_key: r.origin_key,
    kind: r.kind,
    subject: r.subject,
    body: r.body,
    links: JSON.parse(r.links),
    project: { name: r.project_name, root: r.project_root, t3_environment_id: r.t3_environment_id, t3_project_id: r.t3_project_id },
    thread: r.t3_thread_id === null ? null : { t3_environment_id: r.t3_environment_id, id: r.t3_thread_id, title: r.thread_title },
    source: r.source,
    state: r.state,
    snoozed_until: isoOrNull(r.snoozed_until),
    reply: r.reply_id === null ? null : { id: r.reply_id, text: r.reply_text, at: isoOrNull(r.replied_at), delivered_at: isoOrNull(r.reply_delivered_at), thread_id: r.reply_thread_id },
    created_by: r.created_by,
    created_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
    settled_at: isoOrNull(r.settled_at),
  }
}

/** Stores a row as it is, inside a transaction of the caller's. */
export function insertCard(store: Store, row: CardRow): void {
  store.db.query(`INSERT INTO follow_up_card (${COLUMNS.join(", ")}) VALUES (${COLUMNS.map((c) => `$${c}`).join(", ")})`).run({ ...row })
}

/** Makes a card. One whose `origin_key` is stored already is given back as it is now, and `created` is false. */
export function createCard(store: Store, body: unknown): { card: Card; created: boolean } {
  const b = object(body, "the card")
  const kind = oneOf(b.kind, "kind", KINDS)
  const subject = trimmed(b.subject, "subject", 200)
  if (/[\r\n]/.test(subject)) throw bad("subject must be one line")
  const project = object(b.project, "project")
  const thread = optional(b.thread, "thread", object)
  const projectEnvironment = optional(project.t3_environment_id, "project.t3_environment_id", reference)
  const threadEnvironment = thread && optional(thread.t3_environment_id, "thread.t3_environment_id", reference)
  if (projectEnvironment && threadEnvironment && projectEnvironment !== threadEnvironment) throw bad("project and thread name different T3 environments, and a card has one")
  const now = store.now()
  const row: CardRow = {
    id: Bun.randomUUIDv7("hex", now),
    origin_key: optional(b.origin_key, "origin_key", reference),
    kind,
    subject,
    body: optional(b.body, "body", (v, at) => text(v, at, 64_000)) ?? "",
    links: JSON.stringify(optional(b.links, "links", links) ?? []),
    project_name: trimmed(project.name, "project.name", 200),
    project_root: optional(project.root, "project.root", reference),
    t3_environment_id: threadEnvironment ?? projectEnvironment,
    t3_project_id: optional(project.t3_project_id, "project.t3_project_id", reference),
    t3_thread_id: thread && reference(thread.id, "thread.id"),
    thread_title: thread && optional(thread.title, "thread.title", (v, at) => text(v, at, 1000)),
    source: optional(b.source, "source", (v, at) => oneOf(v, at, SOURCES)) ?? "agent",
    state: "open",
    snoozed_until: null,
    reply_id: null,
    reply_text: null,
    replied_at: null,
    reply_delivered_at: null,
    reply_thread_id: null,
    created_by: optional(b.created_by, "created_by", reference),
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
    settled_at: null,
  }
  return store.write(() => {
    const existing = row.origin_key === null ? null : store.db.query<CardRow, [string]>("SELECT * FROM follow_up_card WHERE origin_key = ?").get(row.origin_key)
    if (existing) return { card: toCard(existing), created: false }
    insertCard(store, row)
    return { card: toCard(row), created: true }
  })
}

/** Orders by `key`, then by `id`. */
const by = <T extends { id: string }>(key: (row: T) => string) => (a: T, b: T) => {
  const [x, y] = [key(a), key(b)]
  return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1
}

/** Orders by when the card was made. Stored offsets differ, so SQL cannot order by the column. */
export const oldestFirst = by<Pick<CardRow, "id" | "created_at">>((r) => stored(r.created_at))

/** The open cards, oldest first; with `all`, then the latest settled ones, newest first. `replied` keeps those with a reply. */
export function listCards(store: Store, { all = false, replied = false }: { all?: boolean; replied?: boolean } = {}): Card[] {
  const only = replied ? "AND reply_id IS NOT NULL" : ""
  const open = store.db.query<CardRow, []>(`SELECT * FROM follow_up_card WHERE state = 'open' ${only}`).all().sort(oldestFirst)
  if (!all) return open.map(toCard)
  const settled = store.db
    .query<{ id: string; settled_at: string | null }, []>(`SELECT id, settled_at FROM follow_up_card WHERE state = 'settled' ${only}`)
    .all()
    .sort(by((r) => (r.settled_at === null ? "" : stored(r.settled_at))))
    .reverse()
    .slice(0, SETTLED_SHOWN)
  return [...open, ...settled.map((r) => find(store, r.id))].map(toCard)
}

/** The stored card with this id, which may be any text a request holds. */
function find(store: Store, id: string): CardRow {
  const known = uuid(id)
  const found = known && store.db.query<CardRow, [string]>("SELECT * FROM follow_up_card WHERE id = ?").get(known)
  if (!found) throw new CardRefusal("not-found", "no card has that id")
  return found
}

export const getCard = (store: Store, id: string): Card => toCard(find(store, id))

/** Reads the card, lets `change` say what differs (null for nothing) and writes that, in one transaction. */
function changeCard(store: Store, id: string, change: (card: CardRow, now: string) => Partial<CardRow> | null): Card {
  return store.write(() => {
    const card = find(store, id)
    const now = store.now().toISOString()
    const changed = change(card, now)
    if (!changed) return toCard(card)
    const values = { ...changed, updated_at: now }
    const sets = Object.keys(values).map((column) => `${column} = $${column}`)
    store.db.query(`UPDATE follow_up_card SET ${sets.join(", ")} WHERE id = $id`).run({ ...values, id: card.id })
    return toCard({ ...card, ...values })
  })
}

const settle = (card: CardRow, now: string) => ({ state: "settled", snoozed_until: null, settled_at: card.settled_at ?? now }) as const

/** Settles or reopens a card: `{ state }`. */
export function setCardState(store: Store, id: string, body: unknown): Card {
  const state = oneOf(object(body, "the request").state, "state", STATES)
  return changeCard(store, id, (card, now) => {
    if (card.state === state) return null
    return state === "settled" ? settle(card, now) : { state, settled_at: null }
  })
}

/** Hides an open card until a time, or with null wakes it: `{ until }`. */
export function snoozeCard(store: Store, id: string, body: unknown): Card {
  const { until } = object(body, "the request")
  const at = until === null ? null : instant(text(until, "until", 100))
  if (until !== null && at === null) throw bad("until must be null or a timestamp with an offset, such as 2026-12-26T09:00:00Z")
  const to = isoOrNull(at)
  return changeCard(store, id, (card) => {
    if (card.state === "settled") throw new CardRefusal("card-settled", "this card is settled: reopen it before snoozing it")
    const was = card.snoozed_until === null ? null : stored(card.snoozed_until)
    // An imported time may hold microseconds, which `to` has lost.
    return was === at || card.snoozed_until === to ? null : { snoozed_until: to }
  })
}

/** Records the human's reply, which is not delivered yet: `{ reply_id, text }`. */
export function replyToCard(store: Store, id: string, body: unknown): Card {
  const b = object(body, "the request")
  const reply_id = replyId(b.reply_id)
  const reply_text = text(b.text, "text", 64_000)
  if (!reply_text.trim()) throw bad("text must not be blank")
  return changeCard(store, id, (card, now) => {
    if (card.reply_id === reply_id) return null
    // Delivery settles the card, so an open one with a delivered reply was reopened since, and takes another.
    if (card.state === "settled" && card.reply_delivered_at !== null) throw new CardRefusal("already-replied", "a reply to this card was already delivered: reopen it to reply again")
    return { reply_id, reply_text, replied_at: now, reply_delivered_at: null, reply_thread_id: null }
  })
}

/** Records that the reply reached a thread, and settles the card: `{ reply_id, thread_id }`. */
export function markReplyDelivered(store: Store, id: string, body: unknown): Card {
  const b = object(body, "the request")
  const reply_id = replyId(b.reply_id)
  const reply_thread_id = reference(b.thread_id, "thread_id")
  return changeCard(store, id, (card, now) => {
    if (card.reply_id !== reply_id) throw new CardRefusal("reply-mismatch", "that is not this card's recorded reply")
    // A late repeat must not settle a card that was reopened since.
    if (card.reply_delivered_at !== null) return null
    return { ...settle(card, now), reply_delivered_at: now, reply_thread_id }
  })
}
