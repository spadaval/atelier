// The Desk's configuration file, read as the Rust service reads it
// (crates/atelier-desk/src/config.rs), and the repositories it serves. An
// unknown key is refused, as Rust's `deny_unknown_fields` refuses it, so a
// typo is never silently ignored, and so is a key that was removed.
import { Git, PROJECT_FILE, resolveBase } from "@atelier/core"
import { Effect } from "effect"
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, isAbsolute, join, resolve as resolvePath, sep } from "node:path"

export const FETCH_SECONDS = 300
export const DEFAULT_PORT = 3780

export interface T3Config {
  readonly command: string
  readonly url: string
}

export interface ProgramRepo {
  readonly name: string
  readonly dir: string
  /** An explicit local branch for a workflow-only checkout. Otherwise use Atelier's base. */
  readonly branch: string | null
}

export interface Config {
  /** The name the human acts under; every view is computed for it. */
  readonly caller: string
  readonly repos: readonly string[]
  readonly roots: readonly string[]
  /** Independent of repos and roots. Never passed to actions, fetches or the public index. */
  readonly programRepos: readonly ProgramRepo[]
  readonly fetchSeconds: number
  readonly state: string
  /** The directory of the database and its backups, which nothing may clear. */
  readonly data: string
  /** The file of the token that opens the follow-up card routes. */
  readonly cardsTokenFile: string
  readonly gh: string
  /** Loopback `host:port` pairs to listen on. */
  readonly listen: readonly { readonly hostname: string; readonly port: number }[]
  readonly hosts: readonly string[]
  /** Exact origins allowed to read the integration subset of the API. */
  readonly readOrigins: readonly string[]
  /** How to reach T3 Code; without it the Desk makes no call to T3 Code. */
  readonly t3: T3Config | null
  /** How the human is told of news; without it the inbox lists the news and nothing is sent. */
  readonly notify: { readonly command: readonly string[] } | null
  /** What sends a repository's snapshot off this host (senders.ts); without it nothing is sent. */
  readonly snapshots: { readonly command: readonly string[] } | null
}

export class ConfigProblem extends Error {}

const TOP = new Set(["caller", "repos", "roots", "program_repos", "fetch_seconds", "state", "data", "cards_token_file", "gh", "listen", "hosts", "read_origins", "t3", "notify", "snapshots"])
const T3_KEYS = new Set(["command", "url"])
const COMMAND_KEYS = new Set(["command"])
/** The keys earlier builds read, by table, each with what was removed. A file that still holds one is refused in words of its own, so its owner learns that the key does nothing now. */
const REMOVED: Record<string, Record<string, string>> = {
  "the configuration": {
    app: "the web app was removed",
    embed_origins: "the web app was removed, and its embedded page with it",
    url: "the links to the web app's pages were removed (the url under [t3] stays)",
    private_notes_file: "the private-notes route was removed",
    library_sources: "the library route was removed",
    library_origins: "the library route was removed",
  },
  "[t3]": {
    session_message: "the planning sessions it opened from the web app were removed",
  },
}

/** `path` with `~/` as the home directory, and a relative path read from `here`. */
function resolve(here: string, path: string): string {
  if (path === "~") return homedir()
  if (path.startsWith("~/")) return join(homedir(), path.slice(2))
  return isAbsolute(path) ? path : resolvePath(here, path)
}

/**
 * Whether `origin` is `scheme://host[:port]` with no path, and not `*` or
 * `null`, which would let any page read the API.
 */
export function isOrigin(origin: string): boolean {
  const at = origin.indexOf("://")
  if (at <= 0) return false
  const scheme = origin.slice(0, at)
  const rest = origin.slice(at + 3)
  return /^[A-Za-z][A-Za-z0-9+.-]*$/.test(scheme) && /^[A-Za-z0-9.:[\]-]+$/.test(rest)
}

/**
 * `127.0.0.1:<port>` or `[::1]:<port>`. The read routes have no sign-in, so an
 * address of a network, or a wildcard, would serve every record to whoever
 * reaches the port.
 */
function socket(text: string, file: string): { hostname: string; port: number } {
  const m = /^(\[[^\]]+\]|[0-9.]+):(\d{1,5})$/.exec(text)
  const port = m ? Number(m[2]) : NaN
  if (!m || port > 65535) throw new ConfigProblem(`${file}: listen holds ${JSON.stringify(text)}, which is not an address such as 127.0.0.1:3780`)
  if (m[1] !== "127.0.0.1" && m[1] !== "[::1]") throw new ConfigProblem(`${file}: listen holds ${JSON.stringify(text)}, but the server listens on loopback only: take it out, or use 127.0.0.1 or [::1]`)
  return { hostname: m[1]!.replace(/^\[|\]$/g, ""), port }
}

/** `path` with every symbolic link in the part of it that exists followed. */
function real(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return dirname(path) === path ? path : join(real(dirname(path)), basename(path))
  }
}

/** The data directory. One inside the user's cache directory is refused, because what is there may be deleted at any time. */
function dataDirectory(path: string, file: string): string {
  // The XDG specification has a relative path ignored.
  const xdg = process.env.XDG_CACHE_HOME
  const cache = xdg && isAbsolute(xdg) ? xdg : join(homedir(), ".cache")
  if (`${real(path)}${sep}`.startsWith(`${real(cache)}${sep}`))
    throw new ConfigProblem(`${file}: data is ${path}, inside the cache directory ${cache}, where a clean-up would delete it: name a directory elsewhere`)
  return path
}

function strings(value: unknown, key: string, file: string): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) throw new ConfigProblem(`${file}: ${key} is not a list of strings`)
  return value as string[]
}

function text(value: unknown, key: string, file: string): string {
  if (typeof value !== "string") throw new ConfigProblem(`${file}: ${key} is not a string`)
  return value
}

function unknownKeys(table: Record<string, unknown>, known: Set<string>, where: string, file: string) {
  const removed = REMOVED[where] ?? {}
  const gone = Object.keys(table).filter((k) => Object.hasOwn(removed, k))
  if (gone.length) throw new ConfigProblem(gone.map((k) => `${file}: ${where} still has ${k}, but ${removed[k]}: delete the line`).join("\n"))
  const extra = Object.keys(table).filter((k) => !known.has(k))
  if (extra.length) throw new ConfigProblem(`${file}: ${where} has the unknown key${extra.length > 1 ? "s" : ""} ${extra.join(", ")}`)
}

function programSources(value: unknown, here: string, file: string): ProgramRepo[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new ConfigProblem(`${file}: expected [[program_repos]] tables`)
  const names = new Set<string>()
  return value.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      throw new ConfigProblem(`${file}: expected a [[program_repos]] table`)
    unknownKeys(entry, new Set(["path", "branch"]), "program_repos", file)
    const path = text(entry.path, "program_repos.path", file)
    const dir = resolvePath(resolve(here, path))
    const name = basename(dir)
    if (!path.trim() || !name || /[\\?#%\x00-\x1f\x7f]/.test(name) || names.has(name))
      throw new ConfigProblem(`${file}: program_repos needs distinct, nonempty checkout names`)
    names.add(name)
    const branch = entry.branch === undefined ? null : text(entry.branch, "program_repos.branch", file)
    if (branch !== null && (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.\/-]*$/.test(branch) || branch.includes("..")))
      throw new ConfigProblem(`${file}: program_repos.branch must name a local branch`)
    return { dir, name, branch }
  })
}

function exactOrigins(value: unknown, key: string, file: string): string[] {
  const origins = strings(value ?? [], key, file)
  for (const origin of origins) {
    // The desktop schemes serialize as null through URL.origin. Accept only
    // their two registered names; web origins must already be serialized.
    if (origin === "t3code://app" || origin === "t3code-dev://app") continue
    if (!isOrigin(origin) || !/^https?:\/\//.test(origin) || URL.parse(origin)?.origin !== origin)
      throw new ConfigProblem(`${file}: ${key} holds ${JSON.stringify(origin)}, expected t3code://app, t3code-dev://app or an exact HTTP(S) origin such as https://host:8443`)
  }
  return origins
}

/** The table `[name]`, whose one key is the `command` to run; null without the table. */
function commandTable(value: unknown, name: string, here: string, file: string): { readonly command: readonly string[] } | null {
  if (value === undefined) return null
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new ConfigProblem(`${file}: [${name}] is not a table`)
  const table = value as Record<string, unknown>
  unknownKeys(table, COMMAND_KEYS, `[${name}]`, file)
  const command = strings(table.command ?? [], `${name}.command`, file)
  if (!command.length) throw new ConfigProblem(`${file}: [${name}] command names no program`)
  if (command[0]!.startsWith("~/")) command[0] = resolve(here, command[0]!)
  return { command }
}

/** Reads the configuration at `file`. */
export function loadConfig(file: string): Config {
  let source: string
  try {
    source = readFileSync(file, "utf8")
  } catch (e) {
    throw new ConfigProblem(`cannot read the configuration ${file}: ${e instanceof Error ? e.message : String(e)}`)
  }
  let raw: Record<string, unknown>
  try {
    raw = Bun.TOML.parse(source) as Record<string, unknown>
  } catch (e) {
    throw new ConfigProblem(`${file} is not an atelier-server configuration: ${e instanceof Error ? e.message : String(e)}`)
  }
  return parseConfig(raw, file)
}

export function parseConfig(raw: Record<string, unknown>, file: string): Config {
  const here = dirname(resolvePath(file))
  unknownKeys(raw, TOP, "the configuration", file)
  if (raw.caller === undefined) throw new ConfigProblem(`${file} is not an atelier-server configuration: it has no caller`)
  const caller = text(raw.caller, "caller", file)
  const repos = strings(raw.repos ?? [], "repos", file).map((p) => resolve(here, p))
  const roots = strings(raw.roots ?? [], "roots", file).map((p) => resolve(here, p))
  const programRepos = programSources(raw.program_repos, here, file)
  if (!repos.length && !roots.length && !programRepos.length) throw new ConfigProblem(`${file} names no repository and no root`)
  const fetchSeconds = raw.fetch_seconds === undefined ? FETCH_SECONDS : raw.fetch_seconds
  if (typeof fetchSeconds !== "number" || !Number.isInteger(fetchSeconds) || fetchSeconds < 0) throw new ConfigProblem(`${file}: fetch_seconds is not a whole number of seconds`)
  const readOrigins = exactOrigins(raw.read_origins, "read_origins", file)
  let t3: T3Config | null = null
  if (raw.t3 !== undefined) {
    const table = raw.t3 as Record<string, unknown>
    if (typeof table !== "object" || table === null) throw new ConfigProblem(`${file}: [t3] is not a table`)
    unknownKeys(table, T3_KEYS, "[t3]", file)
    if (table.command === undefined || table.url === undefined) throw new ConfigProblem(`${file}: a [t3] table needs both command and url`)
    t3 = {
      command: resolve(here, text(table.command, "t3.command", file)),
      url: text(table.url, "t3.url", file),
    }
  }
  return {
    caller,
    repos,
    roots,
    programRepos,
    fetchSeconds,
    state: resolve(here, raw.state === undefined ? "~/.cache/atelier-server" : text(raw.state, "state", file)),
    data: dataDirectory(resolve(here, raw.data === undefined ? "~/.local/share/atelier-server/data" : text(raw.data, "data", file)), file),
    cardsTokenFile: resolve(here, raw.cards_token_file === undefined ? "cards-token" : text(raw.cards_token_file, "cards_token_file", file)),
    gh: raw.gh === undefined ? "gh" : text(raw.gh, "gh", file),
    listen: raw.listen === undefined ? [{ hostname: "127.0.0.1", port: DEFAULT_PORT }] : strings(raw.listen, "listen", file).map((s) => socket(s, file)),
    hosts: raw.hosts === undefined ? ["localhost", "127.0.0.1", "[::1]"] : strings(raw.hosts, "hosts", file),
    readOrigins,
    t3,
    notify: commandTable(raw.notify, "notify", here, file),
    snapshots: commandTable(raw.snapshots, "snapshots", here, file),
  }
}

/**
 * Whether `dir` is the root of a Git checkout whose base holds an
 * `atelier.ts`, whichever branch it has out; where nothing names the base,
 * whether `HEAD` does, so that its page says what to do. Nothing is run.
 */
export async function isRepository(dir: string): Promise<boolean> {
  if (!existsSync(join(dir, ".git"))) return false
  const git = new Git(dir)
  const holds = resolveBase(git).pipe(
    Effect.map((base) => base.tip),
    Effect.orElseSucceed(() => "HEAD"),
    Effect.flatMap((at) => git.exec(["cat-file", "-e", `${at}:${PROJECT_FILE}`])),
  )
  return (await Effect.runPromise(holds)).code === 0
}

export interface Served {
  readonly name: string
  readonly dir: string
  /** Why it is not served: another repository has its name. */
  readonly error: string | null
}

/** Every repository served: those of `repos` in order, then each root's children by name. */
export async function repositories(config: Config): Promise<Served[]> {
  const dirs = [...config.repos]
  for (const root of config.roots) {
    let children: string[]
    try {
      children = readdirSync(root).map((c) => join(root, c)).sort()
    } catch {
      continue
    }
    const held = await Promise.all(children.map(async (d) => isDirectory(d) && (await isRepository(d))))
    dirs.push(...children.filter((_, i) => held[i]))
  }
  const found: Served[] = []
  for (const dir of dirs) {
    const name = basename(dir)
    if (!name) continue
    const first = found.find((f) => f.name === name)
    found.push({ name, dir, error: first ? `${first.dir} already serves a repository named ${name}` : null })
  }
  return found
}

function isDirectory(path: string) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** The directory of the repository served as `name`, if one is. */
export async function repository(config: Config, name: string): Promise<string | null> {
  if (!name || /[/\\]/.test(name) || name === "." || name === "..") return null
  const listed = config.repos.find((d) => basename(d) === name)
  if (listed) return listed
  for (const root of config.roots) {
    const dir = join(root, name)
    if (await isRepository(dir)) return dir
  }
  return null
}
