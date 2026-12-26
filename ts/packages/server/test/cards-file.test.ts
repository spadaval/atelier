// The export and import file. fixtures/cards-*.jsonl are what Postgres 18
// printed for four made-up rows of Life on Rails' follow_up_card, by the
// statement of its scripts/export-cards.sh, in two time zones: it leaves out
// a fraction's trailing zeros, puts a link's `url` before its `label`, and
// writes U+2028 as it is.
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { exportCards, importCards } from "../src/cards-file.ts"
import { COLUMNS, CardRefusal, createCard, getCard, listCards, markReplyDelivered, replyToCard, setCardState, snoozeCard } from "../src/cards.ts"
import { Store } from "../src/store.ts"

const fixture = (name: string) => readFileSync(join(import.meta.dir, `fixtures/cards-${name}.jsonl`))
const UTC = fixture("utc")
const KOLKATA = fixture("kolkata")
const [OLDEST, SNOOZED, SETTLED, WAITING] = ["0190d8f2-0000-7000-8000-000000000001", "0190d8f2-0000-7000-8000-000000000002", "11111111-1111-1111-1111-111111111111", "0190d8f2-0000-7000-8000-000000000003"] as const

type Row = Record<string, unknown>
const rows = (file: Buffer | string): Row[] => file.toString().split("\n").slice(0, -1).map((l) => JSON.parse(l))
const file = (...lines: unknown[]) => Buffer.from(lines.map((l) => `${JSON.stringify(l)}\n`).join(""))
const row = (id: number, more: Row = {}): Row => ({ ...rows(UTC)[0], id: `0190d8f2-0000-7000-8000-${String(id).padStart(12, "0")}`, ...more })

let store: Store
let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atelier-cards-file-"))
  store = Store.open(dir)
})
afterEach(() => {
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

/** What an import is refused with, having changed no stored row. */
function refused(given: Buffer): string {
  const before = exportCards(store)
  try {
    importCards(store, given)
  } catch (e) {
    if (!(e instanceof CardRefusal)) throw e
    expect(exportCards(store)).toBe(before)
    return `${e.code}: ${e.message}`
  }
  throw new Error("it was not refused")
}

describe("rows as Postgres prints them", () => {
  test.each([["UTC", UTC], ["another zone", KOLKATA]])("in %s, are exported with the same values, in the same order", (_, given) => {
    // What the file must hold for this to prove anything.
    const held = rows(given)
    expect(held.filter((r) => r.origin_key === null)).toHaveLength(2)
    expect(held.some((r) => /\.\d{6}[+]/.test(r.created_at as string))).toBe(true)
    expect(held.map((r) => r.id)).toEqual([OLDEST, SNOOZED, SETTLED, WAITING])

    expect(importCards(store, given)).toEqual({ imported: 4, present: 0 })
    const out = exportCards(store)
    expect(rows(out)).toEqual(held)
    for (const r of rows(out)) expect(Object.keys(r)).toEqual([...COLUMNS])
    // Again, the file or the export itself, it changes nothing.
    expect(importCards(store, given)).toEqual({ imported: 0, present: 4 })
    expect(importCards(store, Buffer.from(out))).toEqual({ imported: 0, present: 4 })
    expect(exportCards(store)).toBe(out)
  })

  test("are cards with times in toISOString()'s form", () => {
    importCards(store, KOLKATA)
    expect(listCards(store, { all: true }).map((c) => [c.id, c.created_at])).toEqual([
      [OLDEST, "2026-12-24T23:30:00.000Z"], [SNOOZED, "2026-12-25T08:51:00.123Z"], [WAITING, "2026-12-26T09:00:00.000Z"], [SETTLED, "2026-12-25T08:51:00.123Z"],
    ])
    expect(getCard(store, SNOOZED).snoozed_until).toBe("2027-01-01T09:00:00.000Z")
    expect(getCard(store, SETTLED)).toMatchObject({
      links: [{ label: "Entwurf „1“", url: "https://example.com/d?a=1&b=2" }, { label: 'a "b"\nc', url: "https://example.com/e" }],
      state: "settled", settled_at: "2026-12-25T08:51:01.000Z", reply: { at: "2026-12-25T08:51:00.120Z", delivered_at: "2026-12-25T08:51:01.000Z" },
    })
  })

  test("hold a waiting reply that is delivered once", () => {
    importCards(store, KOLKATA)
    const reply_id = getCard(store, WAITING).reply!.id
    expect(getCard(store, WAITING).reply).toMatchObject({ text: "Go", at: "2026-12-26T10:00:00.654Z", delivered_at: null })
    const delivered = markReplyDelivered(store, WAITING, { reply_id, thread_id: "thread:w" })
    expect(delivered).toMatchObject({ state: "settled", reply: { id: reply_id, thread_id: "thread:w", delivered_at: expect.any(String) } })
    expect(markReplyDelivered(store, WAITING, { reply_id, thread_id: "thread:other" })).toEqual(delivered)
    // Its row differs from the file's now, so the file is refused.
    expect(refused(KOLKATA)).toStartWith(`import-conflict: line 4: card ${WAITING} is stored with another state, reply_delivered_at, reply_thread_id, updated_at, settled_at`)
  })

  test("can be changed like any card, a UUID of no version included", () => {
    importCards(store, UTC)
    expect(setCardState(store, SETTLED, { state: "open" }).state).toBe("open")
    expect(snoozeCard(store, SNOOZED, { until: null }).snoozed_until).toBeNull()
    expect(replyToCard(store, OLDEST, { reply_id: SETTLED, text: "Yes" }).reply!.id).toBe(SETTLED)
    expect(createCard(store, { kind: "look", subject: "Other", project: { name: "kiln" }, origin_key: "k" })).toMatchObject({ created: false, card: { id: SETTLED } })
  })
})

test("cards are listed and exported by instant, to the microsecond and then by id, whatever their offsets", () => {
  // As text these would sort the other way round.
  const times = ["2026-12-25T23:00:00.000001+14:00", "2026-12-25T09:00:00.000002Z", "2026-12-25T04:00:00.000003-05:00"]
  const made = times.map((created_at, i) => row(9 - i, { created_at }))
  const tie = [row(1, { created_at: "2026-12-26T00:00:00Z" }), row(2, { created_at: "2026-12-26T01:00:00+01:00" })]
  importCards(store, file(tie[1], made[2], made[0], tie[0], made[1]))
  expect(rows(exportCards(store))).toEqual([...made, ...tie])
  expect(listCards(store).map((c) => c.id)).toEqual([...made, ...tie].map((r) => r.id as string))
})

test("every row is exported, past the 200 settled cards a list holds", () => {
  const given = Array.from({ length: 250 }, (_, i) => row(i + 1, { state: "settled", settled_at: "2026-12-25T09:00:00+00:00" }))
  importCards(store, file(...given))
  expect(listCards(store, { all: true })).toHaveLength(200)
  expect(rows(exportCards(store))).toEqual(given)
})

test("cards made here are exported and imported too, and no card is an empty file", () => {
  expect(exportCards(store)).toBe("")
  expect(importCards(store, Buffer.from(""))).toEqual({ imported: 0, present: 0 })
  const { card } = createCard(store, { kind: "look", subject: "Read", project: { name: "kiln" }, links: [{ label: "a", url: "b" }] })
  const out = exportCards(store)
  expect(rows(out)).toEqual([expect.objectContaining({ id: card.id, created_at: card.created_at, links: [{ label: "a", url: "b" }] })])
  expect(importCards(store, Buffer.from(out))).toEqual({ imported: 0, present: 1 })
})

test("key order, spaces, a CRLF and a last line with no newline do not matter", () => {
  const [a, b] = [row(1, { links: [{ url: "u", label: "l" }] }), row(2)]
  const turned = Object.fromEntries(Object.entries(a!).reverse())
  expect(importCards(store, Buffer.from(` ${JSON.stringify(turned, null, 1).replaceAll("\n", " ")}\r\n${JSON.stringify(b)}`))).toEqual({ imported: 2, present: 0 })
  expect(importCards(store, file({ ...a, links: [{ label: "l", url: "u" }] }, b, b))).toEqual({ imported: 0, present: 3 })
})

describe("a file that is refused whole, naming the row", () => {
  test("a stored id with another value, in any column", () => {
    const stored = row(1, { origin_key: "one", settled_at: "2026-12-25T09:00:00Z", links: [{ label: "a", url: "b" }] })
    importCards(store, file(stored))
    const others: Row = { subject: "x", body: "X", origin_key: null, links: [], state: "settled", project_root: "/srv", settled_at: "2026-12-25T09:00:00+00:00" }
    for (const [column, value] of Object.entries(others)) expect(refused(file(row(2), { ...stored, [column]: value }))).toBe(`import-conflict: line 2: card ${stored.id} is stored with another ${column}`)
    expect(refused(file(row(2), { ...row(2), body: "y" }))).toBe(`import-conflict: line 2: card ${row(2).id} is stored with another body`)
  })

  test("a stored origin_key under another id, whether stored before or by the same file", () => {
    importCards(store, file(row(1, { origin_key: "one" })))
    expect(refused(file(row(2), row(3, { origin_key: "one" })))).toBe(`import-conflict: line 2: card ${row(3).id} has the origin_key of another stored card, ${row(1).id}`)
    expect(refused(file(row(2, { origin_key: "two" }), row(3, { origin_key: "two" })))).toStartWith(`import-conflict: line 2: card ${row(3).id} `)
  })

  test("a line that is not JSON, or no object", () => {
    const good = JSON.stringify(row(1))
    for (const line of ["{", good.slice(0, -5), "", "[1", `${good}${good}`]) expect(refused(Buffer.from(`${good}\n${line}\n`))).toBe("bad-json: line 2: it is not JSON in UTF-8")
    expect(refused(Buffer.concat([file(row(1)), Buffer.from(JSON.stringify(row(2, { body: "naïve" })), "latin1")]))).toBe("bad-json: line 2: it is not JSON in UTF-8")
    for (const value of [null, [], [row(2)], "card", 1]) expect(refused(file(row(1), value))).toBe("bad-input: line 2: it is not an object")
  })

  test("a key that is missing or unknown", () => {
    for (const column of COLUMNS) {
      const { [column]: _, ...rest } = row(2)
      expect(refused(file(row(1), rest))).toBe(`bad-input: line 2: it has no ${column}`)
    }
    // JSON.parse makes `__proto__` a key of the row's own, and every object inherits the last four.
    const inherited = ["__proto__", "constructor", "toString", "hasOwnProperty"]
    for (const key of ["seen_at", "ID", ...inherited])
      for (const value of ["null", "{}", '"x"']) expect(refused(Buffer.from(JSON.stringify(row(1)).replace("{", `{"${key}":${value},`)))).toBe("bad-input: line 1: it has a key that is no column of follow_up_card")
    // Nor does one stand in for a key that is missing, in a row or in a link.
    const { body: _, ...bodiless } = row(1)
    expect(refused(Buffer.from(JSON.stringify(bodiless).replace("{", '{"__proto__":{"body":"x"},')))).toBe("bad-input: line 1: it has no body")
    for (const link of [...inherited.map((key) => `{"label":"a","url":"b","${key}":{}}`), '{"label":"a","__proto__":{"url":"b"}}'])
      expect(refused(Buffer.from(JSON.stringify(row(1)).replace('"links":[]', `"links":[${link}]`)))).toStartWith("bad-input: line 1: links must be ")
  })

  test("a value the table would not hold, or not give back as it came", () => {
    const time = [null, "", "noon", 1, "infinity", "2026-12-25", "2026-12-25T09:00:00", "2026-12-25 09:00:00+00:00", "2026-02-30T09:00:00Z", "2026-12-25T09:00:00.1234567Z", "0044-03-15T00:00:00+00:00 BC", "12026-01-01T00:00:00+00:00"]
    const wrong: Record<string, unknown[]> = {
      id: [null, 1, "", "card-1", "0190D8F2-0000-7000-8000-00000000000A", "0190d8f2000070008000000000000001"],
      reply_id: [1, "", "reply-1", "0190D8F2-0000-7000-8000-00000000000A"],
      kind: [null, "query", "Look"],
      source: [null, "human"],
      state: [null, "done"],
      links: [null, "[]", {}, [null], ["a"], [{ label: "a" }], [{ label: "a", url: 1 }], [{ label: "a", url: "b", title: "c" }], [{ label: "a", url: "\ud800" }]],
      created_at: time,
      updated_at: time,
    }
    for (const column of ["subject", "body", "project_name"]) wrong[column] = [null, 1, {}, "\ud800"]
    for (const column of ["origin_key", "project_root", "t3_environment_id", "t3_project_id", "t3_thread_id", "thread_title", "reply_text", "reply_thread_id", "created_by"]) wrong[column] = [1, false, "a\udc00"]
    for (const column of ["snoozed_until", "replied_at", "reply_delivered_at", "settled_at"]) wrong[column] = time.slice(1)
    expect(Object.keys(wrong).sort()).toEqual([...COLUMNS].sort())
    for (const [column, values] of Object.entries(wrong)) for (const value of values) expect(refused(file(row(1), row(2, { [column]: value })))).toStartWith(`bad-input: line 2: ${column} must be `)
  })

  test("text no request could make is kept, since the file is what was stored", () => {
    const odd = row(1, { subject: "", body: "a\0b\ufeff\u2028\u{1f680}", thread_title: " ", project_name: "x".repeat(300) })
    importCards(store, file(odd))
    expect(rows(exportCards(store))).toEqual([odd])
  })
})
