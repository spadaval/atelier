// The server's database file: where it is, its schema's history, and opening
// it to read. store.ts opens it to write, and backup.ts copies it.
import { Database } from "bun:sqlite"
import { join } from "node:path"

/** Why the database cannot be used, for the log and for the person who runs the server. */
export class StoreProblem extends Error {}

export const databaseFile = (data: string) => join(data, "atelier-server.sqlite")
export const backupsDir = (data: string) => join(data, "backups")

/**
 * The schema's history: `PRAGMA user_version` counts how many of these a
 * database has had. Append to it; never edit one that a release or a running
 * host has applied.
 *
 * Timestamps are text, since an imported one keeps its offset and its
 * microseconds. `links` is a JSON array of `{ label, url }`.
 */
export const MIGRATIONS: readonly string[] = [
  `CREATE TABLE follow_up_card (
    id TEXT PRIMARY KEY NOT NULL,
    origin_key TEXT UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('decide', 'look', 'warning')),
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    links TEXT NOT NULL CHECK (json_valid(links) AND json_type(links) = 'array'),
    project_name TEXT NOT NULL,
    project_root TEXT,
    t3_environment_id TEXT,
    t3_project_id TEXT,
    t3_thread_id TEXT,
    thread_title TEXT,
    source TEXT NOT NULL CHECK (source IN ('agent', 'settle')),
    state TEXT NOT NULL CHECK (state IN ('open', 'settled')),
    snoozed_until TEXT,
    reply_id TEXT,
    reply_text TEXT,
    replied_at TEXT,
    reply_delivered_at TEXT,
    reply_thread_id TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    settled_at TEXT
  ) STRICT`,
]

/** How long a statement waits for another process's lock, such as a backup's, before it fails. */
export const BUSY = "PRAGMA busy_timeout = 5000"

export function schemaVersion(db: Database): number {
  return db.query<{ user_version: number }, []>("PRAGMA user_version").get()!.user_version
}

/** Opens the database at `file` to read. It writes nothing to that file, not even a checkpoint of the write-ahead log. */
export function openToRead(file: string): Database {
  const db = new Database(file, { readonly: true })
  try {
    db.run(BUSY)
    // The file is first read here, so what is no database fails here.
    schemaVersion(db)
    return db
  } catch (e) {
    db.close()
    throw e
  }
}
