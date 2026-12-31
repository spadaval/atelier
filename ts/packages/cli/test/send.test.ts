// `atelier snapshot --send`: where the credential and the body go, what counts
// as delivered, and which file and address are refused (atelier-u50w). Every
// request goes to a listener this file starts on loopback, and every test names
// its own receiver file, since the default is the host's own.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test"
import { Effect } from "effect"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { type AddressInfo, type Socket, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RepositorySnapshot } from "@atelier/core"
import { Fixture } from "../../core/test/fixture.ts"
import { UsageError, run } from "../src/main.ts"
import { SEND_MAX, deliver, readReceiver, receiverFile } from "../src/send.ts"

setDefaultTimeout(60_000)

const MAIN = join(import.meta.dir, "../src/main.ts")
/** A made-up credential of two headers. */
const HEADERS = { "X-Client-Id": "made-up-id", "X-Client-Secret": "made-up-secret" }

const cleanup: (() => unknown)[] = []
afterEach(async () => {
  for (const c of cleanup.splice(0).reverse()) await c()
})
function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), "atelier-send-"))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function fixture(...args: ConstructorParameters<typeof Fixture>): Fixture {
  const f = new Fixture(...args)
  cleanup.push(() => f.dispose())
  return f
}

const http = (status: string, body = "", ...headers: string[]) => [`HTTP/1.1 ${status}`, `content-length: ${Buffer.byteLength(body)}`, "connection: close", ...headers, "", body].join("\r\n")
const bodyOf = (request: string) => request.slice(request.indexOf("\r\n\r\n") + 4)
/** What a receiver that keeps the contract answers. */
const accept = (request: string) => {
  const { slug, revision } = JSON.parse(bodyOf(request))
  return http("200 OK", JSON.stringify({ slug, revision, received_at: "2026-12-31T00:00:00.000Z" }))
}

/** A listener that keeps every byte it is sent, and answers each whole request with `answer`; undefined never answers. */
async function listener(answer: (request: string) => string | undefined = accept) {
  const got: { connections: number; requests: string[]; bytes: string } = { connections: 0, requests: [], bytes: "" }
  const open = new Set<Socket>()
  const server = createServer((socket) => {
    got.connections++
    open.add(socket)
    socket.on("close", () => open.delete(socket)).on("error", () => {})
    let held = ""
    socket.on("data", (part) => {
      got.bytes += part.toString("latin1")
      held += part.toString("latin1")
      // A TLS hello, which this listener cannot answer: hung up on, or the sender waits out its time.
      if (held.startsWith("\x16")) return socket.destroy()
      const length = /^content-length: (\d+)/im.exec(held)
      if (!held.includes("\r\n\r\n") || bodyOf(held).length < Number(length?.[1] ?? 0)) return
      got.requests.push(held)
      const said = answer(held)
      held = ""
      if (said !== undefined) socket.end(said)
    })
  })
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
  cleanup.push(() => {
    for (const s of open) s.destroy()
    return new Promise((closed) => server.close(closed))
  })
  return Object.assign(got, { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })
}

/** A receiver file that holds `text`. */
function named(text: string, mode = 0o600): string {
  const file = join(temp(), "receiver.toml")
  writeFileSync(file, text)
  chmodSync(file, mode)
  return file
}
const toml = (url: string, headers: Record<string, string> = HEADERS) => `url = ${JSON.stringify(url)}\n\n[headers]\n${Object.entries(headers).map(([k, v]) => `${k} = ${JSON.stringify(v)}\n`).join("")}`

/** Runs `snapshot --send` in this process, and gives what it printed or the one line it failed with. */
async function send(dir: string, file: string, wait?: number): Promise<{ ok: boolean; said: string }> {
  const r = await Effect.runPromise(Effect.result(run(["snapshot", "--send", "--repo", dir], { ATELIER_SNAPSHOT_RECEIVER_FILE: file }, wait === undefined ? {} : { sendWait: wait })))
  const said = r._tag === "Success" ? r.success.out : (r.failure as Error).message
  for (const secret of Object.values(HEADERS)) expect(said).not.toContain(secret)
  if (r._tag === "Failure") expect(said).not.toContain("\n")
  return { ok: r._tag === "Success" && r.success.code === 0, said }
}
/** A made-up snapshot, where what is tested does not depend on a repository. */
const SNAPSHOT = { slug: "t", revision: "0123456789".repeat(4) } as RepositorySnapshot
/** Sends `SNAPSHOT` by the receiver file `file`, with no repository read, and expects the one line it fails with to hold `why`. */
async function undelivered(file: string, why: string, wait?: number) {
  const said = await Promise.resolve()
    .then(() => deliver(readReceiver(file), SNAPSHOT, wait))
    .then(() => "delivered", (e: Error) => `${e.constructor.name}: ${e.message}`)
  expect(said).toEqual(expect.stringContaining(why))
  expect(said).toMatch(/^SendFailure: [^\n]+$/)
  for (const secret of ["made-up-id", "made-up-secret"]) expect(said).not.toContain(secret)
}
const refused = async (dir: string, file: string, why: string, wait?: number) => expect(await send(dir, file, wait)).toEqual({ ok: false, said: expect.stringContaining(why) })

/** Runs it as a process of its own, as the server does. */
async function child(dir: string, file: string, env: Record<string, string> = {}) {
  const p = Bun.spawn([process.execPath, MAIN, "snapshot", "--send", "--repo", dir], { cwd: temp(), env: { PATH: process.env.PATH!, HOME: temp(), ATELIER_SNAPSHOT_RECEIVER_FILE: file, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  for (const secret of Object.values(HEADERS)) expect(out + err).not.toContain(secret)
  return { out, err, code }
}

test("it sends one PUT of the snapshot to the slug's address, with the file's headers and none of its own but what HTTP needs", async () => {
  const f = fixture()
  f.mission("t-m", { title: "Fire the kiln" }).commit()
  const r = await listener()
  const revision = f.git("rev-parse", "HEAD")
  // A path before the slug, with a slash at its end and without.
  for (const base of ["/snapshots", "/snapshots/", ""]) expect(await send(f.dir, named(toml(r.url + base)))).toEqual({ ok: true, said: `Sent the snapshot of t at ${revision.slice(0, 12)}, and the receiver acknowledged it.` })
  expect(r.requests.map((q) => q.split("\r\n")[0])).toEqual(["PUT /snapshots/t HTTP/1.1", "PUT /snapshots/t HTTP/1.1", "PUT /t HTTP/1.1"])
  const [head] = r.requests[0]!.split("\r\n\r\n")
  const body = bodyOf(r.requests[0]!)
  const headers = head!.split("\r\n").slice(1).map((l) => l.toLowerCase()).sort()
  expect(headers).toEqual(["connection: close", `content-length: ${body.length}`, "content-type: application/json", `host: ${r.url.slice("http://".length)}`, "x-client-id: made-up-id", "x-client-secret: made-up-secret"])
  const sent: RepositorySnapshot = JSON.parse(body)
  expect([sent.slug, sent.revision, sent.view, sent.missions.first.map((m) => m.title)]).toEqual(["t", revision, "branches", ["Fire the kiln"]])
})

test("a redirect is not followed: the second listener sees neither the credential nor the body, and it is a failure", async () => {
  const f = fixture()
  const second = await listener()
  const redirecting = (status: string) => listener(() => http(status, "", `location: ${second.url}/sign-in`))
  const found = await redirecting("302 Found")
  await refused(f.dir, named(toml(found.url)), "redirect (302)")
  expect(found.requests.length).toBe(1)
  for (const status of ["301 Moved", "303 See Other", "307 Temporary Redirect", "308 Permanent Redirect"]) {
    const first = await redirecting(status)
    await undelivered(named(toml(first.url)), `redirect (${status.slice(0, 3)})`)
    expect(first.requests.length).toBe(1)
  }
  expect([second.connections, second.bytes]).toEqual([0, ""])
})

test("only an acknowledgement of this slug at this revision counts as delivered, not a sign-in page or any other answer", async () => {
  const { revision } = SNAPSHOT
  const ack = { slug: "t", revision, received_at: "2026-12-31T00:00:00.000Z" }
  const answers: [string, string][] = [
    [http("200 OK", "<!doctype html><title>Sign in</title>", "content-type: text/html"), "no acknowledgement"],
    [http("200 OK"), "no acknowledgement"],
    [http("200 OK", "null"), "no acknowledgement"],
    [http("200 OK", JSON.stringify([ack])), "no acknowledgement"],
    [http("200 OK", JSON.stringify({ slug: "t", revision })), "no acknowledgement"],
    [http("200 OK", JSON.stringify({ ...ack, slug: "u" })), "another slug or revision"],
    [http("200 OK", JSON.stringify({ ...ack, revision: "0".repeat(40) })), "another slug or revision"],
    [http("200 OK", JSON.stringify({ ...ack, padding: "x".repeat(SEND_MAX) })), "ANSWER_TOO_LONG"],
    // The whole acknowledgement, in an answer that breaks off.
    [`HTTP/1.1 200 OK\r\ncontent-length: 9999\r\n\r\n${JSON.stringify(ack)}`, "did not take the snapshot"],
    [http("201 Created", JSON.stringify(ack)), "status 201"],
    [http("204 No Content"), "status 204"],
    [http("400 Bad Request", JSON.stringify(ack)), "status 400"],
    [http("401 Unauthorized", "made-up-secret"), "status 401"],
    [http("413 Too Large"), "status 413"],
    [http("500 Oops"), "status 500"],
  ]
  for (const [answer, why] of answers) await undelivered(named(toml((await listener(() => answer)).url)), why)
  // The command exits by the same rule.
  await refused(fixture().dir, named(toml((await listener(() => http("200 OK", "<title>Sign in</title>"))).url)), "no acknowledgement")
  // The same listener with the right answer, so each refusal above is the answer's.
  await deliver(readReceiver(named(toml((await listener(() => http("200 OK", JSON.stringify(ack)))).url))), SNAPSHOT)
})

test("a receiver that never answers, or never finishes answering, ends in a failure, as does one that is not there", async () => {
  await refused(fixture().dir, named(toml((await listener(() => undefined)).url)), "NO_ANSWER_IN_TIME", 200)
  const slow = createServer((socket) => {
    socket.on("error", () => {}).write("HTTP/1.1 200 OK\r\ncontent-length: 1000\r\n\r\n")
    const drip = setInterval(() => socket.write(" "), 20)
    socket.on("close", () => clearInterval(drip))
  })
  await new Promise<void>((ready) => slow.listen(0, "127.0.0.1", ready))
  const url = `http://127.0.0.1:${(slow.address() as AddressInfo).port}`
  await undelivered(named(toml(url)), "NO_ANSWER_IN_TIME", 200)
  await new Promise((closed) => slow.close(closed))
  await undelivered(named(toml(url)), "did not take the snapshot")
})

test("a proxy named in the environment sees no connection, and the environment turns on nothing that prints the request", async () => {
  const f = fixture()
  const [r, proxy] = [await listener(), await listener()]
  const names = ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"]
  const env = { ...Object.fromEntries(names.map((n) => [n, proxy.url])), NODE_USE_ENV_PROXY: "1", BUN_CONFIG_VERBOSE_FETCH: "curl" }
  expect(await child(f.dir, named(toml(r.url)), env)).toEqual({ out: expect.stringContaining("Sent the snapshot of t"), err: "", code: 0 })
  // By https the listener is no TLS server, so the send fails, and still not through the proxy.
  const tls = await child(f.dir, named(toml(r.url.replace("http:", "https:"))), env)
  expect([tls.code, tls.out, tls.err]).toEqual([1, "", expect.stringMatching(/^the receiver that \S+ names did not take the snapshot: \w+\n$/)])
  expect([proxy.connections, r.requests.length]).toEqual([0, 1])
})

test("a certificate nobody vouches for is refused before anything is sent, whatever the environment says of checking it", async () => {
  const f = fixture()
  const dir = temp()
  const made = Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", join(dir, "key"), "-out", join(dir, "cert")], { stderr: "pipe" })
  expect(made.exitCode).toBe(0)
  let requests = 0
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    tls: { key: Bun.file(join(dir, "key")), cert: Bun.file(join(dir, "cert")) },
    fetch: async (q) => {
      requests++
      const { slug, revision } = (await q.json()) as RepositorySnapshot
      return Response.json({ slug, revision, received_at: "now" })
    },
  })
  cleanup.push(() => server.stop(true))
  const file = named(toml(`https://127.0.0.1:${server.port}`))
  const r = await child(f.dir, file, { NODE_TLS_REJECT_UNAUTHORIZED: "0" })
  expect([r.code, requests]).toEqual([1, 0])
  expect(r.err).toContain("did not take the snapshot")
  // One this host is told to trust is taken, so https works and the refusal was the certificate's.
  expect((await child(f.dir, file, { NODE_EXTRA_CA_CERTS: join(dir, "cert") })).code).toBe(0)
  expect(requests).toBe(1)
})

test("an address that is plain http off this host, or not written plainly, is refused and not quoted", async () => {
  const plain = ["http://receiver.example/s", "http://localhost:8080", "http://192.0.2.1", "http://0.0.0.0:8080", "http://[::ffff:7f00:1]", "http://127.0.0.1.receiver.example"]
  const odd = [
    "https://user:made-up-secret@receiver.example/s", "https://user@receiver.example", "https://receiver.example/s?key=made-up-secret", "https://receiver.example/s?", "https://receiver.example/s#a", "https://receiver.example/s#",
    "https://receiver.example/a/../s", "https://receiver.example/%2e%2e/s", "https://receiver.example/s//", "https://receiver.example//s", "https:\\\\receiver.example\\s", "https://receiver.example/\ts", " https://receiver.example",
    "https://Receiver.example", "https://receiver.example:443", "http://127.1:8080", "http://0x7f.0.0.1:8080",
    // The parser keeps port 0, and the runtime then connects to 443 or 80.
    "https://receiver.example:0", "https://receiver.example:0/s", "http://127.0.0.1:0", "http://[::1]:0",
  ]
  const none = ["receiver.example/s", "", "file:///s", "ftp://receiver.example"]
  for (const [urls, why] of [[plain, "plain http"], [odd, "written plainly"], [none, "not an https address"]] as const)
    for (const url of urls) {
      const said = (() => {
        try {
          readReceiver(named(toml(url)))
        } catch (e) {
          return (e as Error).message
        }
      })()
      expect([url, said]).toEqual([url, expect.stringContaining(why)])
      expect(said).not.toContain("made-up-secret")
      expect(said).not.toContain("0.0.1:8080")
    }
  const base = (url: string) => readReceiver(named(toml(url))).base
  expect(["https://receiver.example", "https://receiver.example/", "https://receiver.example:8443/a/b", "http://127.0.0.1:8080", "http://127.9.8.7:8080/s/", "http://[::1]:8080"].map(base)).toEqual([
    "https://receiver.example", "https://receiver.example", "https://receiver.example:8443/a/b", "http://127.0.0.1:8080", "http://127.9.8.7:8080/s", "http://[::1]:8080",
  ])
})

test("the host's file is refused when others can read it, inside a repository, or when it holds something else, with no request and nothing of it quoted", async () => {
  const f = fixture()
  const r = await listener()
  const good = toml(r.url)
  for (const mode of [0o640, 0o604, 0o620, 0o602, 0o644]) await undelivered(named(good, mode), "others can read or write")
  await refused(f.dir, named(good, 0o644), "others can read or write")
  // Inside the repository, and by a link from outside it.
  mkdirSync(join(f.dir, "sub"))
  const inside = join(f.dir, "sub/receiver.toml")
  writeFileSync(inside, good, { mode: 0o600 })
  await undelivered(inside, "inside a Git repository")
  const link = join(temp(), "receiver.toml")
  symlinkSync(inside, link)
  await undelivered(link, "inside a Git repository")
  await undelivered(join(temp(), "none.toml"), "there is no file")
  await undelivered(temp(), "not a regular file")

  const cases: [string, string][] = [
    ["made-up-secret", "it is not TOML"],
    [`X-Client-Secret = "made-up-secret"\n${good}`, "something other than"],
    [`url = "${r.url}"\nheaders = ["made-up-secret"]`, "not a table"],
    [toml(r.url, { '"made-up-secret: x"': "a" }), "a name that HTTP does not allow"],
    [toml(r.url, { "X-A": "" }), "header 1 of"],
    [toml(r.url, { "X-A": "a", "X-B": "made-up-secret\r\nX-C: d" }), "header 2 of"],
    [toml(r.url, { "X-A": " made-up-secret" }), "a value that is not"],
    [toml(r.url, { "X-A": "made-up-sécret" }), "a value that is not"],
    [`url = "${r.url}"\n[headers]\nX-A = 7`, "a value that is not"],
    [toml(r.url, { "X-A": "a", "x-a": "b" }), "there twice"],
    ...["Host", "Content-Length", "content-type", "Transfer-Encoding", "Connection"].map((n): [string, string] => [toml(r.url, { [n]: "made-up-secret" }), "the request sets itself"]),
  ]
  for (const [text, why] of cases) await undelivered(named(text), why)
  expect(r.connections).toBe(0)
  // A receiver may need no credential.
  await deliver(readReceiver(named(`url = "${r.url}"\n`)), SNAPSHOT)
  expect(receiverFile({ HOME: "/home/ada" })).toBe("/home/ada/.config/atelier/snapshot-receiver.toml")
})

test("a slug the length cap or the scrub changed, and a body over 64 KiB, are refused before any request", async () => {
  const r = await listener()
  const file = named(toml(r.url))
  await refused(fixture({ slug: "a".repeat(161) }).dir, file, "is not a slug")
  await refused(fixture({ slug: "019b59a0-6c1e-7000-8a3f-5d0f3c1b2a44" }).dir, file, "is not a slug")
  // No repository's snapshot is this large, so these are made up.
  const sized = (bytes: number) => {
    const s = { slug: "t", revision: "a", base_branch: "" }
    return { ...s, base_branch: "é" + "x".repeat(bytes - 2 - JSON.stringify(s).length) } as unknown as RepositorySnapshot
  }
  await expect(deliver(readReceiver(file), { slug: "../t" } as RepositorySnapshot)).rejects.toThrow("is not a slug")
  await expect(deliver(readReceiver(file), sized(SEND_MAX + 1))).rejects.toThrow(`is ${SEND_MAX + 1} bytes`)
  expect(r.connections).toBe(0)
  await deliver(readReceiver(file), sized(SEND_MAX))
  expect(bodyOf(r.requests[0]!).length).toBe(SEND_MAX)
})

test("a repository that does not read sends nothing, and the command takes no --at", async () => {
  const f = fixture()
  const r = await listener()
  const file = named(toml(r.url))
  f.git("config", "--unset", "atelier.trust")
  await refused(f.dir, file, "has not trusted atelier.ts")
  for (const args of [["snapshot", "--send", "--at", "HEAD"], ["snapshot", "t", "--send"], ["status", "--send"]]) {
    const u = await Effect.runPromise(Effect.result(run([...args, "--repo", f.dir], { ATELIER_SNAPSHOT_RECEIVER_FILE: file })))
    expect([args, u._tag === "Failure" && u.failure instanceof UsageError]).toEqual([args, true])
  }
  expect(r.connections).toBe(0)
})
