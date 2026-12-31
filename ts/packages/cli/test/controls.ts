// Negative controls for the pre-commit hook's record rules, its rule for declared documents and `merge`'s, the pre-push
// hook's rule for a base with no forge, and where `card` sends the cards
// token, whom it names as a card's writer and what it takes for an export, and
// where `guide` answers without a project, what its role may say and what a
// project may put in a bundled guide's place, and what `snapshot` lets out and
// where `snapshot --send` sends it:
// removes each guard in turn, runs only the test files that cover it, and puts the guard
// back. Every guard must make a named test fail when removed; the run exits
// non-zero naming any that does not. ../../delivery/test/run-controls.ts
// says how a run is judged.
//
//   bun test/controls.ts           (from ts/packages/cli)
//   bun test/controls.ts --texts   only checks each guard's text is in its file once, in seconds
import { join } from "node:path"
import { type Guard, runControls } from "../../delivery/test/run-controls.ts"

const HOOKS = "test/hooks.test.ts"
const PRE_PUSH = "test/pre-push.test.ts"
const CARD = "test/card.test.ts"
const GUIDE = "test/guide.test.ts"
const PROJECT = "test/project.test.ts"
const SNAPSHOT = "test/snapshot.test.ts"
const SEND = "test/send.test.ts"
const WORKFLOW = "../workflow/test/workflow.test.ts"
const DOCUMENTS = "test/documents.test.ts"

const guards: readonly Guard[] = [
  { name: "the hook's validity rule", file: "src/hooks.ts", guarded: "for (const p of validate(snap.items, snap.missions, snap.unreadReviews))", removed: "for (const p of [] as { file: string; field: string; message: string }[])", tests: [HOOKS] },
  { name: "the hook's rule for declared documents", file: "src/hooks.ts", guarded: "declared?.documents.problems ?? []", removed: "[] as { file: string; message: string }[]", tests: [DOCUMENTS], filter: "the hook refuses" },
  { name: "merge's rule for declared documents", file: "../delivery/src/merge.ts", guarded: "\"catalog\" in declares ? yield* documentProblems(files, declares) : []", removed: "\"catalog\" in declares ? [] as { file: string; message: string }[] : []", tests: ["../delivery/test/scoped-checks.test.ts"], filter: "the documents the merged tree declares" },
  { name: "a review that does not read drops only itself when read for validation", file: "../core/src/repository.ts", guarded: "if (!lenient) throw name ? e : new RecordProblem(problem)", removed: "throw name ? e : new RecordProblem(problem)", tests: [HOOKS] },
  { name: "a mission with a conditional plan review is kept for validation", file: "../core/src/repository.ts", guarded: "const conditional = !lenient && reviews.find(", removed: "const conditional = reviews.find(", tests: [HOOKS] },
  { name: "validate's conditional plan review check", file: "../core/src/validate.ts", guarded: "if (r.review.verdict === \"conditional\") problems.push(", removed: "if (false) problems.push(", tests: [HOOKS] },
  { name: "validate's Outcome check", file: "../core/src/validate.ts", guarded: "if (section(mission.body, 2, \"Outcome\") === undefined) problems.push(", removed: "if (false) problems.push(", tests: [HOOKS] },
  { name: "validate's Goal check", file: "../core/src/validate.ts", guarded: "if (section(item.body, 2, \"Goal\") === undefined) problem(", removed: "if (false) problem(", tests: [HOOKS] },
  { name: "validate's blocked_by check", file: "../core/src/validate.ts", guarded: "for (const blocker of item.blockedBy) if (!items.has(blocker))", removed: "for (const blocker of item.blockedBy) if (false)", tests: [HOOKS] },
  { name: "pre-push passes only the merges merge recorded", file: "src/hooks.ts", guarded: "if (!landed.has(commit)) out.push(", removed: "if (false) out.push(", tests: [PRE_PUSH] },
  { name: "pre-push refuses a push that drops the remote's commits", file: "src/hooks.ts", guarded: "if (!fresh && (yield* git.exec([...STORED, \"merge-base\", \"--is-ancestor\", remote, local])).code !== 0) out.push(", removed: "if (false) out.push(", tests: [PRE_PUSH] },
  { name: "pre-push refuses a shallow clone", file: "src/hooks.ts", guarded: "if ((yield* git.text([\"rev-parse\", \"--is-shallow-repository\"])).trim() === \"true\")", removed: "if (false)", tests: [PRE_PUSH] },
  { name: "pre-push refuses a remote tip this clone does not hold", file: "src/hooks.ts", guarded: "if (!fresh && (yield* git.exec([...STORED, \"cat-file\", \"-e\", `${remote}^{commit}`])).code !== 0) {", removed: "if (false) {", tests: [PRE_PUSH] },
  { name: "pre-push reads history without replacement refs", file: "src/hooks.ts", guarded: 'const STORED = ["--no-replace-objects"]', removed: "const STORED: string[] = []", tests: [PRE_PUSH] },
  { name: "pre-push refuses a grafts file", file: "src/hooks.ts", guarded: "if (existsSync(grafts)) return [", removed: "if (false) return [", tests: [PRE_PUSH] },
  { name: "pre-push refuses every base move with a forge named", file: "src/hooks.ts", guarded: "if (moves.length && config.forgeRemote !== null)\n          return {", removed: "if (false)\n          return {", tests: [PRE_PUSH] },
  { name: "merge takes back the record of a merge that did not land", file: "../delivery/src/merge.ts", guarded: "yield* forgetLanded(g, commit).pipe(Effect.ignore)", removed: "void forgetLanded", tests: [PRE_PUSH] },
  { name: "card refuses a server that is not loopback", file: "src/card.ts", guarded: "if (!/^(?:localhost|127\\.\\d+\\.\\d+\\.\\d+|\\[::1\\])$/.test(url.hostname)) throw", removed: "if (false) throw", tests: [CARD], filter: "not loopback" },
  { name: "card sends its token past a proxy and along no redirect", file: "src/card.ts", guarded: "  return new Promise((done, failed) => {", removed: "  return fetch(url, { method, body, headers: { authorization: `Bearer ${token}` } }).then(async (r) => ({ status: r.status, text: await r.text() }))\n  return new Promise((done, failed) => {", tests: [CARD], filter: "past a proxy" },
  { name: "card sends only what has a token's form", file: "src/card.ts", guarded: "if (!/^[0-9a-f]{64}$/i.test(held)) throw", removed: "if (false) throw", tests: [CARD], filter: "holds no token" },
  { name: "card add takes no other harness's session for a T3 thread", file: "src/card.ts", guarded: "(values.thread ?? env.T3CODE_THREAD_ID)?.trim()", removed: "(values.thread ?? (env.T3CODE_THREAD_ID || env.CLAUDE_CODE_SESSION_ID))?.trim()", tests: [CARD], filter: "with no thread" },
  { name: "card add needs its writer with --no-thread too", file: "src/card.ts", guarded: "if (!writer) throw", removed: "if (!writer && !values[\"no-thread\"]) throw", tests: [CARD], filter: "with no thread" },
  { name: "card export takes no other server's answer for an empty export", file: "src/card.ts", guarded: "(answer.type?.startsWith(JSON_LINES) ? answer.text : null)", removed: "answer.text", tests: [CARD], filter: "not an empty file" },
  { name: "card import --verify fails on a difference", file: "src/card.ts", guarded: "code: c.missing.length + c.differs.length + c.extra.length ? 1 : 0", removed: "code: 0", tests: [CARD], filter: "--verify names" },
  { name: "card import --verify compares the rows' own keys", file: "src/card.ts", guarded: "Object.hasOwn(row, c) && Object.hasOwn(other, c) && ", removed: "", tests: [CARD], filter: "every object inherits" },
  { name: "guide takes no error looking for a project for its absence", file: "src/main.ts", guarded: "yield* findProject(values.repo)", removed: "yield* findProject(values.repo).pipe(Effect.catch(() => Effect.succeed({ present: false as const, root: null })))", tests: [GUIDE], filter: "is an error" },
  { name: "nothing of an untrusted clone's project runs", file: "../core/src/trust.ts", guarded: "if ((yield* trusted(git, env)).trusted) return\n", removed: "return\n", tests: [PROJECT], filter: "is refused in one line" },
  { name: "a branch's own project runs only in a trusted clone", file: "../core/src/declared.ts", guarded: "    yield* mayRunChange(git, files.where, env)\n", removed: "", tests: ["../core/test/project.test.ts"], filter: "runs only in a trusted clone" },
  { name: "handlers run from the base's tip alone", file: "../core/src/trust.ts", guarded: "if (commit !== base.tip) return yield*", removed: "if (false) return yield*", tests: [WORKFLOW], filter: "the library's validate refuses a project" },
  { name: "a handler that is no function is refused, not left out", file: "../workflows/src/evaluate.ts", guarded: "if (typeof v !== \"function\") throw", removed: "if (false) throw", tests: [WORKFLOW], filter: "refuses every command that reads the project" },
  { name: "a validator that did not answer never passes", file: "../workflow/src/engine.ts", guarded: "return refuse(e instanceof NotTheBase", removed: "return { passed: true, refused: null, problems: [], ran: [] } as Validation\n      return refuse(e instanceof NotTheBase", tests: [WORKFLOW], filter: "is refused, never passed" },
  { name: "an answer from a process that failed does not count", file: "../core/src/project.ts", guarded: "child.exitCode === 0 ? answerIn(at.dir) : undefined", removed: "answerIn(at.dir)", tests: [WORKFLOW], filter: "is refused, never passed" },
  { name: "an answer in another shape does not count", file: "../core/src/project.ts", guarded: "Option.getOrUndefined(decodeAnswer(JSON.parse(readFileSync(join(dir, ANSWER_FILE), \"utf8\"))))", removed: "JSON.parse(readFileSync(join(dir, ANSWER_FILE), \"utf8\")) as Answer", tests: [WORKFLOW], filter: "is refused, never passed" },
  { name: "a branch whose project is the base's is not run", file: "../core/src/declared.ts", guarded: "if (base && digestOf(modules) === base.digest) return base\n", removed: "", tests: ["../core/test/project.test.ts"], filter: "gets the base's own answer" },
  { name: "guide shows what is wrong with a project instead of the bundled guidance", file: "src/main.ts", guarded: "if (project && opened.failure instanceof Untrusted) return yield* alone(", removed: "if (project) return yield* alone(", tests: [GUIDE], filter: "is an error" },
  { name: "a project on another branch is a project", file: "../core/src/presence.ts", guarded: "if (evidence) return { present: true, evidence }", removed: "", tests: [GUIDE], filter: "nothing naming the base" },
  { name: "a damaged .git directory is not a directory outside Git", file: "../core/src/presence.ts", guarded: "if (yield* look(() => exists(join(at, \".git\"))))", removed: "if (false)", tests: [GUIDE], filter: "a damaged .git directory is" },
  { name: "a project inside an outer repository is not the outer one", file: "../core/src/presence.ts", guarded: "for (const at of yield* upTo(dir, root))", removed: "for (const at of (yield* upTo(dir, root)).slice(0, 0))", tests: [GUIDE], filter: "inside a plain repository" },
  { name: "a remote's default branch that is gone is not a plain repository", file: "../core/src/presence.ts", guarded: "for (const remote of new Set([...saved, yield* forgeRemote(git)]))", removed: "for (const remote of saved.slice(saved.length))", tests: [GUIDE], filter: "default branch that is gone" },
  { name: "the implementer's role holds no tracker step", file: "../workflow/guidance/default/roles/implementer.md", guarded: "When you finish, say what", removed: "Run `atelier submit`. When you finish, say what", tests: [GUIDE], filter: "holds no tracker step" },
  { name: "the reviewer's role holds no tracker step", file: "../workflow/guidance/default/roles/reviewer.md", guarded: "Say what you checked and how", removed: "Run `atelier verdict`. Say what you checked and how", tests: [GUIDE], filter: "holds no tracker step" },
  { name: "a project's addition to a role its seat leaves on demand is still pointed at", file: "../workflow/src/guide.ts", guarded: "from.own.has(role) && !seated.includes(role) ? [role, ...seated] : seated", removed: "seated", tests: [GUIDE], filter: "addition to a role keeps its readers" },
  { name: "a role read by its address in a project names its steps", file: "src/workflow.ts", guarded: "base && PROCEDURES[g.address]", removed: "null as string | null", tests: [GUIDE], filter: "names its procedure in a project" },
  { name: "a wrong `replace` is refused, not read as the bundled text", file: "../workflow/src/guide.ts", guarded: "if (wrong.length) throw", removed: "if (false) throw", tests: [GUIDE], filter: "an address nothing has is refused" },
  { name: "a procedure is not replaced", file: "../workflow/src/guide.ts", guarded: "if (procedure(a)) return [", removed: "if (false) return [", tests: [GUIDE], filter: "a bundled procedure is refused" },
  { name: "a blank replacement is not served", file: "../workflow/src/guide.ts", guarded: "return d.text.trim() === \"\" ? [", removed: "return false ? [", tests: [GUIDE], filter: "blank replacement text is refused" },
  { name: "the text of a replacement that is left out is left out too", file: "../workflow/src/guide.ts", guarded: "if (left.has(a)) continue", removed: "", tests: [GUIDE], filter: "without the target skips" },
  { name: "every string of a snapshot is scrubbed", file: "../core/src/snapshot.ts", guarded: "const whole = scrub(", removed: "const whole = (", tests: [SNAPSHOT], filter: "no free text" },
  { name: "a snapshot's lists are capped", file: "../core/src/snapshot.ts", guarded: ".slice(0, SNAPSHOT_CAPS[name])", removed: "", tests: [SNAPSHOT], filter: "the size has a bound" },
  { name: "a snapshot fetches no record", file: "../core/src/snapshot.ts", guarded: "offline: true, ", removed: "", tests: [SNAPSHOT], filter: "fetches nothing" },
  { name: "a snapshot fetches no history", file: "../core/src/snapshot.ts", guarded: "new Git(view.root, OFFLINE)", removed: "new Git(view.root)", tests: [SNAPSHOT], filter: "fetches nothing" },
  { name: "a snapshot says when a record is missing from it", file: "../core/src/snapshot.ts", guarded: "incomplete: work.problems.length > 0", removed: "incomplete: false", tests: [SNAPSHOT], filter: "incomplete says" },
  ...(["a redirect is not followed", "a proxy named"] as const).map((filter) => ({
    name: `snapshot --send: ${filter}`, file: "src/send.ts", guarded: "  return new Promise((done, failed) => {",
    removed: "  return fetch(url, { method: \"PUT\", headers: { ...headers, \"content-type\": \"application/json\" }, body: new Uint8Array(body) }).then(async (r) => ({ status: r.status, text: await r.text() }))\n  return new Promise((done, failed) => {", tests: [SEND], filter,
  })),
  { name: "snapshot --send checks a certificate whatever the environment says", file: "src/send.ts", guarded: "      rejectUnauthorized: true,\n", removed: "", tests: [SEND], filter: "a certificate nobody" },
  { name: "snapshot --send reads a bounded answer", file: "src/send.ts", guarded: "if (size <= SEND_MAX) return parts.push(part)", removed: "return parts.push(part)", tests: [SEND], filter: "only an acknowledgement" },
  { name: "snapshot --send takes only status 200", file: "src/send.ts", guarded: "if (status !== 200) throw", removed: "if (false) throw", tests: [SEND], filter: "only an acknowledgement" },
  { name: "snapshot --send takes no acknowledgement of something else", file: "src/send.ts", guarded: "if (said.slug !== s.slug || said.revision !== s.revision) throw", removed: "if (false) throw", tests: [SEND], filter: "only an acknowledgement" },
  { name: "snapshot --send refuses plain http off this host", file: "src/send.ts", guarded: "if (url.protocol === \"http:\" && ", removed: "if (false && ", tests: [SEND], filter: "plain http off" },
  { name: "snapshot --send refuses an address that reads as another", file: "src/send.ts", guarded: " || (given !== url.href && `${given}/` !== url.href))", removed: ")", tests: [SEND], filter: "plain http off" },
  { name: "snapshot --send refuses a receiver file others can read", file: "src/send.ts", guarded: "if (found.mode & 0o066) throw", removed: "if (false) throw", tests: [SEND], filter: "the host's file" },
  { name: "snapshot --send refuses a receiver file in a repository", file: "src/send.ts", guarded: "if (existsSync(join(at, \".git\"))) throw", removed: "if (false) throw", tests: [SEND], filter: "the host's file" },
  { name: "snapshot --send sends under no slug that was changed", file: "src/send.ts", guarded: "if (!SLUG.test(s.slug)) throw", removed: "if (false) throw", tests: [SEND], filter: "a slug the length cap" },
  { name: "snapshot --send refuses a body over the contract's size", file: "src/send.ts", guarded: "if (body.length > SEND_MAX) throw", removed: "if (false) throw", tests: [SEND], filter: "a slug the length cap" },
]

runControls(join(import.meta.dir, ".."), guards)
