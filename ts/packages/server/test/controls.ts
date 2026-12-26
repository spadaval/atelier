// Negative controls: removes each guard of the Desk service in turn, runs
// the test files that guard names with --bail, and puts the guard back.
// Every guard must make one of its files fail when removed; the script
// exits non-zero naming any that does not.
//
// Each guard runs only the files that cover it, not the whole suite, so the
// run costs about one file per guard rather than guards x suite. This cannot
// pass falsely: a guard that names the wrong file fails the control, since
// no test fails when it is removed. Before any guard is removed, every file
// named must be an existing `*.test.ts`, and each distinct set of files a
// guard names must pass when run exactly as the guard runs it. A guard
// counts as caught only when its run exits 1 and Bun's JUnit report records
// at least one named test failing (`failedTests` in failures.ts), so a
// runner error (such as a filter that matches no test file), a module that
// does not load, a `beforeAll` or `afterAll` hook that throws at any depth,
// an exception message that reads like a failed test, or a signal is never
// a catch. A failure Bun attributes to a named test counts, whatever raised
// it: an uncaught error from a timer a hook set, thrown while a test runs,
// fails that test, as it did in the whole-suite run this replaced. Each guard's text must match its
// source exactly once.
// Guards run one at a time: each edits the shared source tree.
//
//   bun test/controls.ts        (from ts/packages/server)
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { failedTests } from "./failures.ts"

const here = join(import.meta.dir, "..")

// The test files a guard can name.
const ACT = "test/act.test.ts"
const CARDS = "test/cards.test.ts"
const CARDS_API = "test/cards-api.test.ts"
const CARDS_FILE = "test/cards-file.test.ts"
const CONFIG = "test/config.test.ts"
const DESK = "test/desk.test.ts"
const FAILURES = "test/failures.test.ts"
const NEWS = "test/news.test.ts"
const RESTORE = "test/restore.test.ts"
const STOP_FORGE = "test/stop-forge.test.ts"
const STORE = "test/store.test.ts"
const T3 = "test/t3.test.ts"

/** A guard: its file, the text that guards, that text with the guard removed, and the test files that fail without it. */
const guards: readonly (readonly [name: string, file: string, guarded: string, removed: string, tests: readonly string[]])[] = [
  ["the integration read origin", "src/server.ts", "this.config.readOrigins.includes(origin)", "true", [DESK]],
  ["the integration read routes", "src/server.ts", "&& integrationRead(url)", "", [DESK]],
  ["GET only for integration reads", "src/server.ts", 'request.method === "GET" && this.config.readOrigins.length', "this.config.readOrigins.length", [DESK]],
  ["the Host check", "src/server.ts", "if (host === null || !this.answersTo(hostName(host))) return", "if (false) return", [DESK]],
  ["the app's header on an action", "src/server.ts", "if (!marked || !originOk)", "if (!originOk)", [DESK]],
  ["the Origin on an action", "src/server.ts", "if (!marked || !originOk)", "if (!marked)", [DESK]],
  ["an action sent as JSON", "src/server.ts", "return json(415,", "void json(415,", [ACT]],
  ["an action's ID", "src/server.ts", "      checkId(a.id)\n", "", [ACT]],
  ["an action's known fields", "src/act.ts", "for (const k of Object.keys(o)) if (!fields.includes(k)) throw", "for (const k of Object.keys(o)) if (false) throw", [ACT]],
  ["an action's required fields", "src/act.ts", "for (const k of fields) if (typeof o[k] !== \"string\") throw", "for (const k of fields) if (false) throw", [ACT]],
  ["a stop's reason on one line", "src/act.ts", "if (!oneLine(reason)) return refused(", "if (false) return refused(", [ACT]],
  ["a stop of an unknown mission", "src/act.ts", "if (!m || at.session.work.item(id)) return refused(`No mission", "if (false) return refused(`No mission", [ACT]],
  ["a stop of a stopped mission", "src/act.ts", 'if (m.dir.mission.status === "dropped") return refused(', "if (false) return refused(", [ACT]],
  ["a stop of a done mission", "src/act.ts", 'if (m.dir.mission.status === "done") return refused(', "if (false) return refused(", [ACT]],
  ["a stop with no forge remote", "src/act.ts", "  if (!remote)\n    return refused(\n      `This repository names no forge remote, so the Desk cannot publish a stop", "  if (false)\n    return refused(\n      `This repository names no forge remote, so the Desk cannot publish a stop", [ACT]],
  ["an action with no forge writes", "src/act.ts", "  at.writes\n    ? null\n    : refused(", "  true\n    ? null\n    : refused(", [ACT]],
  ["a plan's branch on the forge", "src/act.ts", "if (proposed && !(await gitOr(", "if (false && !(await gitOr(", [ACT]],
  ["a plan merged since the fetch, on a stop", "src/act.ts", "if (unagreed(there) !== proposed)", "if (false)", [ACT]],
  ["a stop's push leased on the tip read", "../delivery/src/writes.ts", "`--force-with-lease=refs/heads/${branch}:${from ?? \"\"}`, ", "", [STOP_FORGE]],
  ["a stop's push only of a descendant", "../delivery/src/writes.ts", "if (from && !(yield* git.isAncestor(from, commit)))", "if (false)", [STOP_FORGE]],
  ["finishing a stop whose pull request is open", "src/act.ts", 'if (m.dir.mission.status === "dropped" && !m.located.base && at.remote && at.writes) return finish(', "if (false) return finish(", [STOP_FORGE]],
  ["finishing only a drop the forge holds", "src/act.ts", 'if (!there || there.located.base || there.dir.mission.status !== "dropped" || !(await trackForge(clone, remote, own)))', "if (!there)", [STOP_FORGE]],
  ["no finish without an open pull request", "src/act.ts", "if (number === null) return refused(`Mission ${id} is stopped already", "if (false) return refused(`Mission ${id} is stopped already", [STOP_FORGE]],
  ["a plan merged before the close", "src/act.ts", "if (number === null && (await merged()))", "if (false)", [STOP_FORGE]],
  ["a plan merged before the push", "src/act.ts", "    if (await merged())\n", "    if (false)\n", [STOP_FORGE]],
  ["the forge named by the configured URL", "src/act.ts", '["config", "--get", `remote.${remote}.url`]', '["remote", "get-url", "--end-of-options", remote]', [STOP_FORGE]],
  ["the served repository's URL rewrites in the clone", "src/act.ts", '    if (nl > 0) await git(clone, ["config", "--local", "--add"', '    if (false) await git(clone, ["config", "--local", "--add"', [STOP_FORGE]],
  ["the gh failure names the command", "src/act.ts", "The stop is published once it is closed. ${closeCommand(written.branch, close)}", "The stop is published once it is closed.", [STOP_FORGE]],
  ["a push with no one to answer it", "../delivery/src/writes.ts", "`${commit}:refs/heads/${branch}`], undefined, unattended())", "`${commit}:refs/heads/${branch}`])", [STOP_FORGE]],
  ["the finishing command's literal comment", "src/act.ts", "`'${text.replaceAll(\"'\", `'\\\\''`)}'`", "JSON.stringify(text)", [STOP_FORGE]],
  ["an answer's words on one line", "src/act.ts", "if (!oneLine(words)) return refused(", "if (false) return refused(", [ACT]],
  ["an answer to an unknown item", "src/act.ts", "if (!i) return refused(`No item", "if (false) return refused(`No item", [ACT]],
  ["an answer only to an item that waits on the human", "src/act.ts", "if (!waitsOnHuman(i.dir.item)) return refused(", "if (false) return refused(", [ACT]],
  ["an answer with no forge remote", "src/act.ts", "if (!remote) return refused(`This repository names no forge remote, so the Desk cannot publish an answer", "if (false) return refused(`This repository names no forge remote, so the Desk cannot publish an answer", [ACT]],
  ["an answer under the configured caller", "src/act.ts", "{ from: at.caller, onto: target }", "{ onto: target }", [ACT]],
  ["an answer on its backlog branch as the forge has it", "src/act.ts", "  await trackForge(clone, remote, target)\n  await at.beforeWrite?.(clone)\n  const opened = await run(openSession(clone, HUMAN))\n  if (!opened.ok) return answerFor(opened.error)\n  // Where the answer belongs", "  await at.beforeWrite?.(clone)\n  const opened = await run(openSession(clone, HUMAN))\n  if (!opened.ok) return answerFor(opened.error)\n  // Where the answer belongs", [ACT]],
  ["a started item answered on its own branch", "src/act.ts", "return own ? { branch: config.branchPrefix + id, own } :", "return false ? { branch: config.branchPrefix + id, own } :", [ACT]],
  ["an answer on a started item's branch the forge has", "src/act.ts", "  if (own && !(await gitOr(", "  if (false && !(await gitOr(", [ACT]],
  ["the answer offered only where the forge has the started item's branch", "src/server.ts", "this.canPublish(dir, found.forge, answerOn)", "this.canPublish(dir, found.forge, null)", [ACT]],
  ["an answer's branch as the forge has the item now", "src/act.ts", "  if (now !== target)\n", "  if (false)\n", [ACT]],
  ["the answer offered only for an item that waits on the human", "src/server.ts", "can_answer: p.row.needs_human && !ended && this.canPublish(", "can_answer: this.canPublish(", [ACT]],
  ["the answer not offered for a finished item", "src/server.ts", "can_answer: p.row.needs_human && !ended && this.canPublish(", "can_answer: p.row.needs_human && this.canPublish(", [ACT]],
  ["core's refusal passed through", "src/act.ts", "if (error instanceof Refused) return refused(", "if (false) return refused(", [ACT]],
  ["no stop offered without forge writes", "src/server.ts", "if (!this.options.forge.writes || !forge) return false", "if (!forge) return false", [ACT]],
  ["no stop offered for a plan the forge lacks", "src/server.ts", "return Bun.spawnSync([\"git\", \"-C\", dir, \"rev-parse\", \"--verify\", \"--quiet\", \"--end-of-options\", `refs/remotes/${forge}/${branch}`]", "return true || Bun.spawnSync([\"git\", \"-C\", dir, \"rev-parse\", \"--verify\", \"--quiet\", \"--end-of-options\", `refs/remotes/${forge}/${branch}`]", [ACT]],
  ["POST only on an action", "src/server.ts", 'if (request.method !== "POST") return json(405', "if (false) return json(405", [DESK]],
  ["the ID check", "src/server.ts", "  if (!ok) throw bad(", "  if (false) throw bad(", [DESK]],
  ["a document's path", "src/server.ts", "    if (!path) throw bad(", "    if (false) throw bad(", [DESK]],
  ["a document's commit", "src/server.ts", "if (at !== null && !/^[0-9a-fA-F]{40}$/.test(at)) throw bad", "if (false) throw bad", [DESK]],
  ["a pull request's number", "src/server.ts", "if (!/^\\d{1,9}$/.test(pr)) throw bad", "if (false) throw bad", [DESK]],
  ["a repository's name", "src/config.ts", 'if (!name || /[/\\\\]/.test(name) || name === "." || name === "..") return null', "if (!name) return null", [DESK]],
  ["GET only on a route", "src/server.ts", "if (this.route(path, url, true)) return json(405", "if (false) return json(405", [DESK]],
  ["an app file inside the app", "src/server.ts", "if (inside && existsSync(file)", "if (existsSync(file)", [DESK]],
  ["records that do not read, in a list", "src/server.ts", "if (unread) throw new Failure(500, unread)", "", [NEWS]],
  ["a repository's list routes refusing a short list", "src/server.ts", "    const dir = await this.whole(name)\n    const page = await this.read(name, dir, `missions", "    const dir = this.served(name)\n    const page = await this.read(name, dir, `missions", [DESK]],
  ["bodies that do not read", "src/read.ts", "r.s.work.problems.filter(", "r.s.view.problems.filter(", [DESK]],
  ["item changes in an unagreed plan", "src/read.ts", "await standingChanged(r, id, fork, head, !onBase)", "await standingChanged(r, id, fork, head, false)", [DESK]],
  ["a record that does not read, on its page", "src/server.ts", "if (found.unread) throw new Failure(500, found.unread)", "", [DESK]],
  ["rebuilding when refs move", "src/server.ts", "if (kept && kept.key === key) return", "if (kept) return", [NEWS]],
  ["keeping a response while refs stay", "src/server.ts", "if (kept && kept.key === key) return structuredClone(kept.value) as T", "", [DESK]],
  ["reopening the session when refs move", "src/server.ts", "opened && opened.key === key ? opened.repo", "opened ? opened.repo", [NEWS]],
  ["an unknown configuration key", "src/config.ts", '  unknownKeys(raw, TOP, "the configuration", file)', "", [CONFIG]],
  ["an embedding origin", "src/config.ts", "    if (!isOrigin(origin)) throw", "    if (false) throw", [CONFIG]],
  ["the read token for polling and projects", "src/threads.ts", "new Client(config.command, config.url, READ)", 'new Client(config.command, config.url, "orchestration:operate")', [T3]],
  ["an operating token for a launch", "src/sessions.ts", "new Client(t3.command, t3.url, OPERATE, OPERATE_TTL)", 'new Client(t3.command, t3.url, "orchestration:read", OPERATE_TTL)', [T3]],
  ["revoking the operating token", "src/sessions.ts", "    await client.close()\n", "", [T3]],
  ["no operating token without the project", "src/sessions.ts", "  if (!project)\n    return refused(", "  if (false)\n    return refused(", [T3]],
  ["replacing a refused token once", "src/t3.ts", 'if ("refused" in posted) posted = await this.attempt(params)', "", [T3]],
  ["revoking a refused token", "src/t3.ts", "      if (token) await this.revoke(token)\n      return { refused: `T3 Code refused", "      return { refused: `T3 Code refused", [T3]],
  ["reopening a session T3 Code forgot", "src/t3.ts", "if (session !== null && (status === 400 || status === 404))", "if (false)", [T3]],
  ["the token kept out of an issue error", "src/t3.ts", "auth session issue printed no token as JSON`", "auth session issue printed ${ran.stdout}`", [T3]],
  ["revoking the token on stop", "src/main.ts", "  await desk.close().catch(() => undefined)\n", "", [T3]],
  ["waiting on stop for every accepted request", "src/server.ts", "    while (this.inFlight.size) await Promise.allSettled([...this.inFlight])\n", "", [T3]],
  ["refusing a request once stopping", "src/server.ts", "    if (this.closing) return json(503,", "    if (false) return json(503,", [T3]],
  ["tracking an action until it answers", "src/server.ts", "    this.inFlight.add(answered)\n", '    if (path !== "/api/action") this.inFlight.add(answered)\n', [ACT]],
  ["news kept by repository name with no inherited keys", "src/news.ts", "    const was = this.state.seen.get(repo)", "    const was = (Object.fromEntries(this.state.seen) as Record<string, Known>)[repo]", [NEWS]],
  ["a first look tells nothing", "src/news.ts", "const events = was ? this.compare(repo, was, missions) : []", "const events = this.compare(repo, was ?? { proposed: [], agreed: [] }, missions)", [NEWS]],
  ["news kept across a restart", "src/news.ts", "this.state = loaded(path)", "this.state = loaded(null)", [NEWS]],
  ["no news from a repository with an unread record", "src/server.ts", "const seen = await this.whole(name)\n        .then(() => this.read(", "const seen = await Promise.resolve()\n        .then(() => this.read(", [NEWS]],
  ["data outside the cache directory", "src/config.ts", "if (`${real(path)}${sep}`.startsWith(`${real(cache)}${sep}`))", "if (false)", [CONFIG]],
  ["data that a link takes into the cache directory", "src/config.ts", "if (`${real(path)}${sep}`.startsWith(`${real(cache)}${sep}`))", "if (`${path}${sep}`.startsWith(`${cache}${sep}`))", [CONFIG]],
  ["a data directory only its owner reads", "src/store.ts", "      chmodSync(dir, 0o700)\n", "", [STORE]],
  ["a database and backups that were readable by others", "src/store.ts", "if (existsSync(path)) chmodSync(path, 0o600)", "if (false) chmodSync(path, 0o600)", [STORE]],
  ["a database from a newer build", "src/store.ts", "if (version < 0 || version > migrations.length)", "if (false)", [STORE]],
  ["a newer database opened only to read", "src/database.ts", "new Database(file, { readonly: true })", "new Database(file)", [STORE]],
  ["a backup before a migration", "src/store.ts", "if (holds && version < migrations.length) writeBackup(found, backups, now())", "", [STORE]],
  ["a write acknowledged once it is on the disk", "src/store.ts", 'db.run("PRAGMA synchronous = FULL")', 'db.run("PRAGMA synchronous = NORMAL")', [STORE]],
  ["a write in one transaction", "src/store.ts", "return this.db.transaction(change).immediate()", "return change()", [CARDS]],
  ["a server whose database does not open", "src/main.ts", "  store = Store.open(config.data)\n} catch (e) {", "  store = Store.open(config.data)\n} catch (e) {\n  process.exit(1)", [STORE]],
  ["a backup named once it is checked", "src/backup.ts", 'if (said.join() !== "ok") throw', "if (false) throw", [STORE]],
  ["a backup written under another name", "src/backup.ts", 'const PARTIAL = ".partial-"', 'const PARTIAL = "atelier-server-"', [STORE]],
  ["a backup only its owner reads", "src/backup.ts", 'closeSync(openSync(partial, "wx", 0o600))', 'closeSync(openSync(partial, "wx", 0o644))', [STORE]],
  ["a backup dated in the future", "src/backup.ts", "times.filter((t) => t <= now.getTime()).at(-1)", "times.at(-1)", [STORE]],
  ["a backup on request of a schema it does not know", "src/backup.ts", "if (version < 1 || version > MIGRATIONS.length)", "if (false)", [STORE]],
  ["a backup on request that creates no database", "src/backup.ts", "if (!existsSync(file)) throw", "if (false) throw", [STORE]],
  ["one card for one origin_key", "src/cards.ts", "    if (existing) return { card: toCard(existing), created: false }\n", "", [CARDS]],
  ["one environment on a card", "src/cards.ts", "if (projectEnvironment && threadEnvironment && projectEnvironment !== threadEnvironment) throw", "if (false) throw", [CARDS]],
  ["cards ordered by instant", "src/cards.ts", "((r) => stored(r.created_at))", "((r) => r.created_at)", [CARDS]],
  ["text SQLite would change", "src/cards.ts", "if (!value.isWellFormed()) throw", "if (false) throw", [CARDS_API]],
  ["a restore stopped by a file it cannot move", "../../../docs/architecture/server.md", ' "$aside"/ || exit 1\n', ' "$aside"/\n', [RESTORE]],
  ["a state the card already has", "src/cards.ts", "    if (card.state === state) return null\n", "", [CARDS]],
  ["a snooze the card already has", "src/cards.ts", "return was === at || card.snoozed_until === to ? null :", "return false ? null :", [CARDS]],
  ["no snooze of a settled card", "src/cards.ts", 'if (card.state === "settled") throw', "if (false) throw", [CARDS]],
  ["a repeated reply", "src/cards.ts", "    if (card.reply_id === reply_id) return null\n", "", [CARDS]],
  ["no second reply once one is delivered", "src/cards.ts", 'if (card.state === "settled" && card.reply_delivered_at !== null) throw', "if (false) throw", [CARDS]],
  ["a delivery of another reply", "src/cards.ts", "if (card.reply_id !== reply_id) throw", "if (false) throw", [RESTORE]],
  ["a repeated delivery", "src/cards.ts", "    if (card.reply_delivered_at !== null) return null\n", "", [CARDS]],
  ["card routes on a loopback listener alone", "src/server.ts", 'if (isCardsPath(path) && (boundHost === "127.0.0.1" || boundHost === "::1"))', "if (isCardsPath(path))", [CARDS_API]],
  ["the token on a card route", "src/cards-api.ts", 'if (!opensCards(request.headers.get("authorization"), token))', "if (false)", [CARDS_API]],
  ["a token compared in constant time", "src/cards-token.ts", "crypto.timingSafeEqual(digest(header.slice(7)), token)", 'digest(header.slice(7)).toString("hex") === token.toString("hex")', [CARDS_API]],
  ["a token file others can read", "src/cards-token.ts", "if (found.mode & 0o066) throw", "if (false) throw", [CARDS_API]],
  ["a token file that holds something else", "src/cards-token.ts", "if (!/^[0-9a-f]{64}$/i.test(token)) throw", "if (false) throw", [CARDS_API]],
  ["a token file only its owner reads", "src/cards-token.ts", '{ mode: 0o600, flag: "wx" }', '{ mode: 0o644, flag: "wx" }', [CARDS_API]],
  ["a token file never replaced", "src/cards-token.ts", '{ mode: 0o600, flag: "wx" }', "{ mode: 0o600 }", [CARDS_API]],
  ["a server whose token file is unusable", "src/main.ts", "  token = loadCardsToken(config.cardsTokenFile)\n} catch (e) {", "  token = loadCardsToken(config.cardsTokenFile)\n} catch (e) {\n  process.exit(1)", [CARDS_API]],
  ["a card request's body within the limit", "src/cards-api.ts", 'if (!body) return refusal("too-large"', 'if (false) return refusal("too-large"', [CARDS_API]],
  ["a body over the limit read to its end", "src/cards-api.ts", "    if (size > limit) parts = []\n", "    if (size > limit) return null\n", [CARDS_API]],
  ["a card request's body in UTF-8", "src/cards-api.ts", 'new TextDecoder("utf-8", { fatal: true })', "new TextDecoder()", [CARDS_API]],
  ["an import of the whole file or none of it", "src/cards-file.ts", "return store.write(() => {", "return ((run: () => { imported: number; present: number }) => run())(() => {", [CARDS_FILE]],
  ["an import over a stored card that differs", "src/cards-file.ts", "if (differing.length) throw", "if (false) throw", [CARDS_FILE]],
  ["an import of another card's origin_key", "src/cards-file.ts", "if (holder) throw", "if (false) throw", [CARDS_FILE]],
  ["an import of a key that is no column", "src/cards-file.ts", "if (Object.keys(given).length !== COLUMNS.length) throw", "if (false) throw", [CARDS_FILE]],
  ["an import of a value the table would not hold", "src/cards-file.ts", "if (!takes(given[column])) throw", "if (false) throw", [CARDS_FILE]],
  ["an import of text SQLite would change", "src/cards-file.ts", 'typeof v === "string" && v.isWellFormed()', 'typeof v === "string"', [CARDS_FILE]],
  ["an import of a time finer than a microsecond", "src/cards-file.ts", " && !/\\.\\d{7}/.test(v)", "", [CARDS_FILE]],
  ["an import in UTF-8", "src/cards-file.ts", 'new TextDecoder("utf-8", { fatal: true })', "new TextDecoder()", [CARDS_FILE]],
  ["an import's limit apart from a card's", "src/cards-api.ts", "limit: 64,", "limit: 1,", [CARDS_API]],
  ["a backup beside one whose partial file goes", "src/backup.ts", "statSync(join(dir, n), { throwIfNoEntry: false })", "statSync(join(dir, n))", [STORE]],
  ["no hook counted as a failed test", "test/failures.ts", '    if (test !== "(unnamed)") out.push(test)', "    out.push(test)", [FAILURES]],
  ["only a test case with a failure counted", "test/failures.ts", '    if (name === undefined || !/<(failure|error)\\b/.test(m[2] ?? "")) continue', "    if (name === undefined) continue", [FAILURES]],
]

const missed: string[] = []

const reports = mkdtempSync(join(tmpdir(), "desk-controls-"))
process.on("exit", () => rmSync(reports, { recursive: true, force: true }))

/** Runs `tests` as every guard does: exit status, and how many named tests Bun's JUnit report records as failed (failures.ts). */
function runTests(tests: readonly string[]): { code: number | null; failed: number } {
  const report = join(reports, "report.xml")
  rmSync(report, { force: true })
  const p = Bun.spawnSync(["bun", "test", "--bail", "--reporter=junit", `--reporter-outfile=${report}`, ...tests], { cwd: here, stdout: "ignore", stderr: "ignore" })
  // No report, as when a module does not load, records no test failing.
  return { code: p.exitCode, failed: existsSync(report) ? failedTests(readFileSync(report, "utf8")).length : 0 }
}

/** Whether a run is a test failing: exit 1 with at least one test named failed. Never a runner error, an error outside a test or a signal. */
const testFailed = (r: { code: number | null; failed: number }) => r.code === 1 && r.failed > 0

for (const t of new Set(guards.flatMap((g) => g[4])))
  if (!t.endsWith(".test.ts") || !existsSync(join(here, t))) missed.push(`${t} is named by a guard and is not an existing *.test.ts file`)
if (!missed.length)
  for (const key of new Set(guards.map((g) => JSON.stringify(g[4])))) {
    const r = runTests(JSON.parse(key))
    if (r.code !== 0 || r.failed !== 0) missed.push(`${JSON.parse(key).join(", ")} do not pass with every guard in place (exit ${r.code}, ${r.failed} failed), so they would catch anything`)
  }
if (missed.length) {
  console.error(missed.join("\n"))
  process.exit(1)
}
const started = Date.now()
for (const [name, rel, guarded, removed, tests] of guards) {
  const file = join(here, rel)
  const text = readFileSync(file, "utf8")
  const count = text.split(guarded).length - 1
  if (count !== 1) {
    missed.push(`${name}: its text is in ${rel} ${count} times, not once`)
    continue
  }
  if (!tests.length) {
    missed.push(`${name}: it names no test file`)
    continue
  }
  writeFileSync(file, text.replace(guarded, removed))
  let failed: boolean
  try {
    failed = testFailed(runTests(tests))
  } finally {
    writeFileSync(file, text)
  }
  console.log(`${failed ? "caught" : "MISSED"}: ${name}`)
  if (!failed) missed.push(`${name}: no test in ${tests.join(", ")} fails without it`)
}
if (missed.length) {
  console.error(`\n${missed.length} guard(s) not covered:\n${missed.map((m) => `- ${m}`).join("\n")}`)
  process.exit(1)
}
console.log(`\nEvery one of the ${guards.length} guards is caught by a test, in ${Math.round((Date.now() - started) / 1000)}s.`)
