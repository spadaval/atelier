// The export and import file: every row of `follow_up_card` as JSON Lines,
// in the form Postgres's `row_to_json` gives a row, because it brings the
// cards here from Life on Rails (docs/architecture/server.md, "The export and
// import file"). The move is checked by comparing an export with the imported
// file, so a value the store would not give back as it came is refused.
import { COLUMNS, CardRefusal, type CardRow, KINDS, SOURCES, STATES, insertCard, instant, oldestFirst, uuid } from "./cards.ts"
import type { Store } from "./store.ts"

/** Every card, oldest first: one object and a newline each, with the stored text of each timestamp. */
export function exportCards(store: Store): string {
  const rows = store.db.query<CardRow, []>(`SELECT ${COLUMNS.join(", ")} FROM follow_up_card`).all().sort(oldestFirst)
  return rows.map((row) => `${JSON.stringify({ ...row, links: JSON.parse(row.links) })}\n`).join("")
}

/** What a column takes: the words for it, and the check. */
type Rule = readonly [is: string, takes: (value: unknown) => boolean]

// SQLite would store half a surrogate pair as another character.
const isText = (v: unknown) => typeof v === "string" && v.isWellFormed()
const isLink = (v: unknown) => typeof v === "object" && v !== null && Object.keys(v).length === 2 && isText((v as Record<string, unknown>).label) && isText((v as Record<string, unknown>).url)

const TEXT: Rule = ["text", isText]
const ID: Rule = ["a UUID in lower case", (v) => typeof v === "string" && uuid(v) === v]
/** `instant` reads any number of fractional digits, and compares six. */
const TIME: Rule = ["a timestamp with an offset and at most six fractional digits", (v) => typeof v === "string" && instant(v) !== null && !/\.\d{7}/.test(v)]
const LINKS: Rule = ["a list of { label, url }, both text", (v) => Array.isArray(v) && v.every(isLink)]
const oneOf = (known: readonly string[]): Rule => [`one of ${known.join(", ")}`, (v) => known.includes(v as string)]
const orNull = ([is, takes]: Rule): Rule => [`null or ${is}`, (v) => v === null || takes(v)]

const RULES: Readonly<Record<keyof CardRow, Rule>> = {
  id: ID,
  origin_key: orNull(TEXT),
  kind: oneOf(KINDS),
  subject: TEXT,
  body: TEXT,
  links: LINKS,
  project_name: TEXT,
  project_root: orNull(TEXT),
  t3_environment_id: orNull(TEXT),
  t3_project_id: orNull(TEXT),
  t3_thread_id: orNull(TEXT),
  thread_title: orNull(TEXT),
  source: oneOf(SOURCES),
  state: oneOf(STATES),
  snoozed_until: orNull(TIME),
  reply_id: orNull(ID),
  reply_text: orNull(TEXT),
  replied_at: orNull(TIME),
  reply_delivered_at: orNull(TIME),
  reply_thread_id: orNull(TEXT),
  created_by: orNull(TEXT),
  created_at: TIME,
  updated_at: TIME,
  settled_at: orNull(TIME),
}

/** The row that a line of the file holds. What is wrong with one is said without quoting it. */
function rowOf(value: unknown, line: number): CardRow {
  const refuse = (why: string) => new CardRefusal("bad-input", `line ${line}: ${why}`)
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw refuse("it is not an object")
  const given = value as Record<string, unknown>
  for (const column of COLUMNS) {
    if (!Object.hasOwn(given, column)) throw refuse(`it has no ${column}`)
    const [is, takes] = RULES[column]
    if (!takes(given[column])) throw refuse(`${column} must be ${is}`)
  }
  if (Object.keys(given).length !== COLUMNS.length) throw refuse("it has a key that is no column of follow_up_card")
  // One key order for every stored link, so that rows with equal links hold equal text.
  const links = (given.links as { label: string; url: string }[]).map(({ label, url }) => ({ label, url }))
  return { ...(given as unknown as CardRow), links: JSON.stringify(links) }
}

/**
 * Stores each row of an export file as it is: all of them, or none where it
 * throws. A row that is stored already with the same values is counted as
 * present, so a file can be imported again.
 */
export function importCards(store: Store, file: Buffer): { imported: number; present: number } {
  // Strict, so that bytes that are not UTF-8 are refused and not stored as replacement characters.
  const utf8 = new TextDecoder("utf-8", { fatal: true })
  return store.write(() => {
    const count = { imported: 0, present: 0 }
    for (let start = 0, end, line = 1; start < file.length; start = end + 1, line++) {
      const newline = file.indexOf(10, start)
      end = newline < 0 ? file.length : newline
      let value: unknown
      try {
        value = JSON.parse(utf8.decode(file.subarray(start, end)))
      } catch {
        throw new CardRefusal("bad-json", `line ${line}: it is not JSON in UTF-8`)
      }
      const row = rowOf(value, line)
      const conflict = (why: string) => new CardRefusal("import-conflict", `line ${line}: card ${row.id} ${why}`)
      const same = store.db.query<CardRow, [string]>("SELECT * FROM follow_up_card WHERE id = ?").get(row.id)
      if (same) {
        const differing = COLUMNS.filter((c) => same[c] !== row[c])
        if (differing.length) throw conflict(`is stored with another ${differing.join(", ")}`)
        count.present++
        continue
      }
      const holder = row.origin_key !== null && store.db.query<{ id: string }, [string]>("SELECT id FROM follow_up_card WHERE origin_key = ?").get(row.origin_key)
      if (holder) throw conflict(`has the origin_key of another stored card, ${holder.id}`)
      insertCard(store, row)
      count.imported++
    }
    return count
  })
}
