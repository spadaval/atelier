// The server's database: created, migrated or refused at start, readable by
// its owner only, and backed up. Every test has a data directory of its own
// and sets the clock; a server is started only on a port the system assigns.
import { Database } from "bun:sqlite"
import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DAY, KEPT, backupFiles, backupNow, keepBackingUp, untilDue, writeBackup } from "../src/backup.ts"
import { createCard, listCards } from "../src/cards.ts"
import { MIGRATIONS, StoreProblem, backupsDir, databaseFile } from "../src/database.ts"
import { Store, type StoreOptions } from "../src/store.ts"

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const c of cleanup.splice(0).reverse()) c()
})

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "atelier-store-"))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function open(data: string, options: StoreOptions = {}): Store {
  const store = Store.open(data, options)
  cleanup.push(() => store.close())
  return store
}

const mode = (path: string) => (statSync(path).mode & 0o777).toString(8)
const pragma = (db: Database, name: string) => Object.values(db.query(`PRAGMA ${name}`).get() as Record<string, unknown>)[0]
const tables = (db: Database) => db.query<{ name: string }, []>("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all().map((t) => t.name)
const add = (store: Store, subject = "Ship it?") => createCard(store, { kind: "decide", subject, project: { name: "kiln" } }).card

/** Reads the database at `file` with no store. */
function reading<T>(file: string, read: (db: Database) => T): T {
  const db = new Database(file, { readonly: true })
  try {
    return read(db)
  } finally {
    db.close()
  }
}

/** The clock a test sets. */
function clock(start = "2026-12-26T03:00:00.000Z") {
  let at = Date.parse(start)
  return { now: () => new Date(at), pass: (ms: number) => void (at += ms) }
}

describe("opening", () => {
  test("a fresh directory gets a database at the current version, with the card table alone", () => {
    const data = join(scratch(), "not/made/yet")
    const store = open(data)
    expect(pragma(store.db, "journal_mode")).toBe("wal")
    expect(pragma(store.db, "synchronous")).toBe(2)
    expect(pragma(store.db, "foreign_keys")).toBe(1)
    expect(pragma(store.db, "busy_timeout")).toBeGreaterThan(0)
    expect(pragma(store.db, "user_version")).toBe(MIGRATIONS.length)
    expect(tables(store.db)).toEqual(["follow_up_card"])
    // There was nothing to back up before the first migration.
    expect(backupFiles(backupsDir(data))).toEqual([])
  })

  test("an older database is backed up as it was, then migrated in order", () => {
    const data = scratch()
    const old = Store.open(data)
    const card = add(old)
    old.close()
    // The second works only after the first.
    const later = [...MIGRATIONS, "ALTER TABLE follow_up_card ADD COLUMN extra TEXT", "UPDATE follow_up_card SET extra = 'filled'"]
    const store = open(data, { migrations: later, now: clock().now })
    expect(pragma(store.db, "user_version")).toBe(MIGRATIONS.length + 2)
    expect(store.db.query("SELECT id, extra FROM follow_up_card").all()).toEqual([{ id: card.id, extra: "filled" }])
    const backups = backupFiles(backupsDir(data))
    expect(backups).toEqual([join(backupsDir(data), "atelier-server-20261226T030000000Z.sqlite")])
    reading(backups[0]!, (db) => {
      expect(pragma(db, "user_version")).toBe(MIGRATIONS.length)
      expect(db.query("SELECT * FROM follow_up_card").all()).toEqual([expect.not.objectContaining({ extra: expect.anything() })])
    })
    // At the version it knows, the next start migrates and backs up nothing.
    store.close()
    open(data, { migrations: later })
    expect(backupFiles(backupsDir(data))).toEqual(backups)
  })

  test("a migration that fails leaves the version and the schema before it", () => {
    const data = scratch()
    Store.open(data).close()
    const later = [...MIGRATIONS, "CREATE TABLE half (a TEXT); SELECT no_such_function()"]
    expect(() => Store.open(data, { migrations: later })).toThrow()
    reading(databaseFile(data), (db) => {
      expect(pragma(db, "user_version")).toBe(MIGRATIONS.length)
      expect(tables(db)).toEqual(["follow_up_card"])
    })
  })

  test("a database whose backup fails is not migrated", () => {
    const data = scratch()
    Store.open(data).close()
    // A directory where SQLite writes nothing: the copy cannot be made.
    const dir = backupsDir(data)
    rmSync(dir, { recursive: true })
    writeFileSync(dir, "in the way")
    expect(() => Store.open(data, { migrations: [...MIGRATIONS, "CREATE TABLE later (a TEXT)"] })).toThrow()
    reading(databaseFile(data), (db) => expect(tables(db)).toEqual(["follow_up_card"]))
  })

  test("a database from a newer build is refused and left as it was, its log too", () => {
    const data = scratch()
    const newer = open(data, { migrations: [...MIGRATIONS, "CREATE TABLE later (a TEXT)"] })
    add(newer)
    // As a crash leaves it: what was written is in the log, not yet in the database file.
    const crashed = join(scratch(), "data")
    mkdirSync(crashed)
    const names = ["atelier-server.sqlite", "atelier-server.sqlite-wal"]
    for (const name of names) writeFileSync(join(crashed, name), readFileSync(join(data, name)))
    const before = names.map((name) => readFileSync(join(crashed, name)))
    expect(before[1]!.length).toBeGreaterThan(0)
    expect(() => Store.open(crashed)).toThrow(StoreProblem)
    expect(() => Store.open(crashed)).toThrow(`schema version ${MIGRATIONS.length + 1}`)
    names.forEach((name, i) => expect(readFileSync(join(crashed, name)).equals(before[i]!)).toBe(true))
    expect(readdirSync(backupsDir(crashed))).toEqual([])
  })

  test("only the owner can read the data, in a new directory and in one made with mode 0755", () => {
    const umask = process.umask(0o022)
    cleanup.push(() => process.umask(umask))
    const made = join(scratch(), "data")
    mkdirSync(join(made, "backups"), { recursive: true })
    for (const dir of [made, join(made, "backups")]) chmodSync(dir, 0o755)
    // As a restore by a copy, and a backup copied in, may leave them.
    const source = open(scratch())
    const copied = join(made, "backups/atelier-server-20261201T000000000Z.sqlite")
    for (const file of [databaseFile(made), copied]) {
      writeFileSync(file, readFileSync(source.backup()))
      chmodSync(file, 0o644)
    }
    for (const data of [join(scratch(), "new/data"), made]) {
      const store = open(data)
      add(store)
      const file = databaseFile(data)
      expect([data, join(data, "backups")].map(mode)).toEqual(["700", "700"])
      expect([file, `${file}-wal`, `${file}-shm`, store.backup()].map(mode)).toEqual(["600", "600", "600", "600"])
    }
    expect(mode(copied)).toBe("600")
  })

  test("the table refuses a kind, state, source or links no card has", () => {
    const store = open(scratch())
    const { id } = add(store)
    for (const [column, value] of [["kind", "done"], ["state", "closed"], ["source", "human"], ["links", "{}"], ["links", "no"], ["created_at", null], ["project_name", null]])
      expect(() => store.db.query(`UPDATE follow_up_card SET ${column} = ? WHERE id = ?`).run(value!, id)).toThrow()
  })
})

describe("backups", () => {
  test("one is written at start and then daily, by the clock, and a restart skips and repeats none", () => {
    const { now, pass } = clock()
    const data = scratch()
    const store = open(data, { now })
    const dir = backupsDir(data)
    let next: { ms: number; run: () => void } | null = null
    const after = (ms: number, run: () => void) => {
      next = { ms, run }
      return () => void (next = null)
    }
    /** Lets `ms` pass, running each round when it falls due. */
    const live = (ms: number) => {
      for (let left = ms; ; ) {
        const step = Math.min(left, next!.ms)
        pass(step)
        next!.ms -= step
        left -= step
        if (next!.ms > 0) return
        next!.run()
      }
    }
    let stop = keepBackingUp(store, after)
    live(0)
    expect(backupFiles(dir)).toHaveLength(1)
    live(DAY - 1)
    expect(backupFiles(dir)).toHaveLength(1)
    live(1)
    expect(backupFiles(dir)).toHaveLength(2)
    live(3 * DAY)
    expect(backupFiles(dir)).toHaveLength(5)

    // Half a day later it restarts: the newest is recent, so the next is still due when it was.
    live(DAY / 2)
    stop()
    expect(next).toBeNull()
    stop = keepBackingUp(store, after)
    live(DAY / 2 - 1)
    expect(backupFiles(dir)).toHaveLength(5)
    live(1)
    expect(backupFiles(dir)).toHaveLength(6)

    // Down over the time it was due, it writes one as it starts.
    stop()
    pass(1.5 * DAY)
    stop = keepBackingUp(store, after)
    live(0)
    expect(backupFiles(dir)).toHaveLength(7)
    stop()
  })

  test("one that fails is logged and tried again in an hour", () => {
    const { now, pass } = clock()
    const data = scratch()
    const store = open(data, { now })
    const dir = backupsDir(data)
    rmSync(dir, { recursive: true })
    const waits: number[] = []
    let round = () => {}
    const logged = spyOn(console, "error").mockImplementation(() => {})
    try {
      keepBackingUp(store, (ms, run) => {
        waits.push(ms)
        round = run
        return () => {}
      })
      round()
      expect(waits).toEqual([0, 3_600_000])
      expect(logged.mock.calls.flat().join()).toContain("the daily backup failed")
    } finally {
      logged.mockRestore()
    }
    mkdirSync(dir)
    pass(3_600_000)
    round()
    expect(backupFiles(dir)).toHaveLength(1)
  })

  test("the newest 14 are kept, and nothing else in the directory is removed", () => {
    const { now, pass } = clock()
    const data = scratch()
    const store = open(data, { now })
    const dir = backupsDir(data)
    writeFileSync(join(dir, "atelier-server-notes.txt"), "mine")
    const written: string[] = []
    for (let i = 0; i < KEPT + 3; i++) {
      written.push(store.backup())
      pass(DAY)
    }
    expect(KEPT).toBe(14)
    expect(backupFiles(dir)).toEqual(written.slice(-14))
    expect(existsSync(join(dir, "atelier-server-notes.txt"))).toBe(true)
  })

  test("two at one instant are two files", () => {
    const store = open(scratch(), { now: clock().now })
    expect(store.backup()).not.toBe(store.backup())
    expect(backupFiles(backupsDir(store.data))).toHaveLength(2)
  })

  test("one dated in the future does not put the next one off", () => {
    const { now } = clock()
    const store = open(scratch(), { now })
    const dir = backupsDir(store.data)
    writeBackup(store.db, dir, new Date("2030-01-01T00:00:00Z"))
    expect(untilDue(dir, now())).toBe(0)
    store.backup()
    expect(untilDue(dir, now())).toBe(DAY)
  })

  test("a copy has a backup's name only once it is whole, and one that fails leaves nothing", () => {
    const store = open(scratch(), { now: clock().now })
    add(store)
    const dir = backupsDir(store.data)
    /** `db`, showing `see` the directory once the copy is written and before it is checked. */
    const watched = (see: (partial: string) => void) =>
      ({
        query: (sql: string) => ({
          run: (path: string) => {
            expect(mode(path)).toBe("600")
            store.db.query(sql).run(path)
            see(path)
          },
        }),
      }) as unknown as Database
    let during: string[] = []
    const file = writeBackup(watched(() => (during = readdirSync(dir))), dir, store.now())
    expect(during).toHaveLength(1)
    expect(during[0]).toStartWith(".partial-")
    expect(readdirSync(dir)).toEqual([file.slice(dir.length + 1)])

    // Cut short, as a full disk or a kill would leave it.
    const cut = watched((partial) => writeFileSync(partial, readFileSync(partial).subarray(0, 5000)))
    expect(() => writeBackup(cut, dir, store.now())).toThrow()
    expect(readdirSync(dir)).toEqual([file.slice(dir.length + 1)])

    // Whole in length and still read, with a wrong count in the card table's page, which only the check reports.
    const spoiled = watched((partial) => {
      const bytes = readFileSync(partial)
      bytes[4096 + 7]! += 50
      writeFileSync(partial, bytes)
    })
    expect(() => writeBackup(spoiled, dir, store.now())).toThrow("fails its check")
    expect(readdirSync(dir)).toEqual([file.slice(dir.length + 1)])
  })

  test("the partial file of a backup that was killed is removed once it is a day old", () => {
    const store = open(scratch(), { now: clock().now })
    const dir = backupsDir(store.data)
    for (const name of [".partial-old", ".partial-new"]) writeFileSync(join(dir, name), "")
    const long = new Date(Date.now() - 2 * DAY)
    utimesSync(join(dir, ".partial-old"), long, long)
    store.backup()
    expect(readdirSync(dir).filter((n) => n.startsWith("."))).toEqual([".partial-new"])
  })

  test("another backup's partial file that is gone by the time it is looked at stops nothing", () => {
    const store = open(scratch(), { now: clock().now })
    const dir = backupsDir(store.data)
    // Listed in the directory, and not there when its age is read: what a link to nothing gives every time, and a rename by the other backup now and then.
    symlinkSync(join(dir, "renamed"), join(dir, ".partial-gone"))
    const file = store.backup()
    expect(backupFiles(dir)).toEqual([file])
  })

  test("one on request reads the database beside the open store, and refuses a missing, empty or unknown one", () => {
    const { now } = clock()
    const store = open(scratch(), { now })
    const card = add(store)
    const file = backupNow(store.data, now())
    // The card is still in the write-ahead log, and the copy has it.
    reading(file, (db) => expect(db.query("SELECT id FROM follow_up_card").all()).toEqual([{ id: card.id }]))

    const none = join(scratch(), "none")
    expect(() => backupNow(none, now())).toThrow("there is no database")
    expect(existsSync(none)).toBe(false)

    for (const version of [0, MIGRATIONS.length + 1]) {
      const data = scratch()
      const db = new Database(databaseFile(data))
      db.run(`PRAGMA user_version = ${version}`)
      db.close()
      const before = readFileSync(databaseFile(data))
      expect(() => backupNow(data, now())).toThrow(`schema version ${version}`)
      expect(readFileSync(databaseFile(data)).equals(before)).toBe(true)
      expect(existsSync(backupsDir(data))).toBe(false)
    }
  })
})

describe("the executable", () => {
  const MAIN = join(import.meta.dir, "../src/main.ts")

  /** A configuration serving nothing but a program checkout that is not there, with its data in `data`. */
  function configured(data: string): { config: string; env: Record<string, string | undefined> } {
    const dir = scratch()
    const config = join(dir, "config.toml")
    writeFileSync(config, `caller = "ada"\nroots = [${JSON.stringify(join(dir, "clones"))}]\nfetch_seconds = 0\nstate = ${JSON.stringify(join(dir, "state"))}\ndata = ${JSON.stringify(data)}\nlisten = ["127.0.0.1:0"]\n`)
    return { config, env: { ...process.env, XDG_CACHE_HOME: join(dir, "cache") } }
  }

  async function serve(data: string) {
    const { config, env } = configured(data)
    const child = Bun.spawn(["bun", MAIN, "--config", config], { env, stdout: "ignore", stderr: "pipe" })
    cleanup.push(() => child.kill("SIGKILL"))
    const reader = child.stderr.getReader()
    let log = ""
    while (!/serving on \S+\n/.test(log)) {
      const { value, done } = await reader.read()
      if (done) throw new Error(`the server ended: ${log}`)
      log += new TextDecoder().decode(value)
    }
    reader.releaseLock()
    return { child, config, env, log, url: /serving on (\S+)\n/.exec(log)![1]! }
  }

  function backup(config: string, env: Record<string, string | undefined>) {
    const p = Bun.spawnSync(["bun", MAIN, "backup", "--config", config], { env, stdout: "pipe", stderr: "pipe" })
    return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() }
  }

  test("creates the database and a backup at start, and `backup` adds one beside it and prints its path", async () => {
    const data = join(scratch(), "data")
    const { child, config, env, log } = await serve(data)
    expect(log).not.toContain("unavailable")
    const dir = backupsDir(data)
    for (let i = 0; i < 100 && !backupFiles(dir).length; i++) await Bun.sleep(20)
    expect(backupFiles(dir)).toHaveLength(1)
    const r = backup(config, env)
    expect(r).toMatchObject({ code: 0, err: "" })
    expect(r.out).toBe(`${backupFiles(dir)[1]}\n`)
    reading(r.out.trim(), (db) => expect(tables(db)).toEqual(["follow_up_card"]))
    child.kill("SIGTERM")
    expect(await child.exited).toBe(0)
    // Closed on the way out, so its log is folded into the database file.
    expect(existsSync(`${databaseFile(data)}-wal`)).toBe(false)
  })

  test("`backup` with no database, or one it does not know, writes nothing and fails", () => {
    const none = join(scratch(), "data")
    const missing = configured(none)
    expect(backup(missing.config, missing.env)).toMatchObject({ code: 1, out: "", err: expect.stringContaining("there is no database") })
    expect(existsSync(none)).toBe(false)

    const data = scratch()
    Store.open(data, { migrations: [...MIGRATIONS, "CREATE TABLE later (a TEXT)"] }).close()
    const newer = configured(data)
    expect(backup(newer.config, newer.env)).toMatchObject({ code: 1, out: "", err: expect.stringContaining("schema version") })
    expect(backupFiles(backupsDir(data))).toEqual([])
  })

  test("with a database that does not open, it starts, says why, and answers its routes as before", async () => {
    const broken = scratch()
    writeFileSync(databaseFile(broken), "this is no database\n".repeat(200))
    const good = await serve(join(scratch(), "data"))
    const bad = await serve(broken)
    expect(bad.log).toContain("follow-up cards are unavailable")
    expect(bad.log).toContain("file is not a database")
    const answers = (url: string) =>
      Promise.all(["/api/repos", "/api/inbox", "/api/motion", "/api/threads", "/api/none", "/"].map(async (path) => {
        const r = await fetch(`${url}${path}`)
        return [path, r.status, await r.text()]
      }))
    const expected = await answers(good.url)
    expect(expected[0]![1]).toBe(200)
    expect(await answers(bad.url)).toEqual(expected)
  })
})

test("a list reads what an earlier open stored", () => {
  const data = scratch()
  const first = Store.open(data)
  const card = add(first)
  first.close()
  expect(listCards(open(data))).toEqual([card])
})
