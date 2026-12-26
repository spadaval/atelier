// What must not be lost: a reply the human sent that is not delivered yet,
// through a restore from a backup and through a crash. The restore runs the
// commands of docs/architecture/server.md as they are written there, with
// HOME a temporary directory and a stand-in for systemctl.
import { afterEach, expect, test } from "bun:test"
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { type Card, createCard, getCard, listCards, markReplyDelivered, replyToCard } from "../src/cards.ts"
import { backupsDir, databaseFile } from "../src/database.ts"
import { Store } from "../src/store.ts"

const REPLY = "1b4e28ba-2fa1-41d2-883f-0016d3cca427"
const OTHER = "6fa459ea-ee8a-4ca4-894e-db77e160355e"
const card = { kind: "decide", subject: "Ship it?", project: { name: "kiln" }, thread: { id: "thread:kiln" } }

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const c of cleanup.splice(0).reverse()) c()
})

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "atelier-restore-"))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** The document's restore commands. */
function documented(): string {
  const text = readFileSync(join(import.meta.dir, "../../../../docs/architecture/server.md"), "utf8")
  const section = text.slice(text.indexOf("### Backup and restore"))
  return /```sh\n([\s\S]*?)```/.exec(section)![1]!
}

/**
 * Runs them for `backup` in `home`, and gives the status, what systemctl was
 * asked and what was said on standard error. The shell reads them as lines
 * and without `-e`, as when a person pastes them. `stop` fails the stop, and
 * `move` is the one file that `mv` fails to move.
 */
function restore(home: string, backup: string, fails: { stop?: boolean; move?: string } = {}): { code: number | null; asked: string; said: string } {
  const bin = join(home, "bin")
  mkdirSync(bin)
  const stand = (name: string, script: string) => writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  stand("systemctl", `echo "$*" >> "$HOME/calls"\n[ "$2" != ${fails.stop ? "stop" : "none"} ]`)
  if (fails.move) stand("mv", `for a; do [ "\${a##*/}" != ${fails.move} ] || { echo "mv: cannot move \${a##*/}" >&2; exit 1; }; done\nPATH=/usr/bin:/bin exec mv "$@"`)
  const p = Bun.spawnSync(["sh"], { stdin: Buffer.from(documented().replace("<backup>", backup)), cwd: home, env: { HOME: home, PATH: `${bin}:/usr/bin:/bin` }, stdout: "pipe", stderr: "pipe" })
  return { code: p.exitCode, asked: readFileSync(join(home, "calls"), "utf8"), said: p.stderr.toString() }
}

const STOPPED = "--user stop atelier-server.service\n"
const RESTARTED = `${STOPPED}--user start atelier-server.service\n`
const FILES = ["atelier-server.sqlite", "atelier-server.sqlite-shm", "atelier-server.sqlite-wal"]
/** The database's files in `dir`, as the server names them. */
const databaseFiles = (dir: string) => readdirSync(dir).filter((n) => n.startsWith("atelier-server.sqlite")).sort()

/** Fills `data` as a server that crashed leaves it: the log holds a card written since the backup, and the database file does not. */
function crashedInto(data: string) {
  const crashed = Store.open(scratch())
  cleanup.push(() => crashed.close())
  createCard(crashed, { ...card, subject: "Written since" })
  // Copied while it is open, since closing it folds the log in.
  cpSync(crashed.data, data, { recursive: true })
  expect(databaseFiles(data)).toEqual(FILES)
  expect(statSync(`${databaseFile(data)}-wal`).size).toBeGreaterThan(0)
}

/** Fills `data` as a server that was stopped leaves it: one database file that holds the card. */
function stoppedInto(data: string) {
  const store = Store.open(data)
  createCard(store, { ...card, subject: "Written since" })
  // Some builds of SQLite leave an empty log behind.
  store.db.run("PRAGMA wal_checkpoint(TRUNCATE)")
  store.close()
  for (const end of ["-wal", "-shm"]) rmSync(databaseFile(data) + end, { force: true })
}

/** A backup of a store whose card has a reply that is recorded and not delivered, and that card. */
function backedUp(): { file: string; waiting: Card } {
  const store = Store.open(scratch())
  try {
    const { id } = createCard(store, card).card
    const waiting = replyToCard(store, id, { reply_id: REPLY, text: "Yes, ship it" })
    return { file: store.backup(), waiting }
  } finally {
    store.close()
  }
}

test.each([
  ["a fresh data directory", null],
  ["one whose server crashed with writes in its log", crashedInto],
  ["one with no -wal or -shm file", stoppedInto],
] as const)("the documented restore, into %s, keeps a reply that waits for its delivery", (_, fill) => {
  const { file, waiting } = backedUp()
  const home = scratch()
  const data = join(home, ".local/share/atelier-server/data")
  mkdirSync(backupsDir(data), { recursive: true })
  fill?.(data)
  copyFileSync(file, join(backupsDir(data), basename(file)))

  expect(restore(home, basename(file))).toEqual({ code: 0, asked: RESTARTED, said: "" })
  // No log of the old database is left for SQLite to apply to the restored one.
  expect(databaseFiles(data)).toEqual(["atelier-server.sqlite"])
  const aside = readdirSync(data).filter((n) => n.startsWith("aside-"))
  expect(aside).toHaveLength(1)
  if (fill) {
    // What the restore replaced can still be read.
    const replaced = Store.open(join(data, aside[0]!))
    cleanup.push(() => replaced.close())
    expect(listCards(replaced).map((c) => c.subject)).toEqual(["Written since"])
  }

  const store = Store.open(data)
  cleanup.push(() => store.close())
  expect(listCards(store, { all: true })).toEqual([waiting])
  expect(waiting.reply).toMatchObject({ id: REPLY, text: "Yes, ship it", delivered_at: null })
  expect(() => markReplyDelivered(store, waiting.id, { reply_id: OTHER, thread_id: "thread:kiln" })).toThrow("not this card's recorded reply")
  expect(getCard(store, waiting.id)).toEqual(waiting)
  const settled = markReplyDelivered(store, waiting.id, { reply_id: REPLY, thread_id: "thread:kiln" })
  expect(settled).toMatchObject({ state: "settled", reply: { id: REPLY, thread_id: "thread:kiln" } })
  expect(settled.reply!.delivered_at).not.toBeNull()
  expect(markReplyDelivered(store, waiting.id, { reply_id: REPLY, thread_id: "thread:other" })).toEqual(settled)
  expect(() => markReplyDelivered(store, waiting.id, { reply_id: OTHER, thread_id: "thread:kiln" })).toThrow("not this card's recorded reply")
})

test("the documented restore touches nothing when the service does not stop", () => {
  const { file } = backedUp()
  const home = scratch()
  const data = join(home, ".local/share/atelier-server/data")
  const running = Store.open(data)
  cleanup.push(() => running.close())
  createCard(running, { ...card, subject: "Still served" })
  copyFileSync(file, join(backupsDir(data), basename(file)))
  const before = readdirSync(data).sort()
  expect(restore(home, basename(file), { stop: true })).toEqual({ code: 1, asked: STOPPED, said: "" })
  expect(readdirSync(data).sort()).toEqual(before)
  expect(listCards(running).map((c) => c.subject)).toEqual(["Still served"])
})

test.each(FILES)("the documented restore stops, and copies nothing into place, when %s cannot be moved aside", (kept) => {
  const { file } = backedUp()
  const home = scratch()
  const data = join(home, ".local/share/atelier-server/data")
  crashedInto(data)
  copyFileSync(file, join(backupsDir(data), basename(file)))
  const before = readFileSync(databaseFile(data))
  expect(restore(home, basename(file), { move: kept })).toEqual({ code: 1, asked: STOPPED, said: `mv: cannot move ${kept}\n` })
  // The database moves last, so it is in place, and with what was moved put back it is what it was.
  expect(readFileSync(databaseFile(data)).equals(before)).toBe(true)
  const aside = join(data, readdirSync(data).find((n) => n.startsWith("aside-"))!)
  expect(databaseFiles(aside)).not.toContain(kept)
  for (const n of databaseFiles(aside)) renameSync(join(aside, n), join(data, n))
  expect(databaseFiles(data)).toEqual(FILES)
  const old = Store.open(data)
  cleanup.push(() => old.close())
  expect(listCards(old).map((c) => c.subject)).toEqual(["Written since"])
})

test("a reply whose write returned is there after a SIGKILL", async () => {
  const data = join(scratch(), "data")
  const child = Bun.spawn(["bun", join(import.meta.dir, "store-child.ts"), data, REPLY, "Yes, ship it"], { stdout: "pipe", stderr: "inherit" })
  cleanup.push(() => child.kill("SIGKILL"))
  const { value } = await child.stdout.getReader().read()
  const id = /^recorded (\S+)\n$/.exec(new TextDecoder().decode(value))![1]!
  child.kill("SIGKILL")
  await child.exited
  expect(child.signalCode).toBe("SIGKILL")
  // It had no chance to fold its log into the database file.
  expect(existsSync(`${databaseFile(data)}-wal`)).toBe(true)
  const store = Store.open(data)
  cleanup.push(() => store.close())
  expect(getCard(store, id).reply).toMatchObject({ id: REPLY, text: "Yes, ship it", delivered_at: null })
})
