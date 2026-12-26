// Fetching each served repository's remote on a timer, and the forge's pull
// requests read with it, as the Rust service does (crates/atelier-desk/src/
// fetch.rs). A fetch writes only remote-tracking refs and FETCH_HEAD, never a
// checkout. The remote and the identity are read from Git, never from a
// request.
import { readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import type { FetchMark } from "./api.ts"
import { bounded, type Forge, type Listed } from "./forge.ts"
import type { PrMark } from "./api.ts"

const FETCH_LIMIT = 120_000
const RECENT = 200
const OPEN = 1000

/** What the forge says of a branch's pull request: known (one, or none), or unknown. */
export type PrState = { readonly known: true; readonly pr: PrMark | null } | { readonly known: false }

interface Prs {
  readonly recent: Map<string, PrMark>
  readonly open: Map<string, PrMark>
  readonly everyOpen: boolean
}

interface Fetched {
  error: string | null
  forgeError: string | null
  /** Whether the repository's forge is GitHub's, whose pull requests are read. */
  github: boolean
  prs: Prs | null
  /** The remote's branch tips as fetched just before `prs` was read. */
  tips: Map<string, string>
}

function newest(listed: readonly Listed[]): Map<string, PrMark> {
  const out = new Map<string, PrMark>()
  for (const pr of listed) {
    const kept = out.get(pr.headRefName)
    if (!kept || kept.number < pr.number) out.set(pr.headRefName, { number: pr.number, url: pr.url, state: pr.state })
  }
  return out
}

async function git(dir: string, args: readonly string[], ms = 30_000) {
  return bounded(["git", "-C", dir, ...args], dir, ms)
}

/** The remote this Desk fetches in `dir`: the forge's, as the base configuration names it, else `origin` where it exists. */
export async function remoteOf(dir: string, forge: string | null): Promise<string | null> {
  if (forge) return forge
  const remotes = await git(dir, ["remote"]).catch(() => "")
  return remotes.split("\n").some((r) => r.trim() === "origin") ? "origin" : null
}

/** The repository's `origin` as T3 Code names a project's repository: `host/path`, lower case. */
export async function originIdentity(dir: string): Promise<string | null> {
  const url = await git(dir, ["remote", "get-url", "origin"]).catch(() => null)
  return url === null ? null : identity(url)
}

/**
 * A remote URL as `host/path`, as T3 Code's `parseGitRemoteRepository`
 * keys a project's repository: only `ssh`, `http`, `https` and `git` URLs,
 * or `[user@]host:path`, with at least two path segments.
 */
export function identity(url: string): string | null {
  let remote = url.trim().replace(/\/+$/, "")
  if (remote.toLowerCase().endsWith(".git")) remote = remote.slice(0, -4)
  remote = remote.toLowerCase()
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//.exec(remote)?.[1]
  if (scheme !== undefined) {
    if (!["ssh", "http", "https", "git"].includes(scheme)) return null
    let u: URL
    try {
      u = new URL(remote)
    } catch {
      return null
    }
    const segments = u.pathname.split("/").filter(Boolean)
    return u.hostname && segments.length > 1 ? `${u.hostname}/${segments.join("/")}` : null
  }
  if (/^[a-z]:/.test(remote)) return null
  const at = remote.indexOf(":")
  if (at === -1) return null
  const userHost = remote.slice(0, at)
  let path = remote.slice(at + 1)
  let host = userHost
  const atSign = userHost.indexOf("@")
  if (atSign !== -1) {
    const user = userHost.slice(0, atSign)
    if (!user || !/^[a-z0-9._-]+$/.test(user)) return null
    host = userHost.slice(atSign + 1)
  }
  if (!host || /[@/\\\s]/.test(host)) return null
  if (path.startsWith("/")) path = path.slice(1)
  const segments = path.split("/")
  return segments.length > 1 && segments.every((s) => s !== "" && !/\s/.test(s)) ? `${host}/${path}` : null
}

/** When `dir`'s clone last fetched, by anything: the newest FETCH_HEAD of it and its worktrees. */
export async function lastFetched(dir: string): Promise<string | null> {
  const common = (await git(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).catch(() => "")).trim()
  if (!common) return null
  const heads = [join(common, "FETCH_HEAD")]
  try {
    for (const w of readdirSync(join(common, "worktrees"))) heads.push(join(common, "worktrees", w, "FETCH_HEAD"))
  } catch {}
  let newestTime: number | null = null
  for (const h of heads) {
    try {
      const t = statSync(h).mtimeMs
      if (newestTime === null || t > newestTime) newestTime = t
    } catch {}
  }
  return newestTime === null ? null : new Date(newestTime).toISOString()
}

/** What this Desk last fetched in each repository, and each forge's pull requests. */
export class Fetches {
  private readonly state = new Map<string, Fetched>()

  constructor(
    readonly every: number,
    readonly forge: Forge,
  ) {}

  private kept(name: string): Fetched {
    let k = this.state.get(name)
    if (!k) {
      k = { error: null, forgeError: null, github: false, prs: null, tips: new Map() }
      this.state.set(name, k)
    }
    return k
  }

  /**
   * Fetches `remote` in `dir` with `--prune`, then reads the forge's pull
   * requests when `github`. A failure is kept to be shown and the refs stay
   * as they were; a failed list keeps the last one.
   */
  async fetch(name: string, dir: string, remote: string | null, github: boolean): Promise<void> {
    let error: string | null = null
    if (remote) {
      error = await git(dir, ["fetch", "--quiet", "--prune", "--end-of-options", remote], FETCH_LIMIT).then(
        () => null,
        (e: Error) => `git fetch ${remote} failed: ${e.message}`,
      )
    }
    const reading = github && remote !== null
    // The tips are read before the list, so a list never vouches for a commit it may have been read before.
    const tips = remote ? await remoteTips(dir, remote) : new Map<string, string>()
    let read: { ok: true; prs: Prs } | { ok: false; error: string } | null = null
    if (reading) {
      try {
        const recent = newest(await this.forge.listPullRequests(dir, "all", RECENT))
        const open = await this.forge.listPullRequests(dir, "open", OPEN)
        read = { ok: true, prs: { recent, open: newest(open), everyOpen: open.length < OPEN } }
      } catch (e) {
        read = { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    }
    const k = this.kept(name)
    k.error = error
    k.github = reading
    if (read === null) {
      k.prs = null
      k.forgeError = null
    } else if (read.ok) {
      k.prs = read.prs
      k.tips = tips
      k.forgeError = null
    } else k.forgeError = read.error
  }

  async mark(name: string, dir: string, remote: string | null): Promise<FetchMark> {
    const k = this.state.get(name)
    const errors = [k?.error, k?.forgeError].filter((x): x is string => !!x)
    return { remote, at: await lastFetched(dir), error: errors.length ? errors.join("; ") : null, every_seconds: Math.min(this.every, 0xffffffff) }
  }

  /** The pull request whose head is `branch`, as the last list gave it. */
  pullRequest(name: string, branch: string): PrMark | null {
    const prs = this.state.get(name)?.prs
    return prs?.open.get(branch) ?? prs?.recent.get(branch) ?? null
  }

  /**
   * What the forge says of `branch`'s pull request while its tip is `tip`:
   * the last list's word when that list was read with the branch at `tip`;
   * unknown when none was read, the branch moved since, or the open ones
   * were too many to list; none for a repository with no GitHub forge.
   */
  prState(name: string, branch: string, tip: string | null): PrState {
    const k = this.state.get(name)
    if (k && !k.github) return { known: true, pr: null }
    if (!k?.prs || tip === null || k.tips.get(branch) !== tip) return { known: false }
    const open = k.prs.open.get(branch)
    if (open) return { known: true, pr: open }
    return k.prs.everyOpen ? { known: true, pr: k.prs.recent.get(branch) ?? null } : { known: false }
  }
}

async function remoteTips(dir: string, remote: string): Promise<Map<string, string>> {
  const prefix = `refs/remotes/${remote}/`
  const out = await git(dir, ["for-each-ref", "--format=%(refname) %(objectname)", prefix]).catch(() => "")
  const tips = new Map<string, string>()
  for (const line of out.split("\n")) {
    const [ref, tip] = line.split(" ")
    if (ref?.startsWith(prefix) && tip) tips.set(ref.slice(prefix.length), tip)
  }
  return tips
}
