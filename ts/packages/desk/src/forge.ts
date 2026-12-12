// The forge, behind the one typed interface in `@atelier/core` that delivery
// shares, so the service and its tests never depend on a live forge. The
// service reads only pull requests and their checks, so its `Forge` is that
// part of core's; `GitHubForge` is core's, run with the configured `gh`, and
// a test passes its own `Forge`. Writing to the forge, pushing a record change
// under a lease and closing a stopped plan's pull request, is `ForgeWrites`,
// which delivery implements on its forge adapter (`forgeWrites`, atelier-femt).
import type { Forge as SharedForge } from "@atelier/core"

export { type PullCheck as Check, type Listed, GitHubForge, rollupChecks } from "@atelier/core"
import type { PullCheck as Check } from "@atelier/core"

export { type ForgeWrites, forgeWrites, PushRefused, CloseFailed } from "@atelier/delivery"
import type { ForgeWrites } from "@atelier/delivery"

/** What the service asks of the forge: core's reads, and the writes once they exist. */
export type Forge = Pick<SharedForge, "listPullRequests" | "checks"> & {
  /** How the Desk publishes an action; absent where it cannot, and then it refuses every action. */
  readonly writes?: ForgeWrites | undefined
}

/** Runs `argv` in `dir` with no terminal prompt, failing after `ms` milliseconds or on a non-zero exit. */
export async function bounded(argv: readonly string[], dir: string, ms: number, env: Record<string, string> = {}): Promise<string> {
  const p = Bun.spawn([...argv], {
    cwd: dir,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? "ssh -o BatchMode=yes", GH_PROMPT_DISABLED: "1", ...env },
  })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    p.kill()
  }, ms)
  try {
    const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
    if (timedOut) throw new Error(`${argv[0]} ${argv[1] ?? ""} took longer than ${Math.round(ms / 1000)} seconds and was stopped`)
    if (code !== 0) throw new Error(`${argv.slice(0, 2).join(" ")} failed: ${err.trim() || `exit ${code}`}`)
    return out
  } finally {
    clearTimeout(timer)
  }
}

/** Where CI stands on a list of checks. */
export function checksState(checks: readonly Check[]): "passing" | "failing" | "pending" | "none" {
  if (!checks.length) return "none"
  if (checks.some((c) => ["FAILURE", "ERROR", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED"].includes(c.state))) return "failing"
  if (checks.every((c) => ["SUCCESS", "SKIPPED", "NEUTRAL"].includes(c.state))) return "passing"
  return "pending"
}
