// The follow-up cards API over HTTP, from a server started as its own process
// on ports the system assigns, with a data directory and token file of its
// own. The rules of each operation are cards.test.ts's; this holds what a
// client sees: statuses, codes, bodies, and who is let in. Every answer and
// every log line is kept, and the last test looks for a token in them.
import { Database } from "bun:sqlite"
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import crypto from "node:crypto"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { connect } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { loadCardsToken, opensCards } from "../src/cards-token.ts"
import { parseConfig } from "../src/config.ts"
import { databaseFile } from "../src/database.ts"
import { Desk } from "../src/server.ts"
import { Store } from "../src/store.ts"

const MAIN = join(import.meta.dir, "../src/main.ts")
const CARDS = "/api/v1/cards"
const A = "1b4e28ba-2fa1-41d2-883f-0016d3cca427"
const B = "6fa459ea-ee8a-4ca4-894e-db77e160355e"
const NONE = "0190d8f2-0000-7000-8000-000000000000"
const base = { kind: "decide", subject: "Ship it?", project: { name: "kiln" }, thread: { id: "thread:kiln" } }
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/

/** All that the servers answered and logged, and every token that must not be in it. */
const answered: string[] = []
const logs: { text: string }[] = []
const tokens = new Set<string>()

const cleanup: (() => unknown)[] = []
afterEach(async () => {
  for (const c of cleanup.splice(0).reverse()) await c()
})

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "atelier-cards-api-"))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

interface Server {
  readonly dir: string
  readonly tokenFile: string
  /** "" where the file holds none. */
  readonly token: string
  readonly urls: readonly string[]
  readonly log: { text: string }
  readonly kill: () => Promise<void>
}

/** Starts a server on `dir`, which a second start may share. */
async function serve(dir = scratch()): Promise<Server> {
  const config = join(dir, "config.toml")
  const [clones, state, data] = ["clones", "state", "data"].map((n) => JSON.stringify(join(dir, n)))
  writeFileSync(config, `caller = "ada"\nroots = [${clones}]\nfetch_seconds = 0\nstate = ${state}\ndata = ${data}\nlisten = ["127.0.0.1:0"]\nread_origins = ["t3code://app"]\n`)
  const child = Bun.spawn(["bun", MAIN, "--config", config], { env: { ...process.env, XDG_CACHE_HOME: join(dir, "cache") }, stdout: "pipe", stderr: "pipe" })
  const kill = async () => {
    child.kill("SIGKILL")
    await child.exited
  }
  cleanup.push(kill)
  const log = { text: "" }
  logs.push(log)
  const drain = async (stream: ReadableStream<Uint8Array>) => {
    for await (const part of stream) log.text += new TextDecoder().decode(part)
  }
  void drain(child.stdout)
  void drain(child.stderr)
  const urls = () => [...log.text.matchAll(/serving on (\S+)\n/g)].map((m) => m[1]!)
  while (!urls().length) {
    if (child.exitCode !== null) throw new Error(`the server ended: ${log.text}`)
    await Bun.sleep(5)
  }
  const tokenFile = join(dir, "cards-token")
  const held = existsSync(tokenFile) && statSync(tokenFile).isFile() ? readFileSync(tokenFile, "utf8").trim() : ""
  if (held) tokens.add(held)
  return { dir, tokenFile, token: held, urls: urls(), log, kill }
}

interface Asked {
  readonly method?: string
  /** An object is sent as JSON; anything else as it is. */
  readonly body?: unknown
  readonly headers?: Record<string, string>
  /** In place of the server's own; null sends none. */
  readonly token?: string | null
  /** The answer is an export: JSON Lines, given back as text. */
  readonly lines?: boolean
}

/** Asks a server, keeps the answer for the last test, and checks what holds for every card answer. */
async function ask(s: Server, path: string, { body, method = body === undefined ? "GET" : "POST", headers = {}, token = s.token, lines = false }: Asked = {}) {
  const raw = typeof body === "string" || body instanceof Uint8Array || body === undefined ? body : JSON.stringify(body)
  const r = await fetch(s.urls[0]! + path, { method, body: raw as string, headers: { ...(token === null ? {} : { authorization: `Bearer ${token}` }), ...headers } })
  const text = await r.text()
  answered.push(`${r.status} ${JSON.stringify([...r.headers])} ${text}`)
  if (path.startsWith(CARDS)) {
    expect(r.headers.get("content-type")).toBe(lines ? "application/x-ndjson; charset=utf-8" : "application/json")
    expect(r.headers.get("content-length")).toBe(String(Buffer.byteLength(text)))
    expect([...r.headers.keys()].filter((h) => h.startsWith("access-control"))).toEqual([])
  }
  return { status: r.status, body: lines ? text : JSON.parse(text) }
}

/** The status and code of a refusal, which must have the shape the frontend reads. */
async function refused(s: Server, path: string, asked: Asked = {}): Promise<string> {
  const r = await ask(s, path, asked)
  expect(r.body).toEqual({ error: { code: expect.any(String), message: expect.stringMatching(/./) } })
  return `${r.status} ${r.body.error.code}`
}

async function ok(s: Server, path: string, body?: unknown) {
  const r = await ask(s, path, { body })
  expect({ status: r.status, error: r.body.error }).toEqual({ status: 200, error: undefined })
  return r.body
}

const add = async (s: Server, more: object = {}) => (await ok(s, CARDS, { ...base, ...more })).card

/** Sends `body` twice: the second must answer as the first did. */
async function twice(s: Server, path: string, body: unknown) {
  const first = await ok(s, path, body)
  expect(await ok(s, path, body)).toEqual(first)
  return first.card
}

// Each test's own server. One for the whole file would outlive a run with
// `--bail`, as controls.ts makes: that skips `afterAll`, and not `afterEach`.
let server: Server
beforeEach(async () => {
  server = await serve()
})

describe("the routes", () => {
  test("create and get answer with every field of a card", async () => {
    const sent = {
      kind: "look", subject: "Read the draft", body: "Two options, naïve or not.\n", links: [{ label: "Draft", url: "https://example.com/d" }],
      project: { name: "kiln", root: "/srv/kiln", t3_environment_id: "env-1", t3_project_id: "project-1" },
      thread: { t3_environment_id: "env-1", id: "thread:kiln", title: "Glaze" },
      origin_key: "settle:thread:kiln", source: "settle", created_by: "thread:kiln",
    }
    const { card, created } = await ok(server, CARDS, sent)
    expect(created).toBe(true)
    expect(Object.keys(card).sort()).toEqual(["body", "created_at", "created_by", "id", "kind", "links", "origin_key", "project", "reply", "settled_at", "snoozed_until", "source", "state", "subject", "thread", "updated_at"])
    expect(card.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(card.origin_key).toBe("settle:thread:kiln")
    expect(card.kind).toBe("look")
    expect(card.subject).toBe("Read the draft")
    expect(card.body).toBe("Two options, naïve or not.\n")
    expect(card.links).toEqual([{ label: "Draft", url: "https://example.com/d" }])
    expect(card.project).toEqual({ name: "kiln", root: "/srv/kiln", t3_environment_id: "env-1", t3_project_id: "project-1" })
    expect(card.thread).toEqual({ t3_environment_id: "env-1", id: "thread:kiln", title: "Glaze" })
    expect(card.source).toBe("settle")
    expect(card.state).toBe("open")
    expect(card.snoozed_until).toBeNull()
    expect(card.reply).toBeNull()
    expect(card.created_by).toBe("thread:kiln")
    expect(card.created_at).toMatch(ISO)
    expect(card.updated_at).toBe(card.created_at)
    expect(card.settled_at).toBeNull()
    expect(await ok(server, `${CARDS}/${card.id}`)).toEqual({ card })
    // The same origin_key gives the card back, whatever else is sent.
    expect(await ok(server, CARDS, { ...base, origin_key: "settle:thread:kiln" })).toEqual({ card, created: false })
  })

  test("a create needs its required keys, gives the others their defaults, and has one environment", async () => {
    const least = { kind: "warning", subject: "Disk is full", project: { name: "kiln" } }
    const { card } = await ok(server, CARDS, least)
    expect(card).toMatchObject({ body: "", links: [], thread: null, origin_key: null, source: "agent", created_by: null, project: { name: "kiln", root: null, t3_environment_id: null, t3_project_id: null } })
    const nulls = { ...least, body: null, links: null, thread: null, origin_key: null, source: null, created_by: null, unknown: 1, project: { name: "kiln", root: null, t3_environment_id: null, t3_project_id: null } }
    const same = (await ok(server, CARDS, nulls)).card
    expect(same).toEqual({ ...card, id: same.id, created_at: same.created_at, updated_at: same.updated_at })
    expect(same.id).not.toBe(card.id)

    const env = (project: string | null, thread: string | null) => ({ ...base, project: { name: "kiln", t3_environment_id: project }, thread: { id: "thread:kiln", t3_environment_id: thread } })
    for (const [project, thread] of [["env-1", null], [null, "env-1"], ["env-1", "env-1"]] as const) {
      const made = (await ok(server, CARDS, env(project, thread))).card
      expect([made.project.t3_environment_id, made.thread.t3_environment_id]).toEqual(["env-1", "env-1"])
    }
    for (const body of [
      env("env-1", "env-2"), {}, [], null, { ...least, kind: undefined }, { ...least, kind: "done" }, { ...least, subject: " " }, { ...least, subject: "a\nb" }, { ...least, subject: "x".repeat(201) },
      { ...least, project: undefined }, { ...least, project: {} }, { ...least, body: "x".repeat(64_001) }, { ...least, links: Array(21).fill({ label: "a", url: "b" }) }, { ...least, links: [{ label: "a" }] },
      { ...least, thread: {} }, { ...least, source: "human" }, { ...least, origin_key: "" }, { ...least, created_by: 1 },
    ])
      expect(await refused(server, CARDS, { body: JSON.stringify(body) })).toBe("400 bad-input")
  })

  test("list gives the open cards oldest first, with state=all the settled ones too, and with replied=1 only those with a reply", async () => {
    const s = await serve()
    expect(await ok(s, CARDS)).toEqual({ cards: [] })
    const [one, two, three] = [await add(s, { subject: "one" }), await add(s, { subject: "two" }), await add(s, { subject: "three" })]
    await ok(s, `${CARDS}/${one.id}/state`, { state: "settled" })
    await ok(s, `${CARDS}/${three.id}/reply`, { reply_id: A, text: "Yes" })
    const subjects = async (query: string) => (await ok(s, CARDS + query)).cards.map((c: { subject: string }) => c.subject)
    expect(await subjects("")).toEqual(["two", "three"])
    expect(await subjects("?state=open")).toEqual(["two", "three"])
    expect(await subjects("?state=all")).toEqual(["two", "three", "one"])
    expect(await subjects("?replied=1")).toEqual(["three"])
    expect(await subjects("?state=all&replied=1")).toEqual(["three"])
    expect((await ok(s, CARDS)).cards[0]).toEqual(two)
    expect(await refused(s, `${CARDS}?state=settled`)).toBe("400 bad-input")
  })

  test("state settles and reopens, and each again changes nothing", async () => {
    const { id } = await add(server)
    const settled = await twice(server, `${CARDS}/${id}/state`, { state: "settled" })
    expect(settled).toMatchObject({ state: "settled", settled_at: expect.stringMatching(ISO) })
    expect(await twice(server, `${CARDS}/${id}/state`, { state: "open" })).toMatchObject({ state: "open", settled_at: null })
    for (const body of [{}, { state: "done" }]) expect(await refused(server, `${CARDS}/${id}/state`, { body })).toBe("400 bad-input")
  })

  test("snooze sets a time and null wakes, each again changes nothing, and a settled card is refused", async () => {
    const { id } = await add(server)
    const path = `${CARDS}/${id}/snooze`
    expect((await twice(server, path, { until: "2027-01-02T09:30:00+05:30" })).snoozed_until).toBe("2027-01-02T04:00:00.000Z")
    expect((await twice(server, path, { until: null })).snoozed_until).toBeNull()
    for (const body of [{}, { until: "tomorrow" }, { until: "2027-01-02T09:30:00" }]) expect(await refused(server, path, { body })).toBe("400 bad-input")
    await ok(server, `${CARDS}/${id}/state`, { state: "settled" })
    expect(await refused(server, path, { body: { until: null } })).toBe("409 card-settled")
  })

  test("a reply is recorded once, delivered once, and retried safely after its delivery", async () => {
    const { id } = await add(server)
    const [reply, delivered] = [`${CARDS}/${id}/reply`, `${CARDS}/${id}/delivered`]
    expect(await refused(server, delivered, { body: { reply_id: A, thread_id: "thread:kiln" } })).toBe("409 reply-mismatch")
    // An upper-case id is the same reply, and is kept lower-case.
    const replied = await twice(server, reply, { reply_id: A.toUpperCase(), text: "Yes, ship it" })
    expect(replied).toMatchObject({ state: "open", reply: { id: A, text: "Yes, ship it", at: expect.stringMatching(ISO), delivered_at: null, thread_id: null } })
    expect(await refused(server, delivered, { body: { reply_id: B, thread_id: "thread:kiln" } })).toBe("409 reply-mismatch")
    const done = await twice(server, delivered, { reply_id: A.toUpperCase(), thread_id: "thread:kiln" })
    expect(done).toMatchObject({ state: "settled", settled_at: expect.stringMatching(ISO), reply: { id: A, delivered_at: expect.stringMatching(ISO), thread_id: "thread:kiln" } })

    expect((await ok(server, reply, { reply_id: A, text: "Yes, ship it" })).card).toEqual(done)
    expect(await refused(server, reply, { body: { reply_id: B, text: "Wait" } })).toBe("409 already-replied")
    // Reopened, a late repeat of the delivery does not settle it, and it takes another reply.
    const reopened = (await ok(server, `${CARDS}/${id}/state`, { state: "open" })).card
    expect((await ok(server, delivered, { reply_id: A, thread_id: "thread:kiln" })).card).toEqual(reopened)
    expect((await ok(server, reply, { reply_id: B, text: "Wait" })).card).toMatchObject({ state: "open", reply: { id: B, delivered_at: null, thread_id: null } })
  })

  test("a card settled by hand takes a reply and stays settled", async () => {
    const { id } = await add(server)
    await ok(server, `${CARDS}/${id}/state`, { state: "settled" })
    expect(await twice(server, `${CARDS}/${id}/reply`, { reply_id: A, text: "Late" })).toMatchObject({ state: "settled", reply: { id: A, text: "Late" } })
    // Not delivered yet, so another replaces it.
    expect(await twice(server, `${CARDS}/${id}/reply`, { reply_id: B, text: "Later" })).toMatchObject({ state: "settled", reply: { id: B, text: "Later" } })
  })

  test("a reply or delivery with a reply_id that is no UUID, or without its text or thread, is refused", async () => {
    const { id } = await add(server)
    for (const reply_id of ["", "reply-1", `${A} `, A.replaceAll("-", ""), 1, null, undefined]) {
      expect(await refused(server, `${CARDS}/${id}/reply`, { body: { reply_id, text: "Yes" } })).toBe("400 bad-input")
      expect(await refused(server, `${CARDS}/${id}/delivered`, { body: { reply_id, thread_id: "thread:kiln" } })).toBe("400 bad-input")
    }
    for (const text of [undefined, " \n", "x".repeat(64_001)]) expect(await refused(server, `${CARDS}/${id}/reply`, { body: { reply_id: A, text } })).toBe("400 bad-input")
    for (const thread_id of [undefined, " "]) expect(await refused(server, `${CARDS}/${id}/delivered`, { body: { reply_id: A, thread_id } })).toBe("400 bad-input")
    expect((await ok(server, `${CARDS}/${id}`)).card.reply).toBeNull()
  })

  test("a card that is not there, and a path or method that is no route, are 404", async () => {
    for (const id of [NONE, "not-a-uuid", "%2e%2e%2f"]) {
      expect(await refused(server, `${CARDS}/${id}`)).toBe("404 not-found")
      expect(await refused(server, `${CARDS}/${id}/state`, { body: { state: "open" } })).toBe("404 not-found")
    }
    const { id } = await add(server)
    for (const [method, path] of [["GET", `${CARDS}/`], ["GET", `${CARDS}/${id}/state`], ["GET", `${CARDS}/${id}/state/x`], ["POST", `${CARDS}/${id}`], ["POST", `${CARDS}/${id}/constructor`], ["DELETE", `${CARDS}/${id}`], ["PUT", CARDS]] as const)
      expect(await refused(server, path, { method })).toBe("404 no-such-endpoint")
  })
})

describe("the body", () => {
  test("over 1 MiB is 413 and not JSON is 400, whatever Content-Type says", async () => {
    const path = `${CARDS}/${(await add(server)).id}/state`
    const settle = JSON.stringify({ state: "open" })
    const types = ["application/json", "text/plain", "application/x-www-form-urlencoded", "application/json; charset=latin1"]
    for (const type of types) {
      const headers = { "content-type": type }
      // Over the limit it is not parsed: this is no JSON either.
      expect(await refused(server, path, { body: "x".repeat(1024 * 1024 + 1), headers })).toBe("413 too-large")
      for (const body of ["{", "state=open", "x".repeat(1024 * 1024)]) expect(await refused(server, path, { body, headers })).toBe("400 bad-json")
      expect((await ask(server, path, { body: settle.padEnd(1024 * 1024), headers })).status).toBe(200)
    }
    // Bytes that are not UTF-8 are refused, not stored as other characters.
    expect(await refused(server, CARDS, { body: Buffer.from(JSON.stringify({ ...base, subject: "naïve" }), "latin1") })).toBe("400 bad-json")
    expect((await ok(server, CARDS, Buffer.from(JSON.stringify({ ...base, subject: "naïve ✓" })))).card.subject).toBe("naïve ✓")
    // None at all is an empty object, whose keys are then missing.
    expect(await refused(server, path, { method: "POST" })).toBe("400 bad-input")
  })
})

describe("text", () => {
  test("half of a surrogate pair is refused in a create, a reply and a delivery, and nothing is stored", async () => {
    const half = "body\ud800"
    // It is sent as the escape \ud800, so the request is JSON in UTF-8.
    expect(JSON.stringify(half)).toBe('"body\\ud800"')
    expect((await ask(server, CARDS, { body: { ...base, body: half } }))).toEqual({ status: 400, body: { error: { code: "bad-input", message: "body holds half of a UTF-16 surrogate pair, which cannot be stored" } } })
    expect(await ok(server, `${CARDS}?state=all`)).toEqual({ cards: [] })

    const { id } = await add(server)
    expect(await refused(server, `${CARDS}/${id}/reply`, { body: { reply_id: A, text: half } })).toBe("400 bad-input")
    expect((await ok(server, `${CARDS}/${id}`)).card.reply).toBeNull()
    const { card } = await ok(server, `${CARDS}/${id}/reply`, { reply_id: A, text: "Yes" })
    expect(await refused(server, `${CARDS}/${id}/delivered`, { body: { reply_id: A, thread_id: half } })).toBe("400 bad-input")
    expect(await ok(server, `${CARDS}/${id}`)).toEqual({ card })
  })

  test("any other text is read back as the write answered it", async () => {
    // A whole pair, a NUL at each end, a byte order mark, a noncharacter, U+FFFD itself, and é in two forms.
    const odd = "\0\ufeff😀 \uffff \ufffd é e\u0301\r\n\u2028\0"
    // A name is trimmed, and a subject is one line, so their ends and breaks differ.
    const name = "x\0\ufeff😀 \uffff \ufffd é e\u0301x"
    const card = await add(server, {
      subject: name, body: odd, links: [{ label: name, url: name }], origin_key: name, created_by: name,
      project: { name, root: name, t3_environment_id: name, t3_project_id: name }, thread: { id: name, title: odd },
    })
    expect(card).toMatchObject({ subject: name, body: odd, links: [{ label: name, url: name }], origin_key: name, thread: { id: name, title: odd } })
    expect(await ok(server, `${CARDS}/${card.id}`)).toEqual({ card })
    const replied = await twice(server, `${CARDS}/${card.id}/reply`, { reply_id: A, text: odd })
    expect(replied.reply.text).toBe(odd)
    const delivered = await twice(server, `${CARDS}/${card.id}/delivered`, { reply_id: A, thread_id: name })
    expect(delivered.reply.thread_id).toBe(name)
    expect(await ok(server, `${CARDS}/${card.id}`)).toEqual({ card: delivered })
  })
})

describe("export and import", () => {
  const [EXPORT, IMPORT] = [`${CARDS}/export`, `${CARDS}/import`]
  // Four rows as Postgres printed them: cards-file.test.ts says how, and tests each rule of the file.
  const FILE = readFileSync(join(import.meta.dir, "fixtures/cards-kolkata.jsonl"))
  const [SNOOZED, WAITING] = ["0190d8f2-0000-7000-8000-000000000002", "0190d8f2-0000-7000-8000-000000000003"]
  const parsed = (text: string) => text.split("\n").slice(0, -1).map((l) => JSON.parse(l))
  const exported = async (s: Server): Promise<string> => {
    const r = await ask(s, EXPORT, { lines: true })
    expect(r.status).toBe(200)
    return r.body
  }

  test("an imported file is exported with the same values, and importing it again changes nothing", async () => {
    // Empty, it still has a Content-Length, which `ask` checks.
    expect(await exported(server)).toBe("")
    expect(await ok(server, IMPORT, FILE)).toEqual({ imported: 4, present: 0 })
    const out = await exported(server)
    expect(parsed(out)).toEqual(parsed(FILE.toString()))
    expect(await ok(server, IMPORT, FILE)).toEqual({ imported: 0, present: 4 })
    expect(await exported(server)).toBe(out)
    const { cards } = await ok(server, `${CARDS}?state=all`)
    expect(cards.map((c: { created_at: string }) => c.created_at)).toEqual(["2026-12-24T23:30:00.000Z", "2026-12-25T08:51:00.123Z", "2026-12-26T09:00:00.000Z", "2026-12-25T08:51:00.123Z"])
    expect(cards[1]).toMatchObject({ id: SNOOZED, snoozed_until: "2027-01-01T09:00:00.000Z" })
    const reply_id = cards[2].reply.id
    expect(await twice(server, `${CARDS}/${WAITING}/delivered`, { reply_id, thread_id: "thread:w" })).toMatchObject({ state: "settled", reply: { id: reply_id, delivered_at: expect.stringMatching(ISO) } })
  })

  test("a file with one bad row changes nothing, and the refusal names it", async () => {
    await ok(server, IMPORT, FILE)
    const before = await exported(server)
    const [first] = parsed(before)
    const fresh = { ...first, id: NONE }
    const send = (...lines: unknown[]) => ask(server, IMPORT, { body: lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") })
    const said = async (...lines: unknown[]) => {
      const { status, body } = await send(...lines)
      return `${status} ${body.error.code} ${body.error.message}`
    }
    expect(await said(fresh, { ...first, body: "other" })).toBe(`409 import-conflict line 2: card ${first.id} is stored with another body`)
    expect(await said({ ...fresh, origin_key: "k" })).toBe(`409 import-conflict line 1: card ${NONE} has the origin_key of another stored card, 11111111-1111-1111-1111-111111111111`)
    expect(await said(fresh, "{")).toBe("400 bad-json line 2: it is not JSON in UTF-8")
    expect(await said(fresh, { ...fresh, id: A, state: "done" })).toBe("400 bad-input line 2: state must be one of open, settled")
    expect(await exported(server)).toBe(before)
    expect(await ok(server, IMPORT, JSON.stringify(fresh))).toEqual({ imported: 1, present: 0 })
  })

  test("no body at all imports nothing, and neither route takes another method", async () => {
    expect(await ok(server, IMPORT, "")).toEqual({ imported: 0, present: 0 })
    expect(await refused(server, EXPORT, { method: "POST" })).toBe("404 no-such-endpoint")
    expect(await refused(server, IMPORT)).toBe("404 not-found")
    expect(await refused(server, `${IMPORT}/state`, { body: { state: "open" } })).toBe("404 not-found")
  })

  test("needs the token", async () => {
    for (const token of [null, "wrong"]) {
      expect(await refused(server, EXPORT, { token })).toBe("401 unauthorized")
      expect(await refused(server, IMPORT, { token, body: FILE })).toBe("401 unauthorized")
    }
    expect(await exported(server)).toBe("")
  })

  test("an import takes a body of 64 MiB, and a longer one is 413", async () => {
    const MIB = 1024 * 1024
    // Spaces after a row, which JSON allows: the size is what is tested here.
    const body = Buffer.alloc(64 * MIB + 1, " ")
    FILE.copy(body, 0, 0, FILE.indexOf(10))
    expect(await refused(server, IMPORT, { body })).toBe("413 too-large")
    expect(await ok(server, IMPORT, body.subarray(0, -1))).toEqual({ imported: 1, present: 0 })
  }, 30_000)

  test("an export's Content-Length is its length in bytes, as the tunnel reads it", async () => {
    const empty = await tunnelled(server, "GET", EXPORT)
    expect([empty.status, empty.length, empty.body.length]).toEqual([200, 0, 0])
    await ok(server, IMPORT, FILE)
    const r = await tunnelled(server, "GET", EXPORT)
    expect([r.status, r.length]).toEqual([200, r.body.length])
    expect(r.body.toString().length).toBeLessThan(r.length)
    expect(parsed(r.body.toString())).toEqual(parsed(FILE.toString()))
  })
})

/**
 * One request over a socket of its own, as the T3 Code tunnel sends it: all
 * that comes back until the server closes, and whether any of it came before
 * the body's last byte was sent, which waits for `pause`.
 */
function tunnelled(s: Server, method: string, path: string, text: string | Buffer = "", pause?: () => Promise<unknown>): Promise<{ status: number; length: number; body: Buffer; early: boolean }> {
  const { hostname, port } = new URL(s.urls[0]!)
  const body = Buffer.from(text)
  const head = [
    `${method} ${path} HTTP/1.0`, `Host: 127.0.0.1:${port}`, "Accept: application/json", `Authorization: Bearer ${s.token}`, "Connection: close",
    ...(body.length ? ["Content-Type: application/json", `Content-Length: ${body.length}`] : []), "\r\n",
  ].join("\r\n")
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = []
    let early = false
    let sent = false
    const socket = connect(Number(port), hostname, async () => {
      socket.write(head)
      if (pause) {
        socket.write(body.subarray(0, -1))
        await pause()
        early = parts.length > 0
      }
      sent = true
      socket.write(pause ? body.subarray(-1) : body)
    })
    socket.on("data", (part: Buffer) => parts.push(part))
    socket.on("error", reject)
    socket.on("close", () => {
      const all = Buffer.concat(parts)
      answered.push(all.toString())
      const end = all.indexOf("\r\n\r\n")
      const top = all.subarray(0, end).toString()
      const lengths = [...top.matchAll(/^content-length:\s*(\d+)\s*$/gim)].map((m) => Number(m[1]))
      expect(lengths).toHaveLength(1)
      early ||= pause !== undefined && !sent
      resolve({ status: Number(/^HTTP\/1\.[01] (\d{3})/.exec(top)?.[1]), length: lengths[0]!, body: all.subarray(end + 4), early })
    })
  })
}

describe("a request as the T3 Code tunnel writes it", () => {
  test("gets an answer whose Content-Length is its body's length in bytes", async () => {
    const posted = await tunnelled(server, "POST", CARDS, JSON.stringify({ ...base, subject: "Größe ✓ 𝄞" }))
    expect([posted.status, posted.length]).toEqual([200, posted.body.length])
    const { card } = JSON.parse(posted.body.toString())
    expect(card.subject).toBe("Größe ✓ 𝄞")
    // Its characters are fewer than its bytes, so a length in characters would differ.
    expect(posted.body.toString().length).toBeLessThan(posted.length)
    const got = await tunnelled(server, "GET", `${CARDS}/${card.id}`)
    expect([got.status, got.length]).toEqual([200, got.body.length])
    expect(JSON.parse(got.body.toString())).toEqual({ card })
  })

  test("with a body far over the limit, gets the whole refusal, and only once it has sent the body", async () => {
    // An answer while the client still sends may break the connection, and whether it does depends on the host. So this looks for the answer.
    const r = await tunnelled(server, "POST", CARDS, Buffer.alloc(4 * 1024 * 1024, 97), async () => {
      await ok(server, CARDS)
      await Bun.sleep(300)
    })
    expect(r.early).toBe(false)
    expect([r.status, r.length]).toEqual([413, r.body.length])
    expect(JSON.parse(r.body.toString()).error.code).toBe("too-large")
  })
})

test("a reply answered with 200 is there after the server is killed with SIGKILL", async () => {
  const first = await serve()
  const { id } = await add(first)
  const { card } = await ok(first, `${CARDS}/${id}/reply`, { reply_id: A, text: "Yes, ship it" })
  await first.kill()
  const second = await serve(first.dir)
  expect(second.token === first.token).toBe(true)
  expect(await ok(second, `${CARDS}/${id}`)).toEqual({ card })
  expect(card.reply).toMatchObject({ id: A, text: "Yes, ship it", delivered_at: null })
})

describe("the token", () => {
  test("is made at the first start, for its owner only, and never replaced", async () => {
    const s = await serve()
    // Compared outside `expect`, here and below, so that a failure prints no token.
    expect(/^[0-9a-f]{64}$/.test(readFileSync(s.tokenFile, "utf8"))).toBe(true)
    expect(statSync(s.tokenFile).mode & 0o777).toBe(0o600)
    expect(s.token === server.token).toBe(false)
    const dir = scratch()
    const mine = "AB".repeat(32)
    writeFileSync(join(dir, "cards-token"), mine, { mode: 0o600 })
    const kept = await serve(dir)
    expect(readFileSync(kept.tokenFile, "utf8") === mine).toBe(true)
    expect(await ok(kept, CARDS)).toEqual({ cards: [] })
  })

  test("is needed on every route, in the Authorization header and nowhere else", async () => {
    const { token } = server
    const { id } = await add(server)
    const wrong = (token[0] === "0" ? "1" : "0") + token.slice(1)
    const attempts: Asked[] = [
      { token: null },
      ...[wrong, token.slice(0, -1), `${token}0`, "", server.tokenFile].map((t) => ({ token: t })),
      ...[token, `Basic ${token}`, `bearer ${token}`, `Token ${token}`].map((authorization) => ({ token: null, headers: { authorization } })),
      { token: null, headers: { cookie: `token=${token}`, "x-api-key": token } },
    ]
    for (const asked of attempts) expect(await refused(server, CARDS, asked)).toBe("401 unauthorized")
    for (const key of ["token", "access_token", "authorization"]) expect(await refused(server, `${CARDS}?${key}=${token}`, { token: null })).toBe("401 unauthorized")
    expect(await refused(server, `${CARDS}/${id}/reply`, { token: null, body: { reply_id: A, text: "Yes", token } })).toBe("401 unauthorized")
    for (const path of ["", "/", `/${id}`, "/none/such/route"]) expect(await refused(server, CARDS + path, { token: null })).toBe("401 unauthorized")
    expect(await refused(server, `${CARDS}/export`, { token: null })).toBe("401 unauthorized")
    for (const action of ["state", "snooze", "delivered"]) expect(await refused(server, `${CARDS}/${id}/${action}`, { token: null, body: {} })).toBe("401 unauthorized")
    expect((await ok(server, `${CARDS}/${id}`)).card.reply).toBeNull()
  })

  test("is compared whole, wherever a wrong one first differs", () => {
    const token = "0123456789abcdef".repeat(4)
    const file = join(scratch(), "cards-token")
    writeFileSync(file, token, { mode: 0o600 })
    const held = loadCardsToken(file)
    const compared = spyOn(crypto, "timingSafeEqual")
    try {
      const changed = (at: number) => `${token.slice(0, at)}f${token.slice(at + 1)}`
      const given = [token, changed(0), changed(32), changed(62), token.slice(1), "x"]
      expect(given.map((t) => opensCards(`Bearer ${t}`, held))).toEqual([true, false, false, false, false, false])
      // Each reached the one comparison that takes the same time for all, with nothing before it that looked at the token.
      expect(compared).toHaveBeenCalledTimes(given.length)
      for (const [a, b] of compared.mock.calls) expect([a.byteLength, b.byteLength]).toEqual([32, 32])
    } finally {
      compared.mockRestore()
    }
  })

  const OTHER = "cd".repeat(32)
  test.each<[string, string, (file: string) => void]>([
    ["others can read", "others can read or write", (f) => { writeFileSync(f, OTHER); chmodSync(f, 0o644) }],
    ["its group can write", "others can read or write", (f) => { writeFileSync(f, OTHER); chmodSync(f, 0o620) }],
    ["is empty", "does not hold 64 hex digits", (f) => writeFileSync(f, "", { mode: 0o600 })],
    ["holds a digit too few", "does not hold 64 hex digits", (f) => writeFileSync(f, OTHER.slice(1), { mode: 0o600 })],
    ["holds a token and a newline", "does not hold 64 hex digits", (f) => writeFileSync(f, `${OTHER}\n`, { mode: 0o600 })],
    ["holds 64 characters that are not hex", "does not hold 64 hex digits", (f) => writeFileSync(f, "secret-z".repeat(8), { mode: 0o600 })],
    ["is a directory", "is not a regular file", (f) => mkdirSync(f)],
    ["is a link to nothing", "ENOENT", (f) => symlinkSync(`${f}-gone`, f)],
  ])("from a file that %s opens no card route, and every other route answers as before", async (_, why, make) => {
    const dir = scratch()
    make(join(dir, "cards-token"))
    for (const secret of [OTHER, "secret-z".repeat(8)]) tokens.add(secret)
    const s = await serve(dir)
    for (const token of [OTHER, "", null]) {
      expect(await refused(s, CARDS, { token })).toBe("503 token-unavailable")
      expect(await refused(s, CARDS, { token, body: base })).toBe("503 token-unavailable")
    }
    expect(s.log.text.split("follow-up cards are unavailable")).toHaveLength(2)
    expect(s.log.text).toContain(why)
    // It is left as it was found.
    expect(readdirSync(dir)).toContain("cards-token")
    expect(existsSync(`${s.tokenFile}-gone`)).toBe(false)
    for (const path of ["/api/repos", "/api/inbox", "/api/threads", "/api/none", "/"]) expect(await ask(s, path)).toEqual(await ask(server, path))
  })

  test("changes nothing on any other route", async () => {
    for (const path of ["/api/repos", "/api/none", "/api/programs", "/api/v1", "/api/v1/cardsets"]) {
      const without = await ask(server, path, { token: null })
      expect(await ask(server, path)).toEqual(without)
      expect(await ask(server, path, { token: "wrong" })).toEqual(without)
    }
  })
})

test("on a listener that is not loopback a card path is an unknown route, even with the right token", async () => {
  // No configuration names such a listener, so `handle` is given the address it is bound to, as serveDesk gives it.
  const dir = scratch()
  const desk = new Desk(parseConfig({ caller: "ada", roots: [join(dir, "clones")], fetch_seconds: 0, state: join(dir, "state"), read_origins: ["t3code://app"] }, join(dir, "config.toml")), {
    forge: { listPullRequests: async () => [], checks: async () => [] },
    builtFrom: "test",
  })
  const store = Store.open(join(dir, "data"))
  cleanup.push(() => store.close())
  desk.cards = { store, token: loadCardsToken(join(dir, "cards-token")) }
  const token = readFileSync(join(dir, "cards-token"), "utf8")
  tokens.add(token)
  const send = (boundHost: string, at: string, body: unknown, more: Record<string, string>) =>
    desk.handle(new Request(`http://localhost${at}`, { method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined, headers: { host: "localhost", ...more } }), boundHost)
  const onLoopback = async (at: string, body?: unknown) => {
    const r = await send("127.0.0.1", at, body, { authorization: `Bearer ${token}` })
    expect(r.status).toBe(200)
    return r.json()
  }
  const { id } = (await onLoopback(CARDS, base)).card
  const headers = { "x-forwarded-for": "127.0.0.1", "x-forwarded-host": "localhost" }
  const requests: [string, unknown?][] = [["", undefined], [`/${id}`], ["/none"], ["", base], [`/${id}/state`, { state: "settled" }], [`/${id}/snooze`, { until: null }], [`/${id}/reply`, { reply_id: A, text: "Yes" }], [`/${id}/delivered`, { reply_id: A, thread_id: "t" }], ["/export"], ["/import", {}]]
  for (const [path, body] of requests) {
    const beyond = async (at: string, token: string | null) => {
      const r = await send("0.0.0.0", at, body, { ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}) })
      const text = await r.text()
      answered.push(text)
      return { status: r.status, text, headers: [...r.headers] }
    }
    const unknown = await beyond("/api/none", null)
    expect(unknown.status).toBe(404)
    expect(await beyond(CARDS + path, token)).toEqual(unknown)
    expect(await beyond(CARDS + path, null)).toEqual(unknown)
  }
  // Nothing was written through it.
  const { cards } = await onLoopback(`${CARDS}?state=all`)
  expect(cards).toEqual([expect.objectContaining({ id, state: "open", reply: null })])
})

test("no card answer grants another origin, and none answers a preflight", async () => {
  // `ask` holds that no card answer has an access-control header. This origin may read other routes.
  const headers = { origin: "t3code://app" }
  const read = await fetch(`${server.urls[0]}/api/repos`, { headers })
  expect(read.headers.get("access-control-allow-origin")).toBe("t3code://app")
  expect((await ask(server, CARDS, { headers })).status).toBe(200)
  expect(await refused(server, CARDS, { headers, token: null })).toBe("401 unauthorized")
  const { id } = await add(server)
  const preflight = { ...headers, "access-control-request-method": "POST", "access-control-request-headers": "authorization" }
  for (const path of [CARDS, `${CARDS}/${id}`, `${CARDS}/${id}/reply`]) {
    expect(await refused(server, path, { method: "OPTIONS", headers: preflight, token: null })).toBe("401 unauthorized")
    expect(await refused(server, path, { method: "OPTIONS", headers: preflight })).toBe("404 no-such-endpoint")
  }
})

test("a request to a host name the server does not answer to is refused as on every route", async () => {
  const r = await fetch(server.urls[0] + CARDS, { headers: { host: "elsewhere.example", authorization: `Bearer ${server.token}` } })
  answered.push(await r.text())
  expect(r.status).toBe(403)
})

describe("a database that fails", () => {
  test("to open makes the card routes answer 503, once the token is right", async () => {
    const dir = scratch()
    mkdirSync(join(dir, "data"))
    writeFileSync(databaseFile(join(dir, "data")), "this is no database\n".repeat(200))
    const s = await serve(dir)
    expect(await refused(s, CARDS)).toBe("503 store-unavailable")
    expect(await refused(s, CARDS, { body: base })).toBe("503 store-unavailable")
    expect(await refused(s, CARDS, { token: "wrong" })).toBe("401 unauthorized")
    expect((await ask(s, "/api/repos")).status).toBe(200)
  })

  test("on one request is 503 for that request, logged, and the next is answered", async () => {
    const s = await serve()
    const [broken, good] = [await add(s), await add(s)]
    const db = new Database(databaseFile(join(s.dir, "data")))
    db.query("UPDATE follow_up_card SET created_at = 'noon' WHERE id = ?").run(broken.id)
    db.close()
    expect(await refused(s, `${CARDS}/${broken.id}`)).toBe("503 store-unavailable")
    expect(await ok(s, `${CARDS}/${good.id}`)).toEqual({ card: good })
    expect(s.log.text).toContain("a follow-up card request failed")
  })
})

// Last, so that it reads what every test above left.
test("no token is in anything a server answered or logged", async () => {
  const { token } = server
  for (const given of [token, null]) {
    for (const path of [`/${token}`, `/${token}/state`, `/x/${token}`, `/x/y/${token}`, `?state=${token}`]) await refused(server, CARDS + path, { token: given })
    await ask(server, `${CARDS}?token=${token}`, { token: given })
    for (const body of [token, `{"${token}`, { kind: token }, { ...base, kind: token }, { ...base, source: token }, { ...base, subject: `${token}\n${token}` }, { ...base, links: [token] }]) for (const path of [CARDS, `${CARDS}/import`]) await refused(server, path, { token: given, body })
    await refused(server, `${CARDS}/${NONE}/reply`, { token: given, body: { reply_id: token, text: token } })
  }
  expect(tokens.size).toBeGreaterThan(3)
  expect(answered.length).toBeGreaterThan(100)
  const everything = [...answered, ...logs.map((l) => l.text)].join("\n").toLowerCase()
  expect(everything).toContain("serving on")
  // Counted, so that a failure prints no token.
  expect([...tokens].filter((t) => everything.includes(t.toLowerCase())).length).toBe(0)
})
