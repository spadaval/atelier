// The Desk's configuration file, read as the Rust service reads it
// (crates/atelier-desk/src/config.rs), and the repositories it serves. An
// unknown key is refused, as Rust's `deny_unknown_fields` refuses it, so a
// typo is never silently ignored, and so is a key that was removed.
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, isAbsolute, join, resolve as resolvePath, sep } from "node:path"

export const FETCH_SECONDS = 300
export const DEFAULT_PORT = 3780
export const SESSION_MESSAGE =
  "Start a planning session for mission {mission} in this repository ({repo}). Run `atelier guide role/planner` and `atelier guide procedure/planning`, then plan {mission} with me: read the mission and its documents, then work with me on its plan."

export interface T3Config {
  readonly command: string
  readonly url: string
  readonly sessionMessage: string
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
  readonly url: string | null
  readonly gh: string
  /** `host:port` pairs to listen on. */
  readonly listen: readonly { readonly hostname: string; readonly port: number }[]
  readonly hosts: readonly string[]
  /** Exact origins allowed to read the integration subset of the API. */
  readonly readOrigins: readonly string[]
  /** Operator-owned grants, independent of public and program repositories. */
  readonly librarySources: string | null
  readonly libraryOrigins: readonly string[]
  /** External owner-only grants. Never used for repository discovery. */
  readonly privateNotesFile: string | null
  /** How to reach T3 Code; without it the Desk makes no call to T3 Code. */
  readonly t3: T3Config | null
  /** How the human is told of news; without it the inbox lists the news and nothing is sent. */
  readonly notify: { readonly command: readonly string[] } | null
}

export class ConfigProblem extends Error {}

const TOP = new Set(["caller", "repos", "roots", "program_repos", "fetch_seconds", "state", "data", "cards_token_file", "url", "gh", "listen", "hosts", "read_origins", "library_sources", "library_origins", "private_notes_file", "t3", "notify"])
const T3_KEYS = new Set(["command", "url", "session_message"])
const NOTIFY_KEYS = new Set(["command"])
/** The keys earlier builds read, by table, each with what was removed. A file that still holds one is refused in words of its own, so its owner learns that the key does nothing now. */
const REMOVED: Record<string, Record<string, string>> = {
  "the configuration": {
    app: "the web app was removed",
    embed_origins: "the web app was removed, and its embedded page with it",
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

/** `host:port`, `[v6]:port` or `v4:port`, as Rust's `SocketAddr` reads it. */
function socket(text: string, file: string): { hostname: string; port: number } {
  const m = /^(\[[^\]]+\]|[0-9.]+):(\d{1,5})$/.exec(text)
  const port = m ? Number(m[2]) : NaN
  if (!m || port > 65535) throw new ConfigProblem(`${file}: listen holds ${JSON.stringify(text)}, which is not an address such as 127.0.0.1:3780`)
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
    throw new ConfigProblem(`${file} is not a Desk configuration: ${e instanceof Error ? e.message : String(e)}`)
  }
  return parseConfig(raw, file)
}

export function parseConfig(raw: Record<string, unknown>, file: string): Config {
  const here = dirname(resolvePath(file))
  unknownKeys(raw, TOP, "the configuration", file)
  if (raw.caller === undefined) throw new ConfigProblem(`${file} is not a Desk configuration: it has no caller`)
  const caller = text(raw.caller, "caller", file)
  const repos = strings(raw.repos ?? [], "repos", file).map((p) => resolve(here, p))
  const roots = strings(raw.roots ?? [], "roots", file).map((p) => resolve(here, p))
  const programRepos = programSources(raw.program_repos, here, file)
  const libraryPath = raw.library_sources === undefined ? null : text(raw.library_sources, "library_sources", file)
  if (libraryPath !== null && !libraryPath.trim()) throw new ConfigProblem(`${file}: library_sources needs a binding file path`)
  const librarySources = libraryPath === null ? null : resolve(here, libraryPath)
  const privateNotesFile = raw.private_notes_file === undefined ? null : text(raw.private_notes_file, "private_notes_file", file)
  if (privateNotesFile !== null && (!isAbsolute(privateNotesFile) || !privateNotesFile.trim()))
    throw new ConfigProblem(`${file}: private_notes_file needs an absolute binding file path`)
  if (!repos.length && !roots.length && !programRepos.length && librarySources === null && privateNotesFile === null) throw new ConfigProblem(`${file} names no repository and no root`)
  const fetchSeconds = raw.fetch_seconds === undefined ? FETCH_SECONDS : raw.fetch_seconds
  if (typeof fetchSeconds !== "number" || !Number.isInteger(fetchSeconds) || fetchSeconds < 0) throw new ConfigProblem(`${file}: fetch_seconds is not a whole number of seconds`)
  const readOrigins = exactOrigins(raw.read_origins, "read_origins", file)
  const libraryOrigins = exactOrigins(raw.library_origins, "library_origins", file)
  let t3: T3Config | null = null
  if (raw.t3 !== undefined) {
    const table = raw.t3 as Record<string, unknown>
    if (typeof table !== "object" || table === null) throw new ConfigProblem(`${file}: [t3] is not a table`)
    unknownKeys(table, T3_KEYS, "[t3]", file)
    if (table.command === undefined || table.url === undefined) throw new ConfigProblem(`${file}: a [t3] table needs both command and url`)
    t3 = {
      command: resolve(here, text(table.command, "t3.command", file)),
      url: text(table.url, "t3.url", file),
      sessionMessage: table.session_message === undefined ? SESSION_MESSAGE : text(table.session_message, "t3.session_message", file),
    }
  }
  let notify: Config["notify"] = null
  if (raw.notify !== undefined) {
    const table = raw.notify as Record<string, unknown>
    unknownKeys(table, NOTIFY_KEYS, "[notify]", file)
    const command = strings(table.command ?? [], "notify.command", file)
    if (!command.length) throw new ConfigProblem(`${file}: [notify] command names no program`)
    if (command[0]!.startsWith("~/")) command[0] = resolve(here, command[0]!)
    notify = { command }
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
    url: raw.url === undefined ? null : text(raw.url, "url", file),
    gh: raw.gh === undefined ? "gh" : text(raw.gh, "gh", file),
    listen: raw.listen === undefined ? [{ hostname: "127.0.0.1", port: DEFAULT_PORT }] : strings(raw.listen, "listen", file).map((s) => socket(s, file)),
    hosts: raw.hosts === undefined ? ["localhost", "127.0.0.1", "[::1]"] : strings(raw.hosts, "hosts", file),
    readOrigins,
    librarySources,
    libraryOrigins,
    privateNotesFile,
    t3,
    notify,
  }
}

/**
 * Whether `dir` is the root of a Git checkout whose `HEAD` holds an
 * Atelier configuration. The checkout's files are not read.
 */
export function isRepository(dir: string): boolean {
  if (!existsSync(join(dir, ".git"))) return false
  const r = Bun.spawnSync(["git", "-C", dir, "cat-file", "-e", "HEAD:.atelier/config.toml"], { stdout: "ignore", stderr: "ignore" })
  return r.exitCode === 0
}

export interface Served {
  readonly name: string
  readonly dir: string
  /** Why it is not served: another repository has its name. */
  readonly error: string | null
}

/** Every repository served: those of `repos` in order, then each root's children by name. */
export function repositories(config: Config): Served[] {
  const dirs = [...config.repos]
  for (const root of config.roots) {
    let children: string[]
    try {
      children = readdirSync(root).map((c) => join(root, c)).sort()
    } catch {
      continue
    }
    dirs.push(...children.filter((d) => isDirectory(d) && isRepository(d)))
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
export function repository(config: Config, name: string): string | null {
  if (!name || /[/\\]/.test(name) || name === "." || name === "..") return null
  const listed = config.repos.find((d) => basename(d) === name)
  if (listed) return listed
  for (const root of config.roots) {
    const dir = join(root, name)
    if (isRepository(dir)) return dir
  }
  return null
}
