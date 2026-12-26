// The server's durable state: one SQLite database in the data directory,
// which holds follow-up cards (cards.ts) and nothing else. This file opens
// it, keeps it readable by its owner only, and brings its schema up to date;
// backup.ts copies it (docs/architecture/server.md, "Data").
import { Database } from "bun:sqlite"
import { chmodSync, closeSync, existsSync, mkdirSync, openSync } from "node:fs"
import { backupFiles, writeBackup } from "./backup.ts"
import { BUSY, MIGRATIONS, StoreProblem, backupsDir, databaseFile, openToRead, schemaVersion } from "./database.ts"

export interface StoreOptions {
  /** The clock, for every time a write or a backup records. */
  readonly now?: () => Date
  readonly migrations?: readonly string[]
}

export class Store {
  private constructor(
    readonly db: Database,
    readonly data: string,
    readonly now: () => Date,
  ) {}

  /**
   * Opens the database under `data`, creating it when there is none, and
   * applies the migrations it lacks. It throws, leaving the database as it
   * was, where the modes cannot be set, a newer build wrote the schema, or
   * the backup before a migration fails.
   */
  static open(data: string, { now = () => new Date(), migrations = MIGRATIONS }: StoreOptions = {}): Store {
    const file = databaseFile(data)
    const backups = backupsDir(data)
    for (const dir of [data, backups]) {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      chmodSync(dir, 0o700)
    }
    // Private before SQLite writes to it: SQLite gives -wal and -shm the same mode.
    if (!existsSync(file)) closeSync(openSync(file, "wx", 0o600))
    for (const path of [file, `${file}-wal`, `${file}-shm`, ...backupFiles(backups)]) if (existsSync(path)) chmodSync(path, 0o600)

    // Opened to write, even a database that is then refused would have its log checkpointed into it.
    const found = openToRead(file)
    try {
      const version = schemaVersion(found)
      if (version < 0 || version > migrations.length)
        throw new StoreProblem(`${file} has schema version ${version}, and this build knows versions up to ${migrations.length}: run the newer build that wrote it, or restore a backup`)
      const holds = found.query("SELECT 1 FROM sqlite_schema LIMIT 1").get() !== null
      if (holds && version < migrations.length) writeBackup(found, backups, now())
    } finally {
      found.close()
    }

    const db = new Database(file, { readwrite: true, strict: true })
    try {
      db.run(BUSY)
      const { journal_mode } = db.query<{ journal_mode: string }, []>("PRAGMA journal_mode = WAL").get()!
      if (journal_mode !== "wal") throw new StoreProblem(`${file} cannot use a write-ahead log: its journal mode stays ${journal_mode}`)
      // FULL: a write the server has acknowledged survives a power cut.
      db.run("PRAGMA synchronous = FULL")
      db.run("PRAGMA foreign_keys = ON")
      migrations.forEach((sql, i) => {
        db.transaction(() => {
          if (schemaVersion(db) !== i) return
          db.run(sql)
          db.run(`PRAGMA user_version = ${i + 1}`)
        }).immediate()
      })
      return new Store(db, data, now)
    } catch (e) {
      db.close()
      throw e
    }
  }

  /** Runs `change` as one transaction that holds the write lock from its first read: all of it is kept, or none where it throws. */
  write<T>(change: () => T): T {
    return this.db.transaction(change).immediate()
  }

  /** Writes a backup now and gives its path. */
  backup(): string {
    return writeBackup(this.db, backupsDir(this.data), this.now())
  }

  close(): void {
    this.db.close()
  }
}
