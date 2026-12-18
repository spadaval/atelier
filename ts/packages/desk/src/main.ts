#!/usr/bin/env bun
// `atelier-desk --config <file>`: serves the Desk on the shared
// TypeScript model until interrupted, from the same configuration file as
// the Rust `atelier-desk`. It prints the line the extension's fixture reads,
// `atelier-desk: built from <commit>, serving on http://<address>`.
import { VERSION } from "@atelier/core"
import { ConfigProblem, loadConfig } from "./config.ts"
import { type Forge, GitHubForge, forgeWrites } from "./forge.ts"
import { Desk, keepFetching } from "./server.ts"
import { keepPolling } from "./threads.ts"

declare const ATELIER_DESK_BUILT_FROM: string | undefined

/** The commit this service was built from: fixed at build time, else this source checkout's HEAD. */
function builtFrom(): string {
  if (typeof ATELIER_DESK_BUILT_FROM === "string") return ATELIER_DESK_BUILT_FROM
  const r = Bun.spawnSync(["git", "-C", import.meta.dir, "rev-parse", "HEAD"], { stdout: "pipe", stderr: "ignore" })
  return r.exitCode === 0 ? r.stdout.toString().trim() : "unknown"
}

const args = process.argv.slice(2)
if (args.length === 1 && (args[0] === "--version" || args[0] === "-V")) {
  console.log(`atelier-desk ${VERSION}`)
  process.exit(0)
}
if (args.length !== 2 || args[0] !== "--config") {
  console.error("usage: atelier-desk --config <file> | --version")
  process.exit(2)
}
let config
try {
  config = loadConfig(args[1]!)
} catch (e) {
  console.error(`atelier-desk: ${e instanceof ConfigProblem ? e.message : e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
}
const gh = new GitHubForge(config.gh)
// The reads and the writes go through the same `gh`; the writes push with Git to the forge remote each repository names.
const forge: Forge = { listPullRequests: (...a) => gh.listPullRequests(...a), checks: (...a) => gh.checks(...a), writes: forgeWrites(gh) }
const desk = new Desk(config, { forge, builtFrom: builtFrom() })
const servers = config.listen.map((at) => {
  try {
    return Bun.serve({ hostname: at.hostname, port: at.port, fetch: (request) => desk.handle(request, at.hostname) })
  } catch (e) {
    console.error(`atelier-desk: cannot listen on ${at.hostname}:${at.port}: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  }
})
for (const s of servers) {
  const host = s.hostname?.includes(":") ? `[${s.hostname}]` : s.hostname
  console.error(`atelier-desk: built from ${desk.options.builtFrom}, serving on http://${host}:${s.port}`)
}
const stopFetching = keepFetching(desk)
const stopPolling = keepPolling(desk.threads)
const stop = async () => {
  stopFetching()
  stopPolling()
  for (const s of servers) s.stop(true)
  // Stopping revokes every T3 Code session the Desk holds, a planning session's operating one included.
  await desk.close().catch(() => undefined)
  process.exit(0)
}
process.on("SIGINT", stop)
process.on("SIGTERM", stop)
