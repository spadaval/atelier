// `atelier snapshot --send`: one repository's snapshot, sent to the receiver
// that a file on this host names (atelier-u50w). The contract is ts/README.md,
// "Sending it".
//
// The file's headers can open far more than the one route, so they go to the
// address beside them and nowhere else, and no message here quotes the file, the
// receiver's answer or an error's own text.
import { Effect } from "effect"
import { type Env, type RepositorySnapshot, SLUG, snapshot } from "@atelier/core"
import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, realpathSync } from "node:fs"
import { request as http } from "node:http"
import { request as https } from "node:https"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

/** The most bytes the contract lets a snapshot have, and the most of an answer that is read. */
export const SEND_MAX = 64 * 1024
/** How long the whole request may take, in milliseconds. */
const WAIT = 30_000

/** The snapshot was not delivered. One line, which holds nothing of the file or the answer. */
export class SendFailure extends Error {}

export interface Receiver {
  /** The file that names it, which messages give in place of the address. */
  readonly file: string
  /** The address a slug is joined to, with no slash at its end. */
  readonly base: string
  readonly headers: Readonly<Record<string, string>>
}

export const receiverFile = (env: Env): string => env.ATELIER_SNAPSHOT_RECEIVER_FILE || join(env.HOME || homedir(), ".config/atelier/snapshot-receiver.toml")

/** An error's code, since its message may quote what was sent. */
const codeOf = (e: unknown) => {
  const code = (e as { code?: unknown } | null)?.code
  return typeof code === "string" && /^\w+$/.test(code) ? code : "unknown error"
}

/** What the request itself sets, or what would change how it is framed. */
const OWN = new Set(["host", "content-type", "content-length", "transfer-encoding", "connection", "keep-alive", "expect", "upgrade", "te", "trailer"])

/** The text of `file`, which must be outside every repository and closed to other users. */
function privateText(file: string): string {
  let fd: number
  try {
    // O_NONBLOCK, or a named pipe in its place would hold the sender up.
    fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK)
  } catch (e) {
    throw new SendFailure(codeOf(e) === "ENOENT" ? `there is no file ${file} to name a receiver, so nothing was sent` : `${file}, which names the receiver, cannot be read: ${codeOf(e)}`)
  }
  try {
    const found = fstatSync(fd)
    if (!found.isFile()) throw new SendFailure(`${file}, which names the receiver, is not a regular file`)
    if (found.mode & 0o066) throw new SendFailure(`others can read or write ${file}, so what it holds may be known: replace its credential, then \`chmod 600\` it`)
    for (let at = dirname(realpathSync(file)); ; at = dirname(at)) {
      if (existsSync(join(at, ".git"))) throw new SendFailure(`${file} is inside a Git repository, where its credential could be committed: move it out`)
      if (dirname(at) === at) break
    }
    return readFileSync(fd, "utf8")
  } finally {
    closeSync(fd)
  }
}

/** The receiver `file` names. It throws SendFailure where the file is not one to send by. */
export function readReceiver(file: string): Receiver {
  const text = privateText(file)
  const wrong = (why: string) => new SendFailure(`${file} does not name a receiver: ${why}`)
  let raw: Record<string, unknown>
  try {
    raw = Bun.TOML.parse(text) as Record<string, unknown>
  } catch {
    throw wrong("it is not TOML")
  }
  if (Object.keys(raw).some((k) => k !== "url" && k !== "headers")) throw wrong("it holds something other than `url` and `[headers]`")

  const given = raw.url
  const url = typeof given === "string" && URL.canParse(given) ? new URL(given) : null
  if (!url || !["https:", "http:"].includes(url.protocol)) throw wrong("its `url` is not an https address")
  // Compared with what the parser makes of it, so no `..`, backslash, tab or odd spelling of a host is sent anywhere but where it seems to say.
  // Port 0 the parser keeps, and the runtime then connects to 443 or 80 in its place.
  if (url.username || url.password || url.port === "0" || /[?#]/.test(given as string) || url.pathname.includes("//") || (given !== url.href && `${given}/` !== url.href))
    throw wrong("its `url` must be written plainly, such as https://receiver.example/snapshots, with no user, query, fragment, default port, port 0 or empty path segment")
  // Addresses alone: a name, `localhost` too, is whatever the host's resolver says.
  if (url.protocol === "http:" && !/^(?:127\.\d+\.\d+\.\d+|\[::1\])$/.test(url.hostname)) throw wrong("its `url` is plain http to a host that is not 127.0.0.0/8 or [::1], which would show the credential to the network")

  const table = raw.headers ?? {}
  if (typeof table !== "object" || table === null || Array.isArray(table)) throw wrong("its `headers` is not a table")
  const headers = Object.entries(table as Record<string, unknown>)
  const names = new Set<string>()
  for (const [i, [name, value]] of headers.entries()) {
    const nth = `header ${i + 1} of its \`[headers]\``
    if (!/^[\w!#$%&'*+.^`|~-]+$/.test(name)) throw wrong(`${nth} has a name that HTTP does not allow`)
    if (OWN.has(name.toLowerCase()) || names.has(name.toLowerCase())) throw wrong(`${nth} is one the request sets itself, or is there twice`)
    if (typeof value !== "string" || !/^[!-~](?:[ -~]*[!-~])?$/.test(value)) throw wrong(`${nth} has a value that is not a string of plain ASCII with no space at its ends`)
    names.add(name.toLowerCase())
  }
  return { file, base: url.href.replace(/\/$/, ""), headers: Object.fromEntries(headers) as Record<string, string> }
}

/**
 * One PUT, by `node:http` and not by `fetch`, as card.ts says: Bun's `fetch`
 * uses the proxy the environment names and follows redirects. It gives the
 * status, and the body of a 200 alone.
 */
function put(url: string, headers: Receiver["headers"], body: Buffer, wait: number): Promise<{ readonly status: number; readonly text: string }> {
  return new Promise((done, failed) => {
    const cut = (code: string) => failed(Object.assign(new Error(code), { code }))
    const options = {
      method: "PUT",
      headers: { ...headers, "content-type": "application/json", "content-length": body.length },
      agent: false as const,
      // Said here, or NODE_TLS_REJECT_UNAUTHORIZED=0 in the environment would turn it off.
      rejectUnauthorized: true,
    }
    const r = (url.startsWith("https:") ? https : http)(url, options, (answer) => {
      const status = answer.statusCode ?? 0
      const parts: Buffer[] = []
      let size = 0
      const settle = () => {
        clearTimeout(timer)
        done({ status, text: Buffer.concat(parts).toString("utf8") })
      }
      answer.on("error", (e) => (clearTimeout(timer), failed(e)))
      if (status !== 200) {
        settle()
        r.destroy()
        return
      }
      answer.on("data", (part: Buffer) => {
        size += part.length
        if (size <= SEND_MAX) return parts.push(part)
        clearTimeout(timer)
        cut("ANSWER_TOO_LONG")
        r.destroy()
      })
      answer.on("end", settle)
      answer.on("aborted", () => (clearTimeout(timer), cut("ECONNRESET")))
    })
    // Of the whole exchange, so an answer that comes a byte at a time ends too.
    const timer = setTimeout(() => {
      cut("NO_ANSWER_IN_TIME")
      r.destroy()
    }, wait)
    r.on("error", (e) => (clearTimeout(timer), failed(e)))
    r.end(body)
  })
}

/** Sends `s` to `receiver` once. It throws SendFailure unless the receiver says it took this slug at this revision. */
export async function deliver(receiver: Receiver, s: RepositorySnapshot, wait = WAIT): Promise<void> {
  // The scrub or the length cap can have changed it, and it would then name another snapshot, or another path.
  if (!SLUG.test(s.slug)) throw new SendFailure("the slug in the snapshot is not a slug, because it was too long or looked private, so nothing was sent")
  const body = Buffer.from(JSON.stringify(s))
  if (body.length > SEND_MAX) throw new SendFailure(`the snapshot is ${body.length} bytes and a receiver takes ${SEND_MAX}, so nothing was sent`)
  const who = `the receiver that ${receiver.file} names`
  const { status, text } = await put(`${receiver.base}/${s.slug}`, receiver.headers, body, wait).catch((e) => {
    throw new SendFailure(`${who} did not take the snapshot: ${codeOf(e)}`)
  })
  if (status >= 300 && status < 400) throw new SendFailure(`${who} answered with a redirect (${status}), which is not followed: it may not have accepted the credential`)
  if (status !== 200) throw new SendFailure(`${who} refused the snapshot with status ${status}`)
  let said: Record<string, unknown> | null = null
  try {
    said = JSON.parse(text)
  } catch {}
  if (typeof said?.slug !== "string" || typeof said.revision !== "string" || typeof said.received_at !== "string") throw new SendFailure(`${who} answered 200 with no acknowledgement, as a sign-in page does`)
  if (said.slug !== s.slug || said.revision !== s.revision) throw new SendFailure(`${who} acknowledged another slug or revision than the one sent`)
}

/** Reads the repository at `dir` and sends its snapshot. The host's file is read first, so a host that has none does no work. */
export const sendSnapshot = (dir: string, env: Env, wait?: number) =>
  Effect.gen(function* () {
    const failure = (e: unknown) => (e instanceof SendFailure ? e : new SendFailure(`the snapshot was not sent: ${codeOf(e)}`))
    const receiver = yield* Effect.try({ try: () => readReceiver(receiverFile(env)), catch: failure })
    const s = yield* snapshot(dir, { env })
    yield* Effect.tryPromise({ try: () => deliver(receiver, s, wait), catch: failure })
    return { slug: s.slug, revision: s.revision }
  })
