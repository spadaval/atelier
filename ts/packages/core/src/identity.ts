// The calling thread, as crates/atelier-core/src/identity.rs names it.

/** The variables that name the calling thread, first match wins. */
export const IDENTITY_VARIABLES = ["T3CODE_THREAD_ID", "CLAUDE_CODE_SESSION_ID", "CODEX_SESSION_ID", "GROK_SESSION_ID"] as const

/**
 * The calling thread, from the first variable set, else `human`. A Codex
 * subagent, whose `CODEX_THREAD_ID` differs from its `CODEX_SESSION_ID`, is
 * its parent's identity, `/`, then its own thread ID.
 */
export function identity(env: Readonly<Record<string, string | undefined>>): string {
  const set = (name: string) => {
    const v = env[name]
    return v !== undefined && v.trim() !== "" ? v : undefined
  }
  const parent = IDENTITY_VARIABLES.map(set).find((v) => v !== undefined) ?? "human"
  const thread = set("CODEX_THREAD_ID")
  const session = set("CODEX_SESSION_ID")
  return thread && session && thread !== session ? `${parent}/${thread}` : parent
}

/** Whether a record can name `thread` and read it back: one line, no `: `. */
export function readable(thread: string): boolean {
  return !/[\n\r]/.test(thread) && !thread.includes(": ")
}
