// `atelier card`: follow-up cards, which `atelier-server` keeps and T3 Code's
// sidebar shows. A client of the server's cards API alone
// (docs/architecture/server.md, "The cards API"), so it runs in any
// directory and reads no record. Its flags, origin key and card text are
// those of Life on Rails' `lor card`, which it replaces, so agents change one
// word (.atelier/missions/atelier-5t88/architecture.md, "The CLI").
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { request } from "node:http"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { isDeepStrictEqual, parseArgs } from "node:util"

export const CARD_HELP = `atelier card: follow-up cards, what still needs the human once a thread is finished.
T3 Code's sidebar shows them, and carries a reply back to the card's thread.

  card add --kind decide|look|warning --subject "<one line>"
           [--body "<text>" | --body-file <path> | -] [--link "Label=url"]...
           [--project <name>] [--root <dir>] [--key <origin key>] [--no-thread] [--thread <id>]
                                 leave a card; the same command run twice makes one card
  card list [--all] [--replied]  the open cards; --all adds the settled ones, and --replied shows
                                 instead every card with a reply, open or settled
  card show <id>                 one card, with its body, links and reply
  card settle <id>               it needs the human no longer
  card reopen <id>               it does again
  card export                    every card with every stored value, as JSON Lines
  card import <file>             store the cards of an export file: all of them or, where one
                                 conflicts with a stored card, none; again, it changes nothing
  card import --verify <file>    change nothing, and name each card that is missing here, differs,
                                 or is not in the file; exits 1 if there is any

Each takes --json, which prints the server's answer (for --verify, the comparison; an export is
the same either way). None needs a repository.

For add:
  -              read the body from standard input, as --body - does
  --project      the project's name (default: the name of the card's root)
  --root         the project's directory (default: the Git checkout this runs in, and in a linked
                 worktree the main one); outside Git, give --project or --root
  --key          what makes a repeat the same card (default: the thread, kind, subject and body)
  --no-thread    a reply starts a new thread, in place of reaching this one
  --thread       the T3 thread that leaves the card (default: T3CODE_THREAD_ID); add needs one, also
                 with --no-thread, and the other commands ignore it

ATELIER_SERVER_URL         the server (default: http://127.0.0.1:3780); its host must be loopback
ATELIER_CARDS_TOKEN_FILE   the server's token (default: ~/.config/atelier-server/cards-token)

Exit status: 0 done, 1 the server refused or could not be asked, or --verify found a difference,
2 a command that does not read.`

/** A command line that asks for nothing this command does. */
export class CardUsage extends Error {}
/** The server refused, or could not be asked. One line, which never holds the token. */
export class CardFailure extends Error {}

type Env = Readonly<Record<string, string | undefined>>

export interface CardDeps {
  /** What a lone `-` reads the body from. */
  readonly stdin?: (() => Promise<string>) | undefined
  /** How long to wait for the server, in milliseconds. */
  readonly wait?: number | undefined
}

/** A card as the API gives it: what the text shows of one. */
interface Card {
  readonly id: string
  readonly kind: string
  readonly subject: string
  readonly body: string
  readonly links: readonly { readonly label: string; readonly url: string }[]
  readonly project: { readonly name: string }
  readonly state: string
  readonly snoozed_until: string | null
  readonly reply: { readonly text: string | null; readonly delivered_at: string | null } | null
}

const text = { type: "string" } as const
const flag = { type: "boolean" } as const
const COMMON = { json: flag, thread: text, help: { ...flag, short: "h" } } as const
/** Each subcommand's flags. */
const FLAGS = {
  add: { ...COMMON, kind: text, subject: text, body: text, "body-file": text, link: { ...text, multiple: true }, project: text, root: text, key: text, "no-thread": flag },
  list: { ...COMMON, all: flag, replied: flag },
  show: COMMON,
  settle: COMMON,
  reopen: COMMON,
  export: COMMON,
  import: { ...COMMON, verify: flag },
} as const

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** Why a file or a connection failed: its code where it has one, since a message may quote what was sent. */
const causeOf = (e: unknown) => (e as { code?: string }).code ?? "unknown error"

/** The arguments of one subcommand, with `--name value` read as one whatever the value starts with, such as a body that is a list. */
function parse<const O extends Record<string, { readonly type: "string" | "boolean"; readonly multiple?: boolean; readonly short?: string }>>(argv: readonly string[], options: O) {
  const args: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg.startsWith("--") && options[arg.slice(2)]?.type === "string") {
      if (++i === argv.length) throw new CardUsage(`${arg} needs a value`)
      args.push(`${arg}=${argv[i]}`)
    } else args.push(arg)
  }
  try {
    return parseArgs({ args, allowPositionals: true, options })
  } catch (e) {
    throw new CardUsage(`${messageOf(e)}\n\n${CARD_HELP}`)
  }
}

/** Where the server is, and its token's file. A host that is not loopback is refused, so the token never leaves the machine. */
export function serverOf(env: Env): { readonly origin: string; readonly tokenFile: string } {
  const given = env.ATELIER_SERVER_URL || "http://127.0.0.1:3780"
  const url = URL.canParse(given) ? new URL(given) : null
  if (url?.protocol !== "http:" || url.pathname !== "/" || url.search || url.hash || url.username || url.password)
    throw new CardFailure("ATELIER_SERVER_URL must be an address such as http://127.0.0.1:3780, with nothing after the port")
  if (!/^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(url.hostname)) throw new CardFailure(`ATELIER_SERVER_URL names the host ${url.hostname}, which is not loopback, so the token is not sent there`)
  return { origin: url.origin, tokenFile: env.ATELIER_CARDS_TOKEN_FILE || join(env.HOME || homedir(), ".config/atelier-server/cards-token") }
}

function readToken(file: string): string {
  let held: string
  try {
    held = readFileSync(file, "utf8")
  } catch (e) {
    if (causeOf(e) === "ENOENT") throw new CardFailure(`there is no token file ${file}: atelier-server makes it when it starts`)
    throw new CardFailure(`the token file ${file} cannot be read: ${causeOf(e)}`)
  }
  if (!/^[0-9a-f]{64}$/i.test(held)) throw new CardFailure(`the token file ${file} does not hold a token, which is 64 hex digits and nothing else`)
  return held
}

interface Sent {
  readonly type: string
  readonly bytes: Buffer
}
interface Answer {
  readonly status: number
  readonly type: string | undefined
  readonly text: string
}

/**
 * One request, by `node:http` and not by `fetch`: Bun's `fetch` sends a
 * loopback request, its token included, to the proxy that `HTTP_PROXY` names,
 * and follows a redirect to any host.
 */
function send(url: string, token: string, body: Sent | undefined, wait: number): Promise<Answer> {
  return new Promise((done, failed) => {
    const headers = { authorization: `Bearer ${token}`, ...(body && { "content-type": body.type, "content-length": body.bytes.length }) }
    const r = request(url, { method: body ? "POST" : "GET", headers, agent: false }, (answer) => {
      const parts: Buffer[] = []
      answer.on("data", (part: Buffer) => parts.push(part))
      answer.on("end", () => finish(() => done({ status: answer.statusCode ?? 0, type: answer.headers["content-type"], text: Buffer.concat(parts).toString("utf8") })))
      answer.on("error", (e) => finish(() => failed(e)))
      answer.on("aborted", () => finish(() => failed(Object.assign(new Error("cut off"), { code: "ECONNRESET" }))))
    })
    const finish = (settle: () => void) => {
      clearTimeout(timer)
      settle()
    }
    const timer = setTimeout(() => {
      failed(Object.assign(new Error("no answer"), { code: `nothing within ${wait / 1000} seconds` }))
      r.destroy()
    }, wait)
    r.on("error", (e) => finish(() => failed(e)))
    r.end(body?.bytes)
  })
}

const JSON_LINES = "application/x-ndjson"

/** Asks the server, and gives what `read` makes of an answer that accepted the request. `read` gives null for one that is not this server's. */
async function askFor<T>(env: Env, deps: CardDeps, path: string, body: Sent | undefined, read: (answer: Answer, data: unknown) => T | null): Promise<T> {
  const { origin, tokenFile } = serverOf(env)
  const token = readToken(tokenFile)
  const answer = await send(`${origin}/api/v1/cards${path}`, token, body, deps.wait ?? 30_000).catch((e) => {
    throw new CardFailure(`atelier-server does not answer at ${origin} (${causeOf(e)})`)
  })
  let data: unknown
  try {
    data = JSON.parse(answer.text)
  } catch {
    data = null
  }
  const accepted = answer.status === 200 ? read(answer, data) : null
  if (accepted !== null) return accepted
  const { code, message } = (data as { error?: { code?: unknown; message?: unknown } } | null)?.error ?? {}
  if (typeof code !== "string" || typeof message !== "string") throw new CardFailure(`what answers at ${origin} is not an atelier-server that keeps cards (status ${answer.status})`)
  if (code === "unauthorized") throw new CardFailure(`atelier-server at ${origin} refused the token in ${tokenFile}: it uses the one the file held when it started`)
  throw new CardFailure(`atelier-server refused: ${message.replace(/\s+/g, " ")} (${code})`)
}

const holding = (key: string) => (_: Answer, data: unknown) => (typeof data === "object" && data !== null && key in data ? data : null)

/** The JSON answer to a request, which holds `key`. */
const ask = (env: Env, deps: CardDeps, key: "card" | "cards", path: string, body?: unknown): Promise<unknown> =>
  askFor(env, deps, path, body === undefined ? undefined : { type: "application/json", bytes: Buffer.from(JSON.stringify(body)) }, holding(key))

/** Every stored card, as the lines of an export file. */
const exported = (env: Env, deps: CardDeps): Promise<string> => askFor(env, deps, "/export", undefined, (answer) => (answer.type?.startsWith(JSON_LINES) ? answer.text : null))

type Row = Readonly<Record<string, unknown>> & { readonly id: string }

/** The rows of an export file, whose lines are parsed as the server parses them. */
function rowsOf(file: Buffer, name: string): Row[] {
  const utf8 = new TextDecoder("utf-8", { fatal: true })
  const rows: Row[] = []
  for (let start = 0, end; start < file.length; start = end + 1) {
    const newline = file.indexOf(10, start)
    end = newline < 0 ? file.length : newline
    let row: unknown
    try {
      row = JSON.parse(utf8.decode(file.subarray(start, end)))
    } catch {
      row = null
    }
    if (typeof (row as Row | null)?.id !== "string") throw new CardFailure(`line ${rows.length + 1} of ${name} is not a card: it must be a JSON object with an id`)
    rows.push(row as Row)
  }
  return rows
}

interface Comparison {
  /** How many cards the file and the server hold alike. */
  readonly same: number
  readonly missing: readonly string[]
  readonly differs: readonly { readonly id: string; readonly columns: readonly string[] }[]
  /** Stored, and not in the file. */
  readonly extra: readonly string[]
}

/** Compares an export file with what the server holds, by each row's JSON values. */
function compare(file: readonly Row[], held: readonly Row[]): Comparison {
  const stored = new Map(held.map((r) => [r.id, r]))
  const missing = new Set<string>()
  const differs = new Map<string, string[]>()
  for (const row of file) {
    const other = stored.get(row.id)
    if (!other) {
      missing.add(row.id)
      continue
    }
    // Own keys alone: a row can have one named `__proto__`, which on the other row would read as Object.prototype.
    const same = (c: string) => Object.hasOwn(row, c) && Object.hasOwn(other, c) && isDeepStrictEqual(row[c], other[c])
    const columns = [...new Set([...Object.keys(row), ...Object.keys(other)])].filter((c) => !same(c))
    if (columns.length) differs.set(row.id, columns)
  }
  const given = new Set(file.map((r) => r.id))
  return {
    same: given.size - missing.size - differs.size,
    missing: [...missing],
    differs: [...differs].map(([id, columns]) => ({ id, columns })),
    extra: held.filter((r) => !given.has(r.id)).map((r) => r.id),
  }
}

const cardsOf = (n: number) => `${n} card${n === 1 ? "" : "s"}`

function comparison(c: Comparison, name: string): string {
  const found = [...c.missing.map((id) => `- missing here: ${id}`), ...c.differs.map((d) => `- differs: ${d.id} (${d.columns.join(", ")})`), ...c.extra.map((id) => `- not in the file: ${id}`)]
  if (!found.length) return `The server holds exactly the ${cardsOf(c.same)} of ${name}.`
  return [`The server does not hold exactly the cards of ${name}; ${cardsOf(c.same)} ${c.same === 1 ? "is" : "are"} the same:`, ...found].join("\n")
}

/** `card import`: what it prints, and its exit status. */
async function importFile(file: string, verify: boolean, json: boolean, env: Env, deps: CardDeps): Promise<Printed> {
  let bytes: Buffer
  try {
    bytes = readFileSync(file)
  } catch (e) {
    throw new CardUsage(`${file} cannot be read: ${causeOf(e)}`)
  }
  if (verify) {
    const c = compare(rowsOf(bytes, file), rowsOf(Buffer.from(await exported(env, deps)), "the server's export"))
    return { out: json ? JSON.stringify(c, null, 2) : comparison(c, file), code: c.missing.length + c.differs.length + c.extra.length ? 1 : 0 }
  }
  const count = (await askFor(env, deps, "/import", { type: JSON_LINES, bytes }, holding("imported"))) as { imported: number; present: number }
  return { out: json ? JSON.stringify(count, null, 2) : `Imported ${cardsOf(count.imported)}. ${count.present} of the file's ${count.present === 1 ? "was" : "were"} there already.`, code: 0 }
}

/** The project's checkout, or null outside Git. In a linked worktree, where most T3 threads run, it is the main one, by whose path T3 knows the project. */
function checkoutOf(cwd: string): string | null {
  let r
  try {
    r = Bun.spawnSync(["git", "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-dir", "--git-common-dir"], { cwd, stdout: "pipe", stderr: "ignore" })
  } catch (e) {
    // Without Git on the PATH there is no checkout to find, and a card needs none.
    if (causeOf(e) === "ENOENT") return null
    throw e
  }
  if (r.exitCode !== 0) return null
  const [top, own, common] = r.stdout.toString().trimEnd().split("\n") as [string, string, string]
  return own !== common && basename(common) === ".git" ? dirname(common) : top
}

async function bodyOf(rest: readonly string[], body: string | undefined, file: string | undefined, stdin: CardDeps["stdin"]): Promise<string> {
  const piped = body === "-" || rest.length > 0
  if (rest.length > 1 || (rest.length === 1 && rest[0] !== "-")) throw new CardUsage(`card add takes no text of its own (got "${rest.join(" ")}"): use --body "<text>"`)
  if ([piped, body !== undefined && body !== "-", file !== undefined].filter(Boolean).length > 1) throw new CardUsage("card add takes one of --body, --body-file and -")
  if (piped) {
    if (!stdin && process.stdin.isTTY) throw new CardUsage("- reads the body from standard input, which is a terminal here: pipe the text in")
    const read = (await (stdin ?? (() => Bun.stdin.text()))()).trim()
    if (!read) throw new CardUsage("- reads the body from standard input, which was empty")
    return read
  }
  if (file === undefined) return body ?? ""
  try {
    return readFileSync(file, "utf8")
  } catch (e) {
    throw new CardUsage(`--body-file ${file} cannot be read: ${causeOf(e)}`)
  }
}

const link = (given: string) => {
  const at = given.indexOf("=")
  if (at < 1 || at === given.length - 1) throw new CardUsage('--link takes "Label=url", such as "Draft=https://example.com/draft"')
  return { label: given.slice(0, at), url: given.slice(at + 1) }
}

/** The new card that `card add`'s arguments describe, as the API takes it. */
async function newCard(argv: readonly string[], env: Env, stdin: CardDeps["stdin"]) {
  const { values, positionals } = parse(argv, FLAGS.add)
  // Not core's `identity`, which falls back to other harnesses' sessions: a reply can be delivered only to a T3 thread.
  const writer = (values.thread ?? env.T3CODE_THREAD_ID)?.trim()
  if (!writer) throw new CardUsage("card add needs the T3 thread that leaves the card: run it in one, or give --thread <id>")
  const kind = values.kind
  if (!kind) throw new CardUsage("card add needs --kind decide, look or warning")
  const subject = values.subject?.trim()
  if (!subject) throw new CardUsage('card add needs --subject "<one line>"')
  const body = await bodyOf(positionals, values.body, values["body-file"], stdin)
  const checkout = checkoutOf(process.cwd())
  const root = values.root === undefined ? checkout : resolve(values.root)
  const name = values.project ?? (root === null ? undefined : basename(root))
  if (name === undefined) throw new CardUsage("card add needs --project <name>: there is no Git checkout here to name the project by")
  const t3_environment_id = env.T3CODE_ENVIRONMENT_ID || undefined
  return {
    kind,
    subject,
    body,
    links: (values.link ?? []).map(link),
    project: {
      name,
      root: root ?? undefined,
      t3_environment_id,
      // T3 sets it for the thread's own project, so it does not go with another root.
      t3_project_id: (root !== null && root === checkout && env.T3CODE_PROJECT_ID) || undefined,
    },
    thread: values["no-thread"] ? undefined : { id: writer, t3_environment_id },
    origin_key: values.key ?? `agent:${writer}:${createHash("sha256").update(JSON.stringify([kind, subject, body])).digest("hex").slice(0, 16)}`,
    source: "agent",
    created_by: writer,
  }
}

function line(c: Card): string {
  const snoozed = c.snoozed_until !== null && new Date(c.snoozed_until) > new Date() ? `, snoozed until ${c.snoozed_until}` : ""
  const reply = c.reply ? `\n  - Reply (${c.reply.delivered_at === null ? "not delivered" : "delivered"}): ${(c.reply.text ?? "").trim().replaceAll("\n", "\n    ")}` : ""
  return `- **${c.kind}** ${c.subject} (${c.project.name}, ${c.state}${snoozed}; ${c.id})${reply}`
}

const whole = (c: Card) => [`# ${c.subject}`, line(c), c.body.trim(), c.links.map((l) => `- ${l.label}: ${l.url}`).join("\n")].filter(Boolean).join("\n\n")

/** The index, from `from` on, of the first argument that is neither one of `atelier`'s global options nor its value. */
function afterOptions(argv: readonly string[], from: number): number {
  let at = from
  while (at < argv.length && /^(?:--json|-h|--help|--(?:thread|repo|at)(?:=.*)?)$/s.test(argv[at]!)) at += /^--(?:thread|repo|at)$/.test(argv[at]!) ? 2 : 1
  return at
}

/** Whether these arguments of `atelier` are for this command, which reads its own flags. */
export const isCard = (argv: readonly string[]) => argv[afterOptions(argv, 0)] === "card" || (argv[0] === "help" && argv[1] === "card")

export interface Printed {
  readonly out: string
  readonly code: number
}

/** Runs `atelier card`, and gives what it prints and its exit status. It throws CardUsage or CardFailure. */
export async function runCard(argv: readonly string[], env: Env, deps: CardDeps = {}): Promise<Printed> {
  if (argv[0] === "help") return { out: CARD_HELP, code: 0 }
  const named = afterOptions(argv, 0)
  const at = afterOptions(argv, named + 1)
  const command = argv[at]
  // An option before the subcommand is read with those after it.
  const rest = argv.filter((_, i) => i !== named && i !== at)
  if (argv.slice(0, at).some((a) => a === "--help" || a === "-h")) return { out: CARD_HELP, code: 0 }
  if (command === undefined || !Object.hasOwn(FLAGS, command)) throw new CardUsage(`${command === undefined ? "card needs a subcommand" : `\`card ${command}\` is not a command`}\n\n${CARD_HELP}`)
  const { values, positionals } = parse(rest, FLAGS[command as keyof typeof FLAGS] as typeof FLAGS.add & typeof FLAGS.list & typeof FLAGS.import)
  if (values.help) return { out: CARD_HELP, code: 0 }
  const print = (answer: unknown, words: () => string): Printed => ({ out: values.json ? JSON.stringify(answer, null, 2) : words(), code: 0 })
  if (command === "add") {
    const answer = (await ask(env, deps, "card", "", await newCard(rest, env, deps.stdin))) as { card: Card; created: boolean }
    return print(answer, () => `${answer.created ? "Left this card" : "This card was there already, so none was made"}:\n${line(answer.card)}`)
  }
  if (command === "list") {
    if (positionals.length) throw new CardUsage(`card list takes no text (got "${positionals.join(" ")}")`)
    // A delivered reply settles its card, so asking for replies includes the settled ones.
    const query = [...(values.all || values.replied ? ["state=all"] : []), ...(values.replied ? ["replied=1"] : [])].join("&")
    const answer = (await ask(env, deps, "cards", query && `?${query}`)) as { cards: readonly Card[] }
    return print(answer, () => answer.cards.map(line).join("\n") || "No cards.")
  }
  if (command === "export") {
    if (positionals.length) throw new CardUsage(`card export takes no text (got "${positionals.join(" ")}"): it writes to standard output`)
    // Whoever prints this ends it with a newline, as the last row ends.
    return { out: (await exported(env, deps)).replace(/\n$/, ""), code: 0 }
  }
  if (command === "import") {
    const [file, ...more] = positionals
    if (!file || more.length) throw new CardUsage("card import takes one file, which `atelier card export` or Life on Rails' export wrote")
    return importFile(file, values.verify ?? false, values.json ?? false, env, deps)
  }
  const [id, ...more] = positionals
  if (!id || more.length) throw new CardUsage(`card ${command} takes one card's id, which \`atelier card list\` gives`)
  const path = `/${encodeURIComponent(id)}`
  const answer = (await (command === "show" ? ask(env, deps, "card", path) : ask(env, deps, "card", `${path}/state`, { state: command === "settle" ? "settled" : "open" }))) as { card: Card }
  return print(answer, () => (command === "show" ? whole(answer.card) : line(answer.card)))
}
