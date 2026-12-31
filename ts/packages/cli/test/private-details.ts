// What this public repository's tracked files may not hold, which
// public-files.test.ts looks for, and what a snapshot may not either, which
// `scrub` in @atelier/core removes (snapshot.test.ts). It imports nothing, since
// CI runs public-files.test.ts with nothing installed.

/** Names that stand for anyone. `atelier` is the Desk's own route, /home/<repository>. */
const PLACEHOLDERS = new Set(["ada", "alice", "atelier", "me", "u", "user"])

/** Shared address space (RFC 6598), which a tailnet assigns from, and Tailscale's own IPv6 prefix. */
const ADDRESS = /(?<![\d.])100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}(?!\.?\d)|\bfd7a:115c:a1e0[:]/i
const DNS_NAME = /[a-z0-9-]\.ts\.net\b/i
/**
 * A home directory on Linux, macOS or Windows, with its user's name. The path
 * starts there: `/home/` inside a longer path or a URL is something else. An
 * escape such as `\n` may come before it.
 */
const HOME = /(?:(?<=\\[nrt])|(?<![\w.~}-]))\/(?:home|Users)\/(\w[\w.-]*)|\b[a-z]:[\\/]+Users[\\/]+(\w[\w.-]*)/gi

/** The kinds of private detail one line holds, never the detail: CI's log is public too. */
export function kinds(line: string): string[] {
  const found: string[] = []
  if (ADDRESS.test(line)) found.push("a tailnet address")
  if (DNS_NAME.test(line)) found.push("a tailnet DNS name")
  const names = [...line.matchAll(HOME)].map((m) => (m[1] ?? m[2])!.replace(/\.+$/, ""))
  if (names.some((name) => !PLACEHOLDERS.has(name))) found.push("a home directory path")
  return found
}
