// Starting the `[snapshots] command`, which sends a repository's snapshot off
// this host, when the repository's refs differ from those of its last
// successful send (atelier-u50w; docs/architecture/server.md, "Sending
// snapshots"). The server makes no request and holds no credential: it starts
// a program and reads its exit status.
//
// What was sent is kept in memory alone. A restart sends each repository once
// more, which replaces a snapshot with the same one.
import { type ChildProcess, spawn } from "node:child_process"

/** How long a sender may run, in milliseconds. A snapshot takes a few seconds and its request at most 30. */
const LIMIT = 120_000
/** How much of a failure is logged, and how many different ones before a send succeeds. */
const REASON = 500
const REASONS = 10

interface Look {
  readonly dir: string
  readonly refs: string
}

export class Senders {
  /** Each repository's refs at its last successful send, taken before that sender started. */
  private readonly sent = new Map<string, string>()
  /** The repositories to send, the longest waiting first. */
  private readonly waiting = new Map<string, Look>()
  /** The failed sends of each repository since its last successful one. */
  private readonly failures = new Map<string, { times: number; readonly logged: Set<string> }>()
  /**
   * The one sender running. One at a time, whatever the repository: a sender
   * takes about 140 MB and the unit caps the server and its children at 1 GiB,
   * while at start every repository is unsent.
   */
  private running: { readonly name: string; readonly done: Promise<void>; end: () => void } | null = null
  private stopped = false

  constructor(
    /** The program and its first arguments; null starts nothing. */
    private readonly command: readonly string[] | null,
    /** How long the next sender to start may run, in milliseconds. */
    public limit = LIMIT,
  ) {}

  /** Takes a look at repository `name`, whose refs are `refs`, and returns at once. The next look finds what changed while its sender ran. */
  look(name: string, dir: string, refs: string): void {
    if (!this.command || this.stopped || this.running?.name === name) return
    if (this.sent.get(name) === refs) this.waiting.delete(name)
    else this.waiting.set(name, { dir, refs })
    this.next()
  }

  /** Logs why `name` was not sent, once for each reason until a send succeeds. */
  failed(name: string, why: string): void {
    const f = this.failures.get(name) ?? { times: 0, logged: new Set<string>() }
    this.failures.set(name, f)
    f.times++
    if (f.logged.has(why) || f.logged.size >= REASONS) return
    f.logged.add(why)
    console.error(`atelier-server: the snapshot of ${name} was not sent, and each fetch tries again without logging this reason twice: ${why}`)
  }

  /** Resolves once no sender runs or waits. */
  async idle(): Promise<void> {
    while (this.running) await this.running.done
  }

  /** Ends the sender that runs, and starts no other. */
  stop(): void {
    this.stopped = true
    this.waiting.clear()
    this.running?.end()
  }

  private next(): void {
    const [first] = this.waiting
    if (this.running || !first) return
    const [name, { dir, refs }] = first
    this.waiting.delete(name)
    const { why, end } = this.start(dir)
    const done = why.then((reason) => {
      this.running = null
      // Ended by the stop, so its failure says nothing.
      if (this.stopped) return
      if (reason !== null) this.failed(name, reason)
      else {
        this.sent.set(name, refs)
        const f = this.failures.get(name)
        if (f) console.error(`atelier-server: the snapshot of ${name} was sent, after ${f.times} failed ${f.times === 1 ? "try" : "tries"}`)
        this.failures.delete(name)
      }
      this.next()
    })
    this.running = { name, done, end }
  }

  /** Starts the command for the repository at `dir`. `why` is the reason it failed, or null when it exited zero. */
  private start(dir: string): { why: Promise<string | null>; end: () => void } {
    const [program = "", ...args] = [...this.command!, "--repo", dir]
    // A process group of its own, so that ending it ends the processes it started, the project's `atelier.ts` among them.
    const limit = this.limit
    let child: ChildProcess
    const unrunnable = (e: unknown) => `${program} cannot be run: ${(e as NodeJS.ErrnoException).code ?? "unknown error"}`
    try {
      child = spawn(program, args, { detached: true, stdio: ["ignore", "ignore", "pipe"] })
    } catch (e) {
      // Most failures to start are an `error` event; a few, such as no memory, are thrown.
      return { why: Promise.resolve(unrunnable(e)), end: () => {} }
    }
    const end = () => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL")
      } catch {
        // It has ended.
      }
    }
    let said = ""
    child.stderr!.setEncoding("utf8").on("data", (part: string) => {
      if (said.length < 4 * REASON) said += part
    })
    const why = new Promise<string | null>((done) => {
      let over = false
      const settle = () => {
        clearTimeout(timer)
        const text = said.replace(/\s+/g, " ").trim().slice(0, REASON)
        const how = child.exitCode === null ? `it was ended by ${child.signalCode}` : `it exited with status ${child.exitCode}`
        done(child.exitCode === 0 ? null : over ? `it was still running after ${limit / 1000} seconds and was ended` : text ? `${how}: ${text}` : how)
      }
      const timer = setTimeout(() => {
        over = true
        end()
        // It exited already, and something it left behind still holds its standard error.
        if (child.exitCode !== null) settle()
      }, limit)
      child.on("error", (e) => {
        clearTimeout(timer)
        done(unrunnable(e))
      })
      // `close` waits for the rest of its standard error, which past the limit may never end.
      child.on("exit", () => over && settle())
      child.on("close", settle)
    })
    return { why, end }
  }
}
