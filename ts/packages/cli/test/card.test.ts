// `atelier card` as an agent runs it: the built executable, against an
// atelier-server started from source on a port the system assigns, with a
// data directory and token file of its own. Its defaults name the live server
// of the host, so `card` always sets both variables, and a HOME of its own.
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test"
import { Effect } from "effect"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { serverOf } from "../src/card.ts"
import { run } from "../src/main.ts"

const ts = join(import.meta.dir, "../../..")
const THREAD = "thread:kiln"
const PATH = [dirname(Bun.which("git")!), "/usr/bin", "/bin"].join(":")
const DECIDE = ["add", "--kind", "decide", "--subject", "Ship it?", "--body", "I would."]
const keyOf = (writer: string, ...content: [string, string, string]) => `agent:${writer}:${createHash("sha256").update(JSON.stringify(content)).digest("hex").slice(0, 16)}`

// Some tests run the executable twenty times.
setDefaultTimeout(30_000)

const cleanup: (() => unknown)[] = []
afterEach(async () => {
  for (const c of cleanup.splice(0).reverse()) await c()
})

/** Each test's own: a directory outside Git with the built executable, and the server's address and token file. One build for all would outlive a run with --bail, as controls.ts makes, which skips afterAll. */
let dir = ""
let url = ""
let tokenFile = ""

beforeEach(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "atelier-card-")))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  const build = Bun.spawnSync([process.execPath, join(ts, "scripts/build.ts"), "atelier", "--outdir", join(dir, "bin")], { stdout: "pipe", stderr: "pipe" })
  if (build.exitCode !== 0) throw new Error(`the build failed: ${build.stderr.toString()}`)
  const config = join(dir, "config.toml")
  const [clones, state, data] = ["clones", "state", "data"].map((n) => JSON.stringify(join(dir, n)))
  writeFileSync(config, `caller = "ada"\nroots = [${clones}]\nfetch_seconds = 0\nstate = ${state}\ndata = ${data}\nlisten = ["127.0.0.1:0"]\n`)
  const child = Bun.spawn([process.execPath, join(ts, "packages/server/src/main.ts"), "--config", config], { env: { PATH, HOME: dir }, stdout: "ignore", stderr: "pipe" })
  cleanup.push(async () => {
    child.kill("SIGKILL")
    await child.exited
  })
  let log = ""
  for await (const part of child.stderr) {
    log += new TextDecoder().decode(part)
    if (/serving on \S+\n/.test(log)) break
  }
  url = /serving on (\S+)\n/.exec(log)![1]!
  tokenFile = join(dir, "cards-token")
})

interface Asked {
  readonly cwd?: string
  readonly env?: Record<string, string>
  readonly stdin?: string
}

/** Runs the built `atelier` in a T3 thread, unless `env` says otherwise. No output may hold the token. */
async function atelier(args: readonly string[], { cwd = dir, env = {}, stdin }: Asked = {}) {
  const child = Bun.spawn([join(dir, "bin/atelier"), ...args], {
    cwd,
    env: { PATH, HOME: dir, T3CODE_THREAD_ID: THREAD, ATELIER_SERVER_URL: url, ATELIER_CARDS_TOKEN_FILE: tokenFile, ...env },
    stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
    stdout: "pipe",
    stderr: "pipe",
  })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  expect((out + err).includes(readFileSync(join(dir, "cards-token"), "utf8"))).toBe(false)
  return { out, err, code }
}
const card = (args: readonly string[], asked?: Asked) => atelier(["card", ...args], asked)

/** What a command that must succeed prints with --json. */
async function answer(args: readonly string[], asked?: Asked) {
  const r = await card([...args, "--json"], asked)
  expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" })
  return JSON.parse(r.out)
}
const add = async (args: readonly string[], asked?: Asked) => (await answer(["add", "--project", "kiln", ...args], asked)).card

/** A command that must fail with one plain line and nothing on standard output. */
async function failure(args: readonly string[], asked?: Asked): Promise<string> {
  const r = await card(args, asked)
  expect({ code: r.code, out: r.out, err: r.err }).toEqual({ code: 1, out: "", err: expect.stringMatching(/^[^\n]+\n$/) })
  return r.err.trimEnd()
}

/** A server that keeps what it is sent and answers with `reply`. */
function standIn(reply: () => Response | Promise<Response>) {
  const asked: { path: string; authorization: string | null }[] = []
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (r) => {
      asked.push({ path: new URL(r.url).pathname, authorization: r.headers.get("authorization") })
      return reply()
    },
  })
  cleanup.push(() => server.stop(true))
  return { url: `http://127.0.0.1:${server.port}`, asked }
}

/** Sends a card route what the CLI has no command for: the human's side. */
const post = async (path: string, body: object) =>
  expect((await fetch(`${url}/api/v1/cards/${path}`, { method: "POST", body: JSON.stringify(body), headers: { authorization: `Bearer ${readFileSync(tokenFile, "utf8")}` } })).status).toBe(200)

const git = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, stdout: "pipe", stderr: "pipe" })
  if (r.exitCode !== 0) throw new Error(r.stderr.toString())
}

describe("the commands, outside a Git checkout", () => {
  test("a card is added, listed, shown, settled and reopened, as text", async () => {
    const added = await card([...DECIDE, "--project", "kiln", "--link", "Draft=https://example.com/d?a=b", "--link", "Log=file:///log"])
    const id = /; ([0-9a-f-]{36})\)/.exec(added.out)![1]!
    const open = `- **decide** Ship it? (kiln, open; ${id})`
    expect(added).toEqual({ code: 0, err: "", out: `Left this card:\n${open}\n` })
    expect((await card([...DECIDE, "--project", "kiln"])).out).toBe(`This card was there already, so none was made:\n${open}\n`)
    expect(await card(["list"])).toEqual({ code: 0, err: "", out: `${open}\n` })
    expect((await card(["show", id])).out).toBe(`# Ship it?\n\n${open}\n\nI would.\n\n- Draft: https://example.com/d?a=b\n- Log: file:///log\n`)
    const settled = open.replace("open", "settled")
    expect(await card(["settle", id])).toEqual({ code: 0, err: "", out: `${settled}\n` })
    expect(await card(["list"])).toEqual({ code: 0, err: "", out: "No cards.\n" })
    expect((await card(["list", "--all"])).out).toBe(`${settled}\n`)
    expect((await card(["reopen", id])).out).toBe(`${open}\n`)
  })

  test("--json is the API's answer, wherever it stands", async () => {
    const made = await answer([...DECIDE, "--project", "kiln"])
    expect([Object.keys(made), made.created]).toEqual([["card", "created"], true])
    const direct = async (path: string) => (await fetch(`${url}/api/v1/cards${path}`, { headers: { authorization: `Bearer ${readFileSync(tokenFile, "utf8")}` } })).json()
    expect(await answer(["list"])).toEqual(await direct(""))
    expect(await answer(["show", made.card.id])).toEqual(await direct(`/${made.card.id}`))
    expect(JSON.parse((await atelier(["--json", "card", "list"])).out)).toEqual(await direct(""))
    expect(JSON.parse((await card(["--json", "list"])).out)).toEqual(await direct(""))
    expect((await answer(["settle", made.card.id])).card.state).toBe("settled")
    expect((await answer(["reopen", made.card.id])).card.state).toBe("open")
  })

  test("--replied lists each card with a reply, settled ones too, and shows the reply", async () => {
    const [a, b] = [await add([...DECIDE.slice(1)]), await add(["--kind", "look", "--subject", "Read it"])]
    await add(["--kind", "warning", "--subject", "Disk"])
    const reply_id = "1b4e28ba-2fa1-41d2-883f-0016d3cca427"
    await post(`${a.id}/reply`, { reply_id, text: "Yes.\nToday." })
    await post(`${a.id}/delivered`, { reply_id, thread_id: THREAD })
    await post(`${b.id}/reply`, { reply_id, text: "Done" })
    await post(`${b.id}/snooze`, { until: "2999-01-01T00:00:00Z" })
    expect((await card(["list", "--replied"])).out).toBe(
      `- **look** Read it (kiln, open, snoozed until 2999-01-01T00:00:00.000Z; ${b.id})\n  - Reply (not delivered): Done\n` +
        `- **decide** Ship it? (kiln, settled; ${a.id})\n  - Reply (delivered): Yes.\n    Today.\n`,
    )
    expect((await answer(["list"])).cards.length).toBe(2)
  })

  test("list, show, settle and reopen need no thread, and ignore --thread", async () => {
    const { id } = await add(DECIDE.slice(1))
    const env = { T3CODE_THREAD_ID: "" }
    for (const args of [["list"], ["show", id], ["settle", id], ["reopen", id], ["settle", id, "--thread", "thread:other"]]) expect((await card(args, { env })).code).toBe(0)
  })
})

describe("what add sends", () => {
  test("the same command makes one card, and --key sets the origin key", async () => {
    const first = await answer([...DECIDE, "--project", "kiln"])
    const again = await answer([...DECIDE, "--project", "kiln"])
    expect([first.created, again.created, again.card.id]).toEqual([true, false, first.card.id])
    expect(first.card.origin_key).toBe(keyOf(THREAD, "decide", "Ship it?", "I would."))
    const other = await add([...DECIDE.slice(1), "--body", "I would not."])
    expect(other.id).not.toBe(first.card.id)
    const keyed = await add([...DECIDE.slice(1), "--key", "release-7"])
    expect([keyed.origin_key, keyed.id === first.card.id]).toEqual(["release-7", false])
    expect((await add(["--kind", "look", "--subject", "Other", "--key", "release-7"])).id).toBe(keyed.id)
  })

  test("the writer is --thread, else T3CODE_THREAD_ID, and --no-thread leaves only the thread out", async () => {
    const seen = async (args: string[], env: Record<string, string> = {}) => {
      const c = await add([...DECIDE.slice(1), ...args], { env: { T3CODE_ENVIRONMENT_ID: "env-1", ...env } })
      return [c.created_by, c.origin_key, c.thread, c.project.t3_environment_id, c.source]
    }
    const key = (writer: string) => keyOf(writer, "decide", "Ship it?", "I would.")
    const thread = (id: string) => ({ id, t3_environment_id: "env-1", title: null })
    expect(await seen([])).toEqual([THREAD, key(THREAD), thread(THREAD), "env-1", "agent"])
    expect(await seen(["--thread", "thread:b"])).toEqual(["thread:b", key("thread:b"), thread("thread:b"), "env-1", "agent"])
    expect(await seen(["--thread", "thread:c"], { T3CODE_THREAD_ID: "" })).toEqual(["thread:c", key("thread:c"), thread("thread:c"), "env-1", "agent"])
    expect(await seen(["--thread", "thread:d", "--no-thread"])).toEqual(["thread:d", key("thread:d"), null, "env-1", "agent"])
    expect(await seen(["--no-thread"], { T3CODE_THREAD_ID: "thread:e" })).toEqual(["thread:e", key("thread:e"), null, "env-1", "agent"])
  })

  test("with no thread it is refused before any request, whatever else is set", async () => {
    const s = standIn(() => Response.json({ card: {}, created: true }))
    const others = { CLAUDE_CODE_SESSION_ID: "claude-1", CODEX_SESSION_ID: "codex-1", CODEX_THREAD_ID: "codex-2", GROK_SESSION_ID: "grok-1", LOR_THREAD: "thread:lor" }
    for (const env of [{}, others])
      for (const args of [[], ["--no-thread"], ["--thread", ""], ["--thread", " "]]) {
        // A blank --thread is refused even where the variable is set: it was given.
        const inherited = args[0] === "--thread" ? THREAD : ""
        const r = await card([...DECIDE, "--project", "kiln", ...args], { env: { ...env, T3CODE_THREAD_ID: inherited, ATELIER_SERVER_URL: s.url } })
        expect(r).toEqual({ code: 2, out: "", err: expect.stringMatching(/^card add needs the T3 thread [^\n]+--thread <id>\n$/) })
      }
    expect(s.asked).toEqual([])
    // The same command with a thread does reach that server.
    await card([...DECIDE, "--project", "kiln"], { env: { ATELIER_SERVER_URL: s.url } })
    expect(s.asked.map((a) => a.path)).toEqual(["/api/v1/cards"])
  })

  test("the project is the checkout it runs in, and the project id goes with that root alone", async () => {
    // Not an Atelier repository.
    const main = join(dir, "glaze")
    mkdirSync(join(main, "src"), { recursive: true })
    git(main, "init", "-q")
    git(main, "commit", "-q", "--allow-empty", "-m", "start")
    git(main, "worktree", "add", "-q", "--detach", join(dir, "linked"))
    const env = { T3CODE_ENVIRONMENT_ID: "env-1", T3CODE_PROJECT_ID: "project-1" }
    let n = 0
    const project = async (cwd: string, ...args: string[]) => (await answer(["add", "--kind", "look", "--subject", `Card ${n++}`, ...args], { cwd, env })).card.project
    const own = { name: "glaze", root: main, t3_environment_id: "env-1", t3_project_id: "project-1" }
    expect(await project(join(main, "src"))).toEqual(own)
    expect(await project(join(dir, "linked"))).toEqual(own)
    expect(await project(main, "--project", "Glazes")).toEqual({ ...own, name: "Glazes" })
    expect(await project(join(main, "src"), "--root", "..")).toEqual(own)
    expect(await project(main, "--root", dir, "--project", "kiln")).toEqual({ name: "kiln", root: dir, t3_environment_id: "env-1", t3_project_id: null })
    expect(await project(dir, "--root", main)).toEqual({ ...own, t3_project_id: null })
    expect(await project(dir, "--project", "kiln")).toEqual({ name: "kiln", root: null, t3_environment_id: "env-1", t3_project_id: null })
  })

  test("with no git on the PATH it needs only --project or --root", async () => {
    const env = { PATH: join(dir, "none") }
    expect((await answer([...DECIDE, "--project", "kiln"], { env })).card.project).toMatchObject({ name: "kiln", root: null })
    expect((await answer(["add", "--kind", "look", "--subject", "Read", "--root", dir], { env })).card.project.root).toBe(dir)
    expect(await card(DECIDE, { env })).toEqual({ code: 2, out: "", err: expect.stringMatching(/^card add needs --project <name>[^\n]+\n$/) })
  })

  test("outside Git it asks for --project", async () => {
    expect(await card(DECIDE)).toEqual({ code: 2, out: "", err: expect.stringMatching(/^card add needs --project <name>[^\n]+\n$/) })
  })

  test("the body comes from --body, a file or standard input, and may start with a dash", async () => {
    let n = 0
    const body = async (args: string[], stdin?: string) => (await add(["--kind", "look", "--subject", `Body ${n++}`, ...args], stdin === undefined ? {} : { stdin })).body
    writeFileSync(join(dir, "body.md"), "From a file, naïve.\n")
    expect(await body([])).toBe("")
    expect(await body(["--body", "- one\n- two"])).toBe("- one\n- two")
    expect(await body(["--body=--json"])).toBe("--json")
    expect(await body(["--body-file", "body.md"])).toBe("From a file, naïve.\n")
    expect(await body(["-"], "\nPiped.\n")).toBe("Piped.")
    expect(await body(["--body", "-"], "Piped.\n")).toBe("Piped.")
  })

  test("arguments that do not read are refused with exit 2 and no request", async () => {
    const s = standIn(() => Response.json({}))
    const look = ["add", "--project", "kiln", "--kind", "look", "--subject", "Read"]
    const cases: [string[], string][] = [
      [["add", "--project", "kiln", "--subject", "Read"], "--kind"],
      [["add", "--project", "kiln", "--kind", "look"], "--subject"],
      [["add", "--project", "kiln", "--kind", "look", "--subject", " "], "--subject"],
      [[...look, "more", "text"], 'got "more text"'],
      [[...look, "--body", "a", "--body-file", "b"], "one of"],
      [[...look, "--body", "a", "-"], "one of"],
      [[...look, "-"], "was empty"],
      [[...look, "--body-file", "none.md"], "ENOENT"],
      [[...look, "--link", "https://example.com"], "Label=url"],
      [[...look, "--link", "Label="], "Label=url"],
      [[...look, "--body"], "--body needs a value"],
      [[...look, "--all"], "--all"],
      [["list", "--kind", "look"], "--kind"],
      [["list", "open"], 'got "open"'],
      [["export", "cards.jsonl"], 'got "cards.jsonl"'],
      [["import"], "takes one file"],
      [["import", "a", "b"], "takes one file"],
      [["import", "none.jsonl"], "none.jsonl cannot be read: ENOENT"],
      [["export", "--verify"], "--verify"],
      [["show"], "one card's id"],
      [["settle", "a", "b"], "one card's id"],
      [["snooze", "a"], "`card snooze` is not a command"],
      [[], "card needs a subcommand"],
    ]
    for (const [args, said] of cases) expect([args, await card(args, { env: { ATELIER_SERVER_URL: s.url } })]).toEqual([args, { code: 2, out: "", err: expect.stringContaining(said) }])
    expect(s.asked).toEqual([])
  })
})

describe("export and import", () => {
  // Rows as Postgres printed them: ../../server/test/cards-file.test.ts says how.
  const FIXTURE = readFileSync(join(ts, "packages/server/test/fixtures/cards-kolkata.jsonl"), "utf8")
  type Row = Record<string, unknown> & { id: string }
  const rows = (text: string): Row[] => text.split("\n").slice(0, -1).map((l) => JSON.parse(l))
  const write = (name: string, held: readonly unknown[]) => {
    writeFileSync(join(dir, name), held.map((r) => `${JSON.stringify(r)}\n`).join(""))
    return name
  }
  const NO_THREAD = { env: { T3CODE_THREAD_ID: "" } }
  const done = (out: string) => ({ code: 0, err: "", out })

  test("an imported file is exported with the same values, and again it changes nothing, with no thread", async () => {
    writeFileSync(join(dir, "cards.jsonl"), FIXTURE)
    expect(await card(["export"], NO_THREAD)).toEqual(done(""))
    expect(await card(["import", "cards.jsonl"], NO_THREAD)).toEqual(done("Imported 4 cards. 0 of the file's were there already.\n"))
    const out = await card(["export"], NO_THREAD)
    expect(rows(out.out)).toEqual(rows(FIXTURE))
    expect(await card(["import", "cards.jsonl"], NO_THREAD)).toEqual(done("Imported 0 cards. 4 of the file's were there already.\n"))
    expect(await answer(["import", "cards.jsonl"])).toEqual({ imported: 0, present: 4 })
    expect(await card(["import", "--verify", "cards.jsonl"], NO_THREAD)).toEqual(done("The server holds exactly the 4 cards of cards.jsonl.\n"))
    // The export is the server's bytes, with --json too, and a file like any other.
    expect(await card(["export", "--json"])).toEqual(out)
    const direct = await fetch(`${url}/api/v1/cards/export`, { headers: { authorization: `Bearer ${readFileSync(tokenFile, "utf8")}` } })
    expect(out.out).toBe(await direct.text())
    writeFileSync(join(dir, "own.jsonl"), out.out)
    expect((await card(["import", "--verify", "own.jsonl"])).code).toBe(0)
  })

  test("--verify names each card that is missing, differs or is not in the file, exits 1 and changes nothing", async () => {
    const [a, b, c, d] = rows(FIXTURE) as [Row, Row, Row, Row]
    await card(["import", write("stored.jsonl", [a, b, c])])
    const before = (await card(["export"])).out
    // The same instant in another zone is another value.
    const other = { ...b, body: "other", created_at: "2026-12-25T08:51:00.123456+00:00" }
    const relinked = { ...c, links: (c.links as { url: string; label: string }[]).map(({ url, label }) => ({ label, url })) }
    const file = write("other.jsonl", [d, relinked, other])
    expect(await card(["import", "--verify", file], NO_THREAD)).toEqual({
      code: 1, err: "",
      out: `The server does not hold exactly the cards of other.jsonl; 1 card is the same:\n- missing here: ${d.id}\n- differs: ${b.id} (body, created_at)\n- not in the file: ${a.id}\n`,
    })
    const r = await card(["import", file, "--verify", "--json"])
    expect([r.code, JSON.parse(r.out)]).toEqual([1, { same: 1, missing: [d.id], differs: [{ id: b.id, columns: ["body", "created_at"] }], extra: [a.id] }])
    // Any one of the three is enough.
    for (const held of [[a, b, c, d], [a, b], [a, b, { ...c, seen_at: null }]]) expect((await card(["import", "--verify", write("one.jsonl", held)])).code).toBe(1)
    expect((await card(["import", "--verify", write("none.jsonl", [])])).code).toBe(1)
    expect((await card(["export"])).out).toBe(before)
  })

  test("--verify counts a key that every object inherits as a difference, in a row and in a link", async () => {
    const [, , c] = rows(FIXTURE) as [Row, Row, Row]
    await card(["import", write("stored.jsonl", [c])])
    const text = JSON.stringify(c)
    // JSON.parse makes `__proto__` a key of the object's own, and reading it from another gives Object.prototype.
    for (const key of ["__proto__", "constructor", "toString"])
      for (const [given, column] of [[text.replace("{", `{"${key}":{},`), key], [text.replace('"links":[{', `"links":[{"${key}":{},`), "links"]] as const) {
        writeFileSync(join(dir, "odd.jsonl"), `${given}\n`)
        const r = await card(["import", "--verify", "--json", "odd.jsonl"])
        expect([r.code, JSON.parse(r.out).differs]).toEqual([1, [{ id: c.id, columns: [column] }]])
      }
  })

  test("a refused file changes nothing, and says which line in one", async () => {
    const [a, b] = rows(FIXTURE) as [Row, Row]
    await card(["import", write("stored.jsonl", [a])])
    expect(await failure(["import", write("conflict.jsonl", [b, { ...a, body: "other" }])])).toBe(`atelier-server refused: line 2: card ${a.id} is stored with another body (import-conflict)`)
    writeFileSync(join(dir, "broken.jsonl"), `${JSON.stringify(b)}\n{"id":`)
    expect(await failure(["import", "broken.jsonl"])).toBe("atelier-server refused: line 2: it is not JSON in UTF-8 (bad-json)")
    expect(await failure(["import", "--verify", "broken.jsonl"])).toBe("line 2 of broken.jsonl is not a card: it must be a JSON object with an id")
    expect(rows((await card(["export"])).out)).toEqual([a])
  })

  test("more than 200 settled cards are exported whole through a pipe", async () => {
    const [a] = rows(FIXTURE) as [Row]
    const many = Array.from({ length: 1000 }, (_, i) => ({ ...a, id: `0190d8f2-0000-7000-8000-${String(i).padStart(12, "0")}`, state: "settled", settled_at: a.created_at, body: "x".repeat(1000) }))
    const file = write("many.jsonl", many)
    expect((await card(["import", file])).out).toStartWith("Imported 1000 cards.")
    expect(rows((await card(["export"])).out)).toEqual(many)
    expect((await card(["import", "--verify", file])).code).toBe(0)
  })

  test("an export from what is not this server is a failure, and not an empty file", async () => {
    for (const reply of [() => new Response(""), () => new Response("<p>hello"), () => Response.json({ cards: [] })]) {
      const s = standIn(reply)
      expect(await failure(["export"], { env: { ATELIER_SERVER_URL: s.url } })).toContain("is not an atelier-server that keeps cards")
    }
  })
})

describe("options of atelier itself before the subcommand", () => {
  test("--thread, --json and --help reach card, wherever they stand", async () => {
    const add = [...DECIDE, "--project", "kiln", "--json"]
    const by = async (args: string[]) => JSON.parse((await atelier(args)).out).card.created_by
    expect(await by(["--thread", "thread:a", "card", ...add])).toBe("thread:a")
    expect(await by(["--thread=thread:b", "card", ...add])).toBe("thread:b")
    expect(await by(["card", "--thread", "thread:c", ...add])).toBe("thread:c")
    expect(await by(["--json", "--thread", "card", "card", "--thread=thread:d", ...DECIDE, "--project", "kiln"])).toBe("thread:d")
    expect(JSON.parse((await atelier(["--thread", "card", "card", "--json", "list"])).out).cards).toHaveLength(4)
    const help = (await card(["--help"])).out
    expect(help).toStartWith("atelier card: ")
    for (const args of [["--help", "card"], ["-h", "card", "list"], ["--thread", "x", "--help", "card"], ["card", "--thread", "x", "--help"]]) expect(await atelier(args)).toEqual({ code: 0, err: "", out: help })
  })

  test("--repo and --at reach card, which has neither and says so", async () => {
    for (const option of ["--repo", "--at"])
      for (const args of [[option, ".", "card", "list"], [`${option}=.`, "card", "list"], ["card", option, ".", "list"]]) {
        const r = await atelier(args)
        expect([r.code, r.out, r.err.split("\n")[0]]).toEqual([2, "", expect.stringContaining(`'${option}'`)])
      }
  })
})

describe("the server and its token", () => {
  test("the defaults are the live server's address and token file", () => {
    expect(serverOf({ HOME: "/srv/ada" })).toEqual({ origin: "http://127.0.0.1:3780", tokenFile: "/srv/ada/.config/atelier-server/cards-token" })
    expect(serverOf({}).tokenFile).toBe(join(homedir(), ".config/atelier-server/cards-token"))
    for (const at of ["http://localhost:4000", "http://127.0.0.9:4000", "http://[::1]:4000"]) expect(serverOf({ ATELIER_SERVER_URL: `${at}/`, ATELIER_CARDS_TOKEN_FILE: "/t" })).toEqual({ origin: at, tokenFile: "/t" })
  })

  test("a host that is not loopback is refused before the token file is read", async () => {
    // Were the file read first, its absence would be what is said.
    const env = (at: string) => ({ env: { ATELIER_SERVER_URL: at, ATELIER_CARDS_TOKEN_FILE: join(dir, "none") } })
    for (const host of ["192.0.2.7", "cards.example", "127.0.0.1.example", "localhost.example", "0.0.0.0", "[2001:db8::1]"])
      expect(await failure(["list"], env(`http://${host}:3999`))).toContain(`names the host ${host}, which is not loopback`)
    for (const at of ["https://127.0.0.1:3999", "127.0.0.1:3999", "http://127.0.0.1:3999/api", "http://127.0.0.1@cards.example", "nonsense"]) expect(await failure(["list"], env(at))).toContain("ATELIER_SERVER_URL must be an address")
    expect(await failure(["list"], env(url))).toContain("there is no token file")
  })

  test("a missing token file, one that holds no token, and one that cannot be read", async () => {
    const at = (file: string) => ({ env: { ATELIER_CARDS_TOKEN_FILE: file } })
    expect(await failure(["list"], at(join(dir, "none")))).toBe(`there is no token file ${join(dir, "none")}: atelier-server makes it when it starts`)
    expect(await failure(["list"], at(dir))).toBe(`the token file ${dir} cannot be read: EISDIR`)
    writeFileSync(join(dir, "other"), "a private line\nand another")
    expect(await failure(["list"], at(join(dir, "other")))).toBe(`the token file ${join(dir, "other")} does not hold a token, which is 64 hex digits and nothing else`)
  })

  test("a refused token", async () => {
    const file = join(dir, "wrong")
    writeFileSync(file, "0".repeat(64))
    expect(await failure(["list"], { env: { ATELIER_CARDS_TOKEN_FILE: file } })).toBe(`atelier-server at ${url} refused the token in ${file}: it uses the one the file held when it started`)
  })

  test("a refusal from the server", async () => {
    expect(await failure(["show", "nothing/such"])).toBe("atelier-server refused: no card has that id (not-found)")
    expect(await failure(["add", "--project", "kiln", "--kind", "query", "--subject", "Read"])).toBe("atelier-server refused: kind must be one of decide, look, warning (bad-input)")
  })

  test("a refusal of text the server cannot store", async () => {
    // Run in this process: Bun ends one whose arguments are not UTF-8 before its code runs, and no argument in UTF-8 holds half a surrogate pair.
    const args = ["card", "add", "--project", "kiln", "--thread", THREAD, "--kind", "look", "--subject", "Read", "--body", "a\ud800"]
    const r = await Effect.runPromise(Effect.result(run(args, { ATELIER_SERVER_URL: url, ATELIER_CARDS_TOKEN_FILE: tokenFile })))
    expect(r._tag === "Failure" && (r.failure as Error).message).toBe("atelier-server refused: body holds half of a UTF-16 surrogate pair, which cannot be stored (bad-input)")
    expect((await answer(["list", "--all"])).cards).toEqual([])
  })

  test("a server that does not answer, or is not this one", async () => {
    const gone = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() })
    const free = `http://127.0.0.1:${gone.port}`
    await gone.stop(true)
    expect(await failure(["list"], { env: { ATELIER_SERVER_URL: free } })).toBe(`atelier-server does not answer at ${free} (ECONNREFUSED)`)
    for (const reply of [() => new Response("<p>hello"), () => Response.json({ error: "unknown" }, { status: 404 }), () => Response.json({}), () => new Response("null")]) {
      const s = standIn(reply)
      expect(await failure(["list"], { env: { ATELIER_SERVER_URL: s.url } })).toStartWith(`what answers at ${s.url} is not an atelier-server that keeps cards (status `)
    }
    const silent = standIn(() => new Promise(() => {}))
    const r = await Effect.runPromise(Effect.result(run(["card", "list"], { ATELIER_SERVER_URL: silent.url, ATELIER_CARDS_TOKEN_FILE: tokenFile }, { cardWait: 200 })))
    expect(r._tag === "Failure" && (r.failure as Error).message).toBe(`atelier-server does not answer at ${silent.url} (nothing within 0.2 seconds)`)
    expect(silent.asked.length).toBe(1)
  })

  test("the token goes to that server alone, past a proxy and not along a redirect", async () => {
    const other = standIn(() => Response.json({ cards: [] }))
    const proxy = { HTTP_PROXY: other.url, http_proxy: other.url, ALL_PROXY: other.url, all_proxy: other.url }
    expect((await answer(["list"], { env: proxy })).cards).toEqual([])
    const moved = standIn(() => Response.redirect(`${other.url}/api/v1/cards`, 307))
    expect(await failure(["list"], { env: { ATELIER_SERVER_URL: moved.url } })).toContain("(status 307)")
    expect(moved.asked[0]!.authorization === `Bearer ${readFileSync(tokenFile, "utf8")}`).toBe(true)
    expect(other.asked.map((a) => a.path)).toEqual([])
  })
})

test("--help lists card, and card --help gives each subcommand with its flags, with no server asked", async () => {
  const none = { env: { ATELIER_SERVER_URL: "http://192.0.2.7", T3CODE_THREAD_ID: "" } }
  const all = (await atelier(["--help"], none)).out
  for (const name of ["card add", "card list", "card show", "card settle", "card reopen", "card export", "card import"]) expect(all).toContain(name)
  const own = await card(["--help"], none)
  expect([own.code, own.err]).toEqual([0, ""])
  for (const part of ["card add --kind decide|look|warning --subject", "--body-file", "--link", "--project", "--root", "--key", "--no-thread", "--thread", "card list [--all] [--replied]", "card show <id>", "card settle <id>", "card reopen <id>", "card export", "card import <file>", "card import --verify <file>", "--json"]) expect(own.out).toContain(part)
  for (const args of [["help", "card"], ["card", "add", "--help"], ["card", "list", "-h"]]) expect((await atelier(args, none)).out).toBe(own.out)
})
