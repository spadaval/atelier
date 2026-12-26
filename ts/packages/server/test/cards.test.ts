// The follow-up card operations. Their callers retry, so most of this is
// about a repeat: it must not make a second card, lose a reply, settle a
// card twice or move `updated_at`.
import { Database } from "bun:sqlite"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Card, COLUMNS, CardRefusal, type CardRow, createCard, getCard, instant, listCards, markReplyDelivered, replyToCard, setCardState, snoozeCard } from "../src/cards.ts"
import { databaseFile } from "../src/database.ts"
import { Store } from "../src/store.ts"

const A = "1b4e28ba-2fa1-41d2-883f-0016d3cca427"
const B = "6fa459ea-ee8a-4ca4-894e-db77e160355e"
const base = { kind: "decide", subject: "Ship it?", project: { name: "kiln" } }

let store: Store
let dir: string
let at = 0
beforeEach(() => {
  at = Date.parse("2026-12-26T09:00:00.000Z")
  dir = mkdtempSync(join(tmpdir(), "atelier-cards-"))
  // Each reading of the clock is a second later than the last, so a change that should not be one shows.
  store = Store.open(dir, { now: () => new Date((at += 1000)) })
})
afterEach(() => {
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

const add = (more: object = {}) => createCard(store, { ...base, ...more }).card
const count = () => listCards(store, { all: true }).length

/** The code an operation is refused with, having changed no stored row. */
function refused(run: () => unknown): string {
  const rows = () => store.db.query("SELECT * FROM follow_up_card ORDER BY id").all()
  const before = rows()
  try {
    run()
  } catch (e) {
    if (!(e instanceof CardRefusal)) throw e
    expect(rows()).toEqual(before)
    return e.code
  }
  throw new Error("it was not refused")
}

/** Runs `change` twice, and gives the card, which the repeat must return with nothing changed. */
function twice(change: () => Card): Card {
  const first = change()
  expect(change()).toEqual(first)
  expect(getCard(store, first.id)).toEqual(first)
  return first
}

/** Stores a row as an import does, with its timestamps as they are given. */
function put(row: Partial<CardRow>): string {
  const full = {
    ...Object.fromEntries(COLUMNS.map((c) => [c, null])),
    id: Bun.randomUUIDv7(), kind: "look", subject: "Imported", body: "", links: "[]", project_name: "kiln", source: "agent", state: "open",
    created_at: "2026-12-01T00:00:00+00:00", updated_at: "2026-12-01T00:00:00+00:00", ...row,
  }
  store.db.query(`INSERT INTO follow_up_card (${COLUMNS.join(", ")}) VALUES (${COLUMNS.map((c) => `$${c}`).join(", ")})`).run(full)
  return full.id
}

describe("create", () => {
  test("every key is kept, and read back in the shape clients know", () => {
    const sent = {
      kind: "look", subject: "Read the draft", body: "Two options.\n", links: [{ label: "Draft", url: "https://example.com/d" }],
      project: { name: "kiln", root: "/srv/kiln", t3_environment_id: "env-1", t3_project_id: "p-1" },
      thread: { t3_environment_id: "env-1", id: "mcp:launch:a85abf1a", title: "Ship kiln" },
      origin_key: "settle:env-1:m-1", source: "settle", created_by: "t3-frontend",
    }
    const { card, created } = createCard(store, { ...sent, unknown: "ignored" })
    expect(created).toBe(true)
    expect(card).toEqual({
      ...sent, id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-7/), state: "open", snoozed_until: null, reply: null,
      created_at: "2026-12-26T09:00:01.000Z", updated_at: "2026-12-26T09:00:01.000Z", settled_at: null,
    } as Card)
    expect(getCard(store, card.id)).toEqual(card)
    expect(getCard(store, card.id.toUpperCase())).toEqual(card)
  })

  test("an optional key may be absent or null", () => {
    const bare = { body: "", links: [], project: { name: "kiln", root: null, t3_environment_id: null, t3_project_id: null }, thread: null, origin_key: null, source: "agent", created_by: null }
    expect(add()).toMatchObject(bare)
    expect(add({ body: null, links: null, project: { name: "kiln", root: null, t3_environment_id: null, t3_project_id: null }, thread: null, origin_key: null, source: null, created_by: null })).toMatchObject(bare)
    expect(add({ thread: { id: "t-1", title: null, t3_environment_id: null } }).thread).toEqual({ id: "t-1", title: null, t3_environment_id: null })
  })

  test("what is trimmed is measured after trimming, and each limit is inclusive", () => {
    const long = "x".repeat(1000)
    const card = add({
      subject: ` ${"s".repeat(200)}\n`, body: " b ".padEnd(64_000), links: Array(20).fill({ label: ` ${"l".repeat(200)} `, url: ` ${"u".repeat(4000)} ` }),
      project: { name: ` ${"n".repeat(200)} `, root: ` ${long} ` }, thread: { id: ` ${long} `, title: " t ".padEnd(1000) }, origin_key: ` ${long} `, created_by: ` ${long} `,
    })
    expect(card.subject).toBe("s".repeat(200))
    expect(card.body).toBe(" b ".padEnd(64_000))
    expect(card.links[19]).toEqual({ label: "l".repeat(200), url: "u".repeat(4000) })
    expect(card.project).toMatchObject({ name: "n".repeat(200), root: long })
    expect(card.thread).toMatchObject({ id: long, title: " t ".padEnd(1000) })
    expect(card).toMatchObject({ origin_key: long, created_by: long })
  })

  test("a body that breaks the contract is refused, and stores nothing", () => {
    const link = { label: "a", url: "https://a" }
    const long = "x".repeat(1001)
    for (const body of [
      undefined, null, "card", [], {},
      { ...base, kind: "done" }, { ...base, kind: undefined }, { ...base, source: "human" },
      { ...base, subject: undefined }, { ...base, subject: "  " }, { ...base, subject: "two\nlines" }, { ...base, subject: "two\rlines" }, { ...base, subject: "x".repeat(201) }, { ...base, subject: 1 },
      { ...base, body: "x".repeat(64_001) }, { ...base, body: 1 },
      { ...base, links: {} }, { ...base, links: ["https://a"] }, { ...base, links: Array(21).fill(link) }, { ...base, links: [{ ...link, label: " " }] }, { ...base, links: [{ label: "a" }] },
      { ...base, links: [{ ...link, label: "x".repeat(201) }] }, { ...base, links: [{ ...link, url: "x".repeat(4001) }] },
      { ...base, project: undefined }, { ...base, project: {} }, { ...base, project: { name: "x".repeat(201) } }, { ...base, project: { name: "a", root: "" } }, { ...base, project: { name: "a", t3_project_id: long } },
      { ...base, thread: {} }, { ...base, thread: "t" }, { ...base, thread: { id: long } }, { ...base, thread: { id: "t", title: long } },
      { ...base, origin_key: " " }, { ...base, origin_key: long }, { ...base, created_by: 7 },
    ])
      expect([body, refused(() => createCard(store, body))]).toEqual([body, "bad-input"])
    expect(count()).toBe(0)
  })

  test("a string that is not well-formed Unicode is refused wherever a card stores one", () => {
    // Each half of a surrogate pair by itself: SQLite would store U+FFFD for it, or for one end of it.
    for (const bad of ["a\ud83d", "\ude00b", "a\ude00\ud83db"]) {
      const project = (more: object) => ({ ...base, project: { name: "kiln", ...more } })
      const thread = (more: object) => ({ ...base, thread: { id: "t", ...more } })
      for (const body of [
        { ...base, subject: bad }, { ...base, body: bad }, { ...base, links: [{ label: bad, url: "https://a" }] }, { ...base, links: [{ label: "a", url: bad }] },
        project({ name: bad }), project({ root: bad }), project({ t3_environment_id: bad }), project({ t3_project_id: bad }),
        thread({ id: bad }), thread({ t3_environment_id: bad }), thread({ title: bad }), { ...base, origin_key: bad }, { ...base, created_by: bad },
      ])
        expect([body, refused(() => createCard(store, body))]).toEqual([body, "bad-input"])
      expect(count()).toBe(0)
    }
  })

  test("a card has one environment: its thread's, else its project's, and two that differ are refused", () => {
    const made = (project: string | null, thread: string | null) => add({ project: { name: "kiln", t3_environment_id: project }, thread: { id: "t", t3_environment_id: thread } })
    for (const [project, thread, both] of [["e", null, "e"], [null, "e", "e"], ["e", " e ", "e"], [null, null, null]] as const) {
      const card = made(project, thread)
      expect([card.project.t3_environment_id, card.thread!.t3_environment_id]).toEqual([both, both])
    }
    expect(refused(() => made("one", "two"))).toBe("bad-input")
  })

  test("one origin_key makes one card, given back as it is now, and none makes a new card each time", () => {
    const first = createCard(store, { ...base, origin_key: "k" })
    expect(first.created).toBe(true)
    const again = () => createCard(store, { ...base, kind: "warning", subject: "Changed", project: { name: "other" }, origin_key: " k " })
    expect(again()).toEqual({ card: first.card, created: false })
    replyToCard(store, first.card.id, { reply_id: A, text: "Yes" })
    const settled = setCardState(store, first.card.id, { state: "settled" })
    expect(again()).toEqual({ card: settled, created: false })
    expect(count()).toBe(1)
    expect(add().id).not.toBe(add().id)
    expect(count()).toBe(3)
  })
})

test("get: an id that is no UUID, or no card's, is not found", () => {
  add()
  for (const id of ["nope", "", A, `${A}x`]) {
    expect(refused(() => getCard(store, id))).toBe("not-found")
    expect(refused(() => setCardState(store, id, { state: "settled" }))).toBe("not-found")
    expect(refused(() => snoozeCard(store, id, { until: null }))).toBe("not-found")
    expect(refused(() => replyToCard(store, id, { reply_id: A, text: "Yes" }))).toBe("not-found")
    expect(refused(() => markReplyDelivered(store, id, { reply_id: A, thread_id: "t" }))).toBe("not-found")
  }
})

describe("list", () => {
  const ids = (options = {}) => listCards(store, options).map((c) => c.id)

  test("open cards oldest first, snoozed ones too, then with `all` the settled ones, newest first", () => {
    const [one, two, three, four] = [add(), add(), add(), add()].map((c) => c.id) as [string, string, string, string]
    snoozeCard(store, two, { until: "2099-01-01T00:00:00Z" })
    setCardState(store, four, { state: "settled" })
    replyToCard(store, three, { reply_id: A, text: "Yes" })
    markReplyDelivered(store, three, { reply_id: A, thread_id: "t" })
    replyToCard(store, one, { reply_id: B, text: "Soon" })
    expect(ids()).toEqual([one, two])
    expect(ids({ all: true })).toEqual([one, two, three, four])
    expect(ids({ replied: true })).toEqual([one])
    expect(ids({ all: true, replied: true })).toEqual([one, three])
  })

  test("order is by instant to the microsecond, whatever the stored offset, then by id", () => {
    // As text, each list would sort otherwise.
    const times = ["2026-12-26T09:00:00+05:00", "2026-12-26T02:00:00-03:00", "2026-12-26T05:00:00.000001Z", "2026-12-26T05:00:00.0001+00:00", "2026-12-26T00:30:00-05:00"]
    const uuids = (first: string) => times.map((_, i) => `${first}0000000-0000-7000-8000-00000000000${9 - i}`)
    const [open, settled] = [uuids("a"), uuids("b")]
    for (const i of [3, 0, 4, 2, 1]) {
      put({ id: open[i], created_at: times[i] })
      put({ id: settled[i], state: "settled", settled_at: times[i] })
    }
    const same = "a0000000-0000-7000-8000-000000000001"
    put({ id: same, created_at: "2026-12-26T06:00:00+02:00" })
    expect(ids()).toEqual([same, ...open])
    expect(ids({ all: true }).slice(6)).toEqual([...settled].reverse())
  })

  test("the cap of 200 is on settled cards, and never hides an open one", () => {
    const time = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString()
    store.write(() => {
      for (let i = 0; i < 205; i++) {
        put({ created_at: time(i) })
        put({ created_at: time(i), state: "settled", settled_at: time(i) })
      }
    })
    const all = listCards(store, { all: true })
    expect(all.filter((c) => c.state === "open")).toHaveLength(205)
    const settled = all.slice(205)
    expect(settled).toHaveLength(200)
    expect([settled[0]!.settled_at, settled[199]!.settled_at]).toEqual([time(204), time(5)])
  })
})

describe("state and snooze", () => {
  test("settling wakes the card and stamps it once, and reopening clears the stamp", () => {
    const { id } = add()
    snoozeCard(store, id, { until: "2099-01-01T00:00:00Z" })
    const settled = twice(() => setCardState(store, id, { state: "settled" }))
    expect(settled).toMatchObject({ state: "settled", snoozed_until: null })
    expect(settled.settled_at).toBe(settled.updated_at)
    expect(twice(() => setCardState(store, id, { state: "open" }))).toMatchObject({ state: "open", settled_at: null })
    for (const body of [undefined, {}, { state: "done" }, { state: null }]) expect(refused(() => setCardState(store, id, body))).toBe("bad-input")
  })

  test("a snooze takes a timestamp with an offset, and null wakes the card", () => {
    const { id } = add()
    const until = (value: unknown) => snoozeCard(store, id, { until: value })
    const snoozed = twice(() => until("2099-01-01T09:00:00.000+02:00"))
    expect(snoozed.snoozed_until).toBe("2099-01-01T07:00:00.000Z")
    // The same instant written another way is the same snooze.
    expect(until("2099-01-01T07:00:00Z")).toEqual(snoozed)
    expect(twice(() => until("2099-01-01T07:00:00.123456Z")).snoozed_until).toBe("2099-01-01T07:00:00.123Z")
    expect(twice(() => until(null)).snoozed_until).toBeNull()
    for (const value of [undefined, "", "tomorrow", 1, "2099-01-01", "2099-01-01T09:00:00", "2099-02-30T09:00:00Z", "2099-01-01T24:00:00Z", "9999-12-31T23:59:59-01:00", "2099-01-01T09:00Z"])
      expect([value, refused(() => until(value))]).toEqual([value, "bad-input"])
  })

  test("a snooze imported to the microsecond is not changed by the same instant, and is by the next one", () => {
    const id = put({ snoozed_until: "2099-01-01T09:00:00.123456+02:00" })
    const before = getCard(store, id)
    expect(snoozeCard(store, id, { until: "2099-01-01T07:00:00.123456Z" })).toEqual(before)
    expect(snoozeCard(store, id, { until: "2099-01-01T07:00:00.123457Z" }).updated_at).not.toBe(before.updated_at)
  })

  test("a settled card is neither snoozed nor woken", () => {
    const { id } = add()
    setCardState(store, id, { state: "settled" })
    for (const until of ["2099-01-01T00:00:00Z", null]) expect(refused(() => snoozeCard(store, id, { until }))).toBe("card-settled")
  })
})

describe("reply and delivery", () => {
  const reply = (id: string, reply_id: unknown, text: unknown = "Yes") => replyToCard(store, id, { reply_id, text })
  const deliver = (id: string, reply_id: unknown, thread_id: unknown = "t-1") => markReplyDelivered(store, id, { reply_id, thread_id })

  test("a reply is kept until it is delivered, which settles the card once", () => {
    const { id } = add()
    snoozeCard(store, id, { until: "2099-01-01T00:00:00Z" })
    const replied = twice(() => reply(id, A.toUpperCase(), " Yes\n"))
    expect(replied).toMatchObject({ state: "open", snoozed_until: "2099-01-01T00:00:00.000Z", reply: { id: A, text: " Yes\n", at: replied.updated_at, delivered_at: null, thread_id: null } })
    // The recorded reply wins over a repeat with other words.
    expect(reply(id, A, "No")).toEqual(replied)
    // Until delivery, another reply replaces it.
    expect(twice(() => reply(id, B, "No")).reply).toMatchObject({ id: B, text: "No" })
    expect(refused(() => deliver(id, A))).toBe("reply-mismatch")

    const done = twice(() => deliver(id, B.toUpperCase(), " t-1 "))
    expect(done).toMatchObject({ state: "settled", snoozed_until: null, settled_at: done.updated_at, reply: { id: B, text: "No", delivered_at: done.updated_at, thread_id: "t-1" } })
    expect(deliver(id, B, "t-2")).toEqual(done)
    // The delivered reply again changes nothing, and another is refused.
    expect(reply(id, B)).toEqual(done)
    expect(refused(() => reply(id, A))).toBe("already-replied")
  })

  test("a card reopened after a delivery stays open through late repeats, and takes a new reply", () => {
    const { id } = add()
    reply(id, A)
    const done = deliver(id, A)
    const open = setCardState(store, id, { state: "open" })
    expect(open.reply).toEqual(done.reply)
    expect(deliver(id, A)).toEqual(open)
    expect(reply(id, A)).toEqual(open)
    expect(twice(() => reply(id, B, "Actually, no"))).toMatchObject({ state: "open", reply: { id: B, text: "Actually, no", delivered_at: null, thread_id: null } })
    expect(twice(() => deliver(id, B))).toMatchObject({ state: "settled", reply: { id: B } })
  })

  test("a card settled by hand takes a reply, stays settled, and keeps when it was settled on delivery", () => {
    const { id } = add()
    const { settled_at } = setCardState(store, id, { state: "settled" })
    expect(twice(() => reply(id, A))).toMatchObject({ state: "settled", settled_at, reply: { id: A } })
    expect(twice(() => reply(id, B))).toMatchObject({ state: "settled", settled_at, reply: { id: B } })
    expect(twice(() => deliver(id, B))).toMatchObject({ state: "settled", settled_at })
  })

  test("a delivery with no reply recorded is refused", () => {
    const { id } = add()
    expect(refused(() => deliver(id, A))).toBe("reply-mismatch")
  })

  test("a reply_id that is no UUID, a blank or long text and a missing thread are refused", () => {
    const { id } = add()
    for (const wrong of [undefined, null, "", "yes", `${A} `, `{${A}}`, A.replaceAll("-", ""), 7]) {
      expect(refused(() => reply(id, wrong))).toBe("bad-input")
      expect(refused(() => deliver(id, wrong))).toBe("bad-input")
    }
    for (const text of [null, "", " \n", "x".repeat(64_001), 7]) expect(refused(() => reply(id, A, text))).toBe("bad-input")
    expect(reply(id, A, "x".repeat(64_000)).reply!.text).toHaveLength(64_000)
    for (const thread of [undefined, null, " ", "x".repeat(1001)]) expect(refused(() => markReplyDelivered(store, id, { reply_id: A, thread_id: thread }))).toBe("bad-input")
    expect(refused(() => replyToCard(store, id, undefined))).toBe("bad-input")
  })
})

test("a write that fails after it changed the row leaves the row as it was", () => {
  const { id } = add()
  const before = replyToCard(store, id, { reply_id: A, text: "Yes" })
  const other = new Database(databaseFile(dir))
  try {
    // RAISE(FAIL) keeps what its statement had changed, so only the transaction can undo it.
    other.run(`CREATE TRIGGER broken AFTER UPDATE ON follow_up_card BEGIN SELECT RAISE(FAIL, 'the disk is full'); END`)
    expect(() => markReplyDelivered(store, id, { reply_id: A, thread_id: "t" })).toThrow("the disk is full")
    expect(getCard(store, id)).toEqual(before)
    other.run("DROP TRIGGER broken")
    other.run(`CREATE TRIGGER broken AFTER INSERT ON follow_up_card BEGIN SELECT RAISE(FAIL, 'the disk is full'); END`)
    expect(() => add()).toThrow("the disk is full")
    expect(count()).toBe(1)
    other.run("DROP TRIGGER broken")
  } finally {
    other.close()
  }
  expect(markReplyDelivered(store, id, { reply_id: A, thread_id: "t" }).state).toBe("settled")
})

test("a card shows an imported timestamp in toISOString's form, and the row keeps its text", () => {
  const created_at = "2026-12-26T02:07:29.655987-05:00"
  const id = put({ created_at })
  expect(getCard(store, id).created_at).toBe("2026-12-26T07:07:29.655Z")
  setCardState(store, id, { state: "settled" })
  expect(store.db.query("SELECT created_at, settled_at FROM follow_up_card").get()).toEqual({ created_at, settled_at: expect.stringMatching(/^2026-12-26T09:00:\d\d\.000Z$/) })
})

test("instant reads an offset and up to the microsecond, and no other text", () => {
  expect(instant("2026-12-26T02:07:29.655987-05:30")).toBe("2026-12-26T07:37:29.655987Z")
  expect(instant("2026-01-01T00:00:00+01:00")).toBe("2025-12-31T23:00:00.000000Z")
  for (const text of ["2026-12-26 02:07:29Z", "2026-12-26T02:07:29", "2026-12-26T02:07:29z", "2026-02-29T00:00:00Z", "2026-12-26T02:07:60Z", "2026-12-26T02:07:29+24:00", "infinity"]) expect([text, instant(text)]).toEqual([text, null])
})
