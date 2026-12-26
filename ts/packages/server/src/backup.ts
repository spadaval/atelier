// Backups of the server's database (docs/architecture/server.md, "Backup and
// restore"): whole copies in `<data>/backups/`, one a day while the server
// runs and one on request from `atelier-server backup`. A restore is a copy
// back by hand, which test/restore.test.ts runs as that document gives it.
import { Database } from "bun:sqlite"
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import { MIGRATIONS, StoreProblem, backupsDir, databaseFile, openToRead, schemaVersion } from "./database.ts"
import type { Store } from "./store.ts"

/** How many backups are kept. */
export const KEPT = 14
const HOUR = 3_600_000
export const DAY = 24 * HOUR

const NAME = /^atelier-server-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})Z\.sqlite$/
/** Names carry the UTC time to the millisecond, so they sort by it. */
const nameAt = (at: Date) => `atelier-server-${at.toISOString().replace(/[-:.]/g, "")}.sqlite`
const PARTIAL = ".partial-"

const names = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((n) => NAME.test(n)).sort() : [])

/** The backups in `dir`, oldest first. */
export const backupFiles = (dir: string): string[] => names(dir).map((n) => join(dir, n))

/** Makes what was written to a file, or a rename in a directory, survive a power cut. */
function sync(path: string) {
  const fd = openSync(path, "r")
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

/**
 * Copies the database `db` is open on into `dir`, gives the copy's path and
 * removes all but the newest backups. The copy has a backup's name only once
 * it is whole and checked; until then its name starts with `.partial-`.
 */
export function writeBackup(db: Database, dir: string, at: Date): string {
  // A backup that was killed leaves its partial file. One a day old belongs to no running backup.
  for (const n of readdirSync(dir)) {
    if (!n.startsWith(PARTIAL)) continue
    // A backup running beside this one may have renamed or removed its own since the directory was read.
    const found = statSync(join(dir, n), { throwIfNoEntry: false })
    if (found && Date.now() - found.mtimeMs > DAY) rmSync(join(dir, n), { force: true })
  }
  const partial = join(dir, `${PARTIAL}${crypto.randomUUID()}`)
  // VACUUM INTO accepts an empty file, so the copy is private from its first byte.
  closeSync(openSync(partial, "wx", 0o600))
  try {
    db.query("VACUUM INTO ?").run(partial)
    const copy = new Database(partial, { readonly: true })
    try {
      const said = copy.query<{ quick_check: string }, []>("PRAGMA quick_check").all().map((r) => r.quick_check)
      if (said.join() !== "ok") throw new StoreProblem(`the copy of the database fails its check: ${said.join("; ")}`)
    } finally {
      copy.close()
    }
    sync(partial)
    let time = at.getTime()
    while (existsSync(join(dir, nameAt(new Date(time))))) time++
    const file = join(dir, nameAt(new Date(time)))
    renameSync(partial, file)
    sync(dir)
    for (const old of backupFiles(dir).slice(0, -KEPT)) if (old !== file) rmSync(old, { force: true })
    return file
  } finally {
    for (const path of [partial, `${partial}-journal`]) rmSync(path, { force: true })
  }
}

/** Milliseconds until the next daily backup is due: 0 when the newest is a day old or there is none. */
export function untilDue(dir: string, now: Date): number {
  const times = names(dir).map((n) => Date.parse(n.replace(NAME, "$1-$2-$3T$4:$5:$6.$7Z")))
  // One dated after now was written while the clock was wrong, and must not put the next one off.
  const newest = times.filter((t) => t <= now.getTime()).at(-1)
  return newest === undefined ? 0 : Math.max(0, newest + DAY - now.getTime())
}

/** Runs `run` after `ms`, and gives what cancels it. */
export type After = (ms: number, run: () => void) => () => void
const timer: After = (ms, run) => {
  const t = setTimeout(run, ms)
  return () => clearTimeout(t)
}

/**
 * Backs `store` up whenever its newest backup is a day old, starting now,
 * until the function it gives is called. It looks every hour, so a clock that
 * jumped or a host that slept delays a backup by an hour at most, and one
 * that failed is tried again.
 */
export function keepBackingUp(store: Store, after: After = timer): () => void {
  const dir = backupsDir(store.data)
  const round = () => {
    let wait = HOUR
    try {
      if (untilDue(dir, store.now()) === 0) store.backup()
      wait = Math.min(untilDue(dir, store.now()), HOUR)
    } catch (e) {
      console.error(`atelier-server: the daily backup failed, and is tried again in an hour: ${e instanceof Error ? e.message : String(e)}`)
    }
    cancel = after(wait, round)
  }
  let cancel = after(0, round)
  return () => cancel()
}

/**
 * `atelier-server backup`: writes one backup of the database under `data` and
 * gives its path. It only reads the database, so it is safe beside a running
 * server, and it refuses one that is missing or whose schema this build does
 * not know.
 */
export function backupNow(data: string, now: Date): string {
  const file = databaseFile(data)
  if (!existsSync(file)) throw new StoreProblem(`there is no database at ${file}: atelier-server creates it when it starts`)
  const db = openToRead(file)
  try {
    const version = schemaVersion(db)
    if (version < 1 || version > MIGRATIONS.length)
      throw new StoreProblem(`${file} has schema version ${version}, and this build knows versions 1 to ${MIGRATIONS.length}: back it up with the build that wrote it`)
    const dir = backupsDir(data)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    return writeBackup(db, dir, now)
  } finally {
    db.close()
  }
}
