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
  ["an action sent as JSON", "src/server.ts", "return json(415,", "void json(415,"],
  ["an action's ID", "src/server.ts", "      checkId(a.id)\n", ""],
  ["an action's known fields", "src/act.ts", "for (const k of Object.keys(o)) if (!fields.includes(k)) throw", "for (const k of Object.keys(o)) if (false) throw"],
  ["an action's required fields", "src/act.ts", "for (const k of fields) if (typeof o[k] !== \"string\") throw", "for (const k of fields) if (false) throw"],
  ["a stop's reason on one line", "src/act.ts", "if (!oneLine(reason)) return refused(", "if (false) return refused("],
  ["a stop of an unknown mission", "src/act.ts", "if (!m || at.session.work.item(id)) return refused(`No mission", "if (false) return refused(`No mission"],
  ["a stop of a stopped mission", "src/act.ts", 'if (m.dir.mission.status === "dropped") return refused(', "if (false) return refused("],
  ["a stop of a done mission", "src/act.ts", 'if (m.dir.mission.status === "done") return refused(', "if (false) return refused("],
  ["a stop with no forge remote", "src/act.ts", "  if (!remote)\n    return refused(\n      `This repository names no forge remote, so the Desk cannot publish a stop", "  if (false)\n    return refused(\n      `This repository names no forge remote, so the Desk cannot publish a stop"],
  ["an action with no forge writes", "src/act.ts", "  at.writes\n    ? null\n    : refused(", "  true\n    ? null\n    : refused("],
  ["a plan's branch on the forge", "src/act.ts", "if (proposed && !(await gitOr(", "if (false && !(await gitOr("],
  ["a plan merged since the fetch, on a stop", "src/act.ts", "if (unagreed(there) !== proposed)", "if (false)"],
  ["a go-ahead's words on one line", "src/act.ts", "if (!oneLine(direction)) return refused(", "if (false) return refused("],
  ["a go-ahead's commit", "src/act.ts", "if (!/^[0-9a-f]{40}$/.test(commit)) return refused(", "if (false) return refused("],
  ["a go-ahead for an unknown plan", "src/act.ts", "if (!m || at.session.work.item(id)) return refused(`No plan", "if (false) return refused(`No plan"],
  ["a go-ahead only for a proposed plan", "src/act.ts", 'if (!unagreed(m) || m.dir.mission.status === "dropped")\n    return refused(', "if (false)\n    return refused("],
  ["a go-ahead from a caller who reviewed the plan, as the forge has it", "src/act.ts", "  if (fresh) return fresh\n", ""],
  ["a go-ahead for the plan commit read", "src/act.ts", "  if (tip !== commit)\n", "  if (false)\n"],
  ["a plan merged since the fetch, on a go-ahead", "src/act.ts", "if (!there || !unagreed(there)) return refused(", "if (false) return refused("],
  ["an answer's words on one line", "src/act.ts", "if (!oneLine(words)) return refused(", "if (false) return refused("],
  ["an answer to an unknown item", "src/act.ts", "if (!i) return refused(`No item", "if (false) return refused(`No item"],
  ["an answer only to an item that waits on the human", "src/act.ts", "if (!waitsOnHuman(i.dir.item)) return refused(", "if (false) return refused("],
  ["an answer with no forge remote", "src/act.ts", "if (!remote) return refused(`This repository names no forge remote, so the Desk cannot publish an answer", "if (false) return refused(`This repository names no forge remote, so the Desk cannot publish an answer"],
  ["an answer under the configured caller", "src/act.ts", "{ from: at.caller, onto: target }", "{ onto: target }"],
  ["an answer on its backlog branch as the forge has it", "src/act.ts", "  await trackForge(clone, remote, target)\n  await at.beforeWrite?.(clone)\n  const opened = await run(openSession(clone, HUMAN))\n  if (!opened.ok) return answerFor(opened.error)\n  // Where the answer belongs", "  await at.beforeWrite?.(clone)\n  const opened = await run(openSession(clone, HUMAN))\n  if (!opened.ok) return answerFor(opened.error)\n  // Where the answer belongs"],
  ["a started item answered on its own branch", "src/act.ts", "return own ? { branch: config.branchPrefix + id, own } :", "return false ? { branch: config.branchPrefix + id, own } :"],
  ["an answer on a started item's branch the forge has", "src/act.ts", "  if (own && !(await gitOr(", "  if (false && !(await gitOr("],
  ["the answer offered only where the forge has the started item's branch", "src/server.ts", "this.canPublish(dir, found.forge, answerOn)", "this.canPublish(dir, found.forge, null)"],
  ["an answer's branch as the forge has the item now", "src/act.ts", "  if (now !== target)\n", "  if (false)\n"],
  ["the answer offered only for an item that waits on the human", "src/server.ts", "can_answer: p.row.needs_human && !ended && this.canPublish(", "can_answer: this.canPublish("],
  ["the answer not offered for a finished item", "src/server.ts", "can_answer: p.row.needs_human && !ended && this.canPublish(", "can_answer: p.row.needs_human && this.canPublish("],
  ["core's refusal passed through", "src/act.ts", "if (error instanceof Refused) return refused(", "if (false) return refused("],
  ["no stop or go-ahead offered without forge writes", "src/server.ts", "if (!this.options.forge.writes || !forge) return false", "if (!forge) return false"],
  ["no stop offered for a plan the forge lacks", "src/server.ts", "return Bun.spawnSync([\"git\", \"-C\", dir, \"rev-parse\", \"--verify\", \"--quiet\", \"--end-of-options\", `refs/remotes/${forge}/${branch}`]", "return true || Bun.spawnSync([\"git\", \"-C\", dir, \"rev-parse\", \"--verify\", \"--quiet\", \"--end-of-options\", `refs/remotes/${forge}/${branch}`]"],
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
  ["the read token for polling and projects", "src/threads.ts", "new Client(config.command, config.url, READ)", 'new Client(config.command, config.url, "orchestration:operate")'],
  ["an operating token for a launch", "src/sessions.ts", "new Client(t3.command, t3.url, OPERATE, OPERATE_TTL)", 'new Client(t3.command, t3.url, "orchestration:read", OPERATE_TTL)'],
  ["revoking the operating token", "src/sessions.ts", "    await client.close()\n", ""],
  ["no operating token without the project", "src/sessions.ts", "  if (!project)\n    return refused(", "  if (false)\n    return refused("],
  ["replacing a refused token once", "src/t3.ts", 'if ("refused" in posted) posted = await this.attempt(params)', ""],
  ["revoking a refused token", "src/t3.ts", "      if (token) await this.revoke(token)\n      return { refused: `T3 Code refused", "      return { refused: `T3 Code refused"],
  ["reopening a session T3 Code forgot", "src/t3.ts", "if (session !== null && (status === 400 || status === 404))", "if (false)"],
  ["the token kept out of an issue error", "src/t3.ts", "auth session issue printed no token as JSON`", "auth session issue printed ${ran.stdout}`"],
  ["revoking the token on stop", "src/main.ts", "  await desk.close().catch(() => undefined)\n", ""],
  ["waiting on stop for every accepted request", "src/server.ts", "    while (this.inFlight.size) await Promise.allSettled([...this.inFlight])\n", ""],
  ["refusing a request once stopping", "src/server.ts", "    if (this.closing) return json(503,", "    if (false) return json(503,"],
  ["tracking an action until it answers", "src/server.ts", "    this.inFlight.add(answered)\n", '    if (path !== "/api/action") this.inFlight.add(answered)\n'],
  ["news kept by repository name with no inherited keys", "src/news.ts", "    const was = this.state.seen.get(repo)", "    const was = (Object.fromEntries(this.state.seen) as Record<string, Known>)[repo]"],
  ["a first look tells nothing", "src/news.ts", "const events = was ? this.compare(repo, was, missions) : []", "const events = this.compare(repo, was ?? { proposed: [], agreed: [] }, missions)"],
  ["news kept across a restart", "src/news.ts", "this.state = loaded(path)", "this.state = loaded(null)"],
  ["no news from a repository with an unread record", "src/server.ts", "const seen = await this.whole(name)\n        .then(() => this.read(", "const seen = await Promise.resolve()\n        .then(() => this.read("],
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
