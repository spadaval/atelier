// Negative controls: removes each guard of the Desk service in turn, runs
// the tests, and puts the guard back. Every guard must make a test fail
// when removed; the script exits non-zero naming any that does not.
//
//   bun test/controls.ts        (from ts/packages/desk)
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const here = join(import.meta.dir, "..")

/** A guard: its file, the text that guards, and that text with the guard removed. */
const guards: readonly (readonly [name: string, file: string, guarded: string, removed: string])[] = [
  ["the Host check", "src/server.ts", "if (host === null || !this.answersTo(hostName(host))) return", "if (false) return"],
  ["the app's header on an action", "src/server.ts", "if (!marked || !originOk)", "if (!originOk)"],
  ["the Origin on an action", "src/server.ts", "if (!marked || !originOk)", "if (!marked)"],
  ["the refusal of an action", "src/server.ts", "return json(501,", "return json(200,"],
  ["POST only on an action", "src/server.ts", 'if (request.method !== "POST") return json(405', "if (false) return json(405"],
  ["the ID check", "src/server.ts", "  if (!ok) throw bad(", "  if (false) throw bad("],
  ["a document's path", "src/server.ts", "    if (!path) throw bad(", "    if (false) throw bad("],
  ["a document's commit", "src/server.ts", "if (at !== null && !/^[0-9a-fA-F]{40}$/.test(at)) throw bad", "if (false) throw bad"],
  ["a pull request's number", "src/server.ts", "if (!/^\\d{1,9}$/.test(pr)) throw bad", "if (false) throw bad"],
  ["a repository's name", "src/config.ts", 'if (!name || /[/\\\\]/.test(name) || name === "." || name === "..") return null', "if (!name) return null"],
  ["GET only on a route", "src/server.ts", "if (this.route(path, url, true)) return json(405", "if (false) return json(405"],
  ["an app file inside the app", "src/server.ts", "if (inside && existsSync(file)", "if (existsSync(file)"],
  ["records that do not read, in a list", "src/server.ts", "if (unread) throw new Failure(500, unread)", ""],
  ["a repository's list routes refusing a short list", "src/server.ts", "    const dir = await this.whole(name)\n    const page = await this.read(name, dir, `missions", "    const dir = this.served(name)\n    const page = await this.read(name, dir, `missions"],
  ["bodies that do not read", "src/read.ts", "r.s.work.problems.filter(", "r.s.view.problems.filter("],
  ["item changes in an unagreed plan", "src/read.ts", "await standingChanged(r, id, fork, head, !onBase)", "await standingChanged(r, id, fork, head, false)"],
  ["a record that does not read, on its page", "src/server.ts", "if (found.unread) throw new Failure(500, found.unread)", ""],
  ["rebuilding when refs move", "src/server.ts", "if (kept && kept.key === key) return", "if (kept) return"],
  ["keeping a response while refs stay", "src/server.ts", "if (kept && kept.key === key) return structuredClone(kept.value) as T", ""],
  ["reopening the session when refs move", "src/server.ts", "opened && opened.key === key ? opened.repo", "opened ? opened.repo"],
  ["an unknown configuration key", "src/config.ts", '  unknownKeys(raw, TOP, "the configuration", file)', ""],
  ["an embedding origin", "src/config.ts", "    if (!isOrigin(origin)) throw", "    if (false) throw"],
]

const missed: string[] = []
for (const [name, rel, guarded, removed] of guards) {
  const file = join(here, rel)
  const text = readFileSync(file, "utf8")
  const count = text.split(guarded).length - 1
  if (count !== 1) {
    missed.push(`${name}: its text is in ${rel} ${count} times, not once`)
    continue
  }
  writeFileSync(file, text.replace(guarded, removed))
  let failed: boolean
  try {
    failed = Bun.spawnSync(["bun", "test", "test/"], { cwd: here, stdout: "ignore", stderr: "ignore" }).exitCode !== 0
  } finally {
    writeFileSync(file, text)
  }
  console.log(`${failed ? "caught" : "MISSED"}: ${name}`)
  if (!failed) missed.push(`${name}: no test fails without it`)
}
if (missed.length) {
  console.error(`\n${missed.length} guard(s) not covered:\n${missed.map((m) => `- ${m}`).join("\n")}`)
  process.exit(1)
}
console.log(`\nEvery one of the ${guards.length} guards is caught by a test.`)
