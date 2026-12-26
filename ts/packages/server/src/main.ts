#!/usr/bin/env bun
// `atelier-server --config <file>`: serves the Desk's API on the shared
// TypeScript model until interrupted (docs/architecture/server.md). It was
// `atelier-desk` until 0.13.0, and reads a configuration written for that
// unchanged. For each address it prints
// `atelier-server: built from <commit>, serving on http://<address>`.
// `atelier-server backup --config <file>` writes one backup of its database.
import { VERSION } from "@atelier/core"
import { backupNow, keepBackingUp } from "./backup.ts"
import { loadCardsToken } from "./cards-token.ts"
import { loadConfig } from "./config.ts"
import { type Forge, GitHubForge, forgeWrites } from "./forge.ts"
import { Desk, keepFetching, serveDesk } from "./server.ts"
import { Store } from "./store.ts"
import { keepPolling } from "./threads.ts"

declare const ATELIER_SERVER_BUILT_FROM: string | undefined

/** The commit this service was built from: fixed at build time, else this source checkout's HEAD. */
function builtFrom(): string {
  if (typeof ATELIER_SERVER_BUILT_FROM === "string") return ATELIER_SERVER_BUILT_FROM
  const r = Bun.spawnSync(["git", "-C", import.meta.dir, "rev-parse", "HEAD"], { stdout: "pipe", stderr: "ignore" })
  return r.exitCode === 0 ? r.stdout.toString().trim() : "unknown"
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

const args = process.argv.slice(2)
if (args.length === 1 && (args[0] === "--version" || args[0] === "-V")) {
  console.log(`atelier-server ${VERSION}`)
  process.exit(0)
}
const backup = args[0] === "backup"
const [flag, file, ...rest] = backup ? args.slice(1) : args
if (flag !== "--config" || file === undefined || rest.length) {
  console.error("usage: atelier-server [backup] --config <file> | --version")
  process.exit(2)
}
let config
try {
  config = loadConfig(file)
  if (backup) {
    console.log(backupNow(config.data, new Date()))
    process.exit(0)
  }
} catch (e) {
  console.error(`atelier-server: ${message(e)}`)
  process.exit(1)
}
const gh = new GitHubForge(config.gh)
// The reads and the writes go through the same `gh`; the writes push with Git to the forge remote each repository names.
const forge: Forge = { listPullRequests: (...a) => gh.listPullRequests(...a), checks: (...a) => gh.checks(...a), writes: forgeWrites(gh) }
const desk = new Desk(config, { forge, builtFrom: builtFrom() })
const servers = config.listen.map((at) => {
  try {
    return serveDesk(desk, at)
  } catch (e) {
    console.error(`atelier-server: cannot listen on ${at.hostname}:${at.port}: ${message(e)}`)
    process.exit(1)
  }
})
// Opened only once the addresses are this process's own, so that a second server started by mistake does not
// migrate the first one's database. A database that does not open stops no other route.
let store: Store | null = null
try {
  store = Store.open(config.data)
} catch (e) {
  console.error(`atelier-server: follow-up cards are unavailable, because the database under ${config.data} does not open: ${message(e)}`)
}
let token: Buffer | null = null
try {
  token = loadCardsToken(config.cardsTokenFile)
} catch (e) {
  console.error(`atelier-server: follow-up cards are unavailable: ${message(e)}`)
}
desk.cards = { store, token }
for (const s of servers) {
  const host = s.hostname?.includes(":") ? `[${s.hostname}]` : s.hostname
  console.error(`atelier-server: built from ${desk.options.builtFrom}, serving on http://${host}:${s.port}`)
}
const stopFetching = keepFetching(desk)
const stopPolling = keepPolling(desk.threads)
const stopBackingUp = store ? keepBackingUp(store) : () => {}
const stop = async () => {
  stopFetching()
  stopPolling()
  stopBackingUp()
  for (const s of servers) s.stop(true)
  // Stopping revokes every T3 Code session the Desk holds, a planning session's operating one included.
  await desk.close().catch(() => undefined)
  store?.close()
  process.exit(0)
}
process.on("SIGINT", stop)
process.on("SIGTERM", stop)
