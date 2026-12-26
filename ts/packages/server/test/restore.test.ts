// What must not be lost: a reply the human sent that is not delivered yet,
// through a restore from a backup and through a crash. The restore runs the
// commands of docs/architecture/server.md as they are written there, with
// HOME a temporary directory and a stand-in for systemctl.
import { afterEach, expect, test } from "bun:test"
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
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
 * Runs them for `backup` in `home`, and gives the status and what systemctl
 * was asked. The shell reads them as lines and without `-e`, as when a person
 * pastes them. `failing` is a systemctl command that fails.
 */
function restore(home: string, backup: string, failing = "none"): { code: number | null; asked: string } {
  const bin = join(home, "bin")
  mkdirSync(bin)
  writeFileSync(join(bin, "systemctl"), `#!/bin/sh\necho "$*" >> "$HOME/calls"\n[ "$2" != ${failing} ]\n`)
  chmodSync(join(bin, "systemctl"), 0o755)
  const p = Bun.spawnSync(["sh"], { stdin: Buffer.from(documented().replace("<backup>", backup)), cwd: home, env: { HOME: home, PATH: `${bin}:/usr/bin:/bin` }, stdout: "pipe", stderr: "pipe" })
  expect(p.stderr.toString()).toBe("")
  return { code: p.exitCode, asked: readFileSync(join(home, "calls"), "utf8") }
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

test.each(["a fresh data directory", "one whose server crashed with writes in its log"])("the documented restore, into %s, keeps a reply that waits for its delivery", (into) => {
  const { file, waiting } = backedUp()
  const home = scratch()
  const data = join(home, ".local/share/atelier-server/data")
  mkdirSync(backupsDir(data), { recursive: true })
  if (into !== "a fresh data directory") {
    const crashed = Store.open(scratch())
    cleanup.push(() => crashed.close())
    createCard(crashed, { ...card, subject: "Written since" })
    // Copied while it is open, so the log holds the card and the database file does not.
    cpSync(crashed.data, data, { recursive: true })
    expect(statSync(`${databaseFile(data)}-wal`).size).toBeGreaterThan(0)
  }
  copyFileSync(file, join(backupsDir(data), basename(file)))

  expect(restore(home, basename(file))).toEqual({ code: 0, asked: "--user stop atelier-server.service\n--user start atelier-server.service\n" })
  const aside = readdirSync(data).filter((n) => n.startsWith("aside-"))
  expect(aside).toHaveLength(1)
  if (into !== "a fresh data directory") {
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
  const { code, asked } = restore(home, basename(file), "stop")
  expect(code).not.toBe(0)
  expect(asked).toBe("--user stop atelier-server.service\n")
  expect(readdirSync(data).sort()).toEqual(before)
  expect(listCards(running).map((c) => c.subject)).toEqual(["Still served"])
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
