// Starting a planning session for a mission as a new T3 Code thread
// (crates/atelier-desk/src/sessions.rs; docs/architecture/desk.md, `POST
// /api/sessions`). It writes no record. The project is found with the token
// that only reads; a token that may operate is issued only then, for this
// one launch, and revoked before the answer goes back, whether or not the
// launch worked.
import { realpathSync } from "node:fs"
import type * as Api from "./api.ts"
import type { T3Config } from "./config.ts"
import { Client, OPERATE, type T3Project } from "./t3.ts"
import type { Threads } from "./threads.ts"

/** How long the token that may start a thread lasts. It is revoked as soon as the thread is started or refused. */
const OPERATE_TTL = "5m"

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * Starts a thread for mission `mission`, titled `title`, of the repository at
 * `dir` served as `repo`, in the T3 project whose workspace root is `dir`.
 */
export async function startSession(t3: T3Config | null, threads: Threads, dir: string, repo: string, mission: string, title: string): Promise<Api.SessionResponse> {
  const refused = (text: string): Api.SessionResponse => ({ result: "refused", text })
  if (!t3) return refused("T3 Code is not configured: the Desk's configuration has no [t3] table. Nothing was started.")
  let projects: T3Project[]
  try {
    projects = await threads.projects()
  } catch (e) {
    return refused(`T3 Code cannot be reached, so nothing was started: ${message(e)}.`)
  }
  const project = projectOf(projects, dir)
  if (!project)
    return refused(`No T3 Code project has ${dir} as its workspace root, so nothing was started. Add that folder as a project in T3 Code, then start the session again.`)
  const first = t3.sessionMessage.replaceAll("{mission}", mission).replaceAll("{repo}", repo)
  const named = `Plan ${mission}: ${title}`
  const client = new Client(t3.command, t3.url, OPERATE, OPERATE_TTL)
  try {
    const launched = await client.launch(project.id, named, first, requestId())
    return { result: "started", thread_id: launched.threadId, link: launched.link, project_id: launched.projectId }
  } catch (e) {
    return refused(`Starting the thread failed: ${message(e)}. Look in T3 Code's project for a thread titled "${named}" before trying again.`)
  } finally {
    await client.close()
  }
}

const canonical = (path: string): string | null => {
  try {
    return realpathSync(path)
  } catch {
    return null
  }
}

/** The project whose workspace root is the directory `dir`, compared as canonical paths, so a link in either names the same folder. */
export function projectOf(projects: readonly T3Project[], dir: string): T3Project | undefined {
  const want = canonical(dir)
  if (want === null) return undefined
  return projects.find((p) => canonical(p.workspaceRoot) === want)
}

let next = 0
/** A key for one launch, so that the client's one retry after a refused token replays it and starts no second thread. */
function requestId(): string {
  return `atelier-server-${process.pid}-${process.hrtime.bigint()}-${next++}`
}
