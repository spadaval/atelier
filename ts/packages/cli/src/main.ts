// atelier: the TypeScript replacement's CLI. Each command prints text for
// a person or agent, or with --json the same account other clients read. The
// lifecycle commands commit their record change to the right branch;
// `submit` also pushes the branch to the forge's remote and opens its pull
// request, and `merge` lands a branch, through the forge where there is one
// (`@atelier/delivery`).
import { Effect } from "effect"
import { resolve } from "node:path"
import { parseArgs } from "node:util"
import {
  type Answer,
  type Condition,
  type Done,
  type Entry,
  type Fields,
  type MissionView,
  type NewItem,
  type Orientation,
  type Overridden,
  SKIP_VARIABLE,
  type RepositoryView,
  type Session,
  ConfigError,
  Untrusted,
  Git,
  Refused,
  Work,
  WriteRefused,
  NEEDS_HUMAN,
  blockerSatisfied,
  claim,
  claimNew,
  close,
  drop,
  file,
  findProject,
  history,
  identity,
  isFinished,
  lead,
  logLine,
  mergeGate,
  openRepository,
  openReview,
  openSession,
  plan,
  planGate,
  projectAtBase,
  proposalGate,
  readable,
  respond,
  rule,
  set,
  snapshot,
  submit,
  takeFinding,
  verdict,
} from "@atelier/core"
import type { Forge } from "@atelier/core"
import { VERSION, startBacklog } from "@atelier/core"
import { NotYet, PruneRefused, type PublishCommand, Unfinished, merge, prune, publish, pullRequestText, setupHarness, setupHooks, share } from "@atelier/delivery"
import { AFFECTED_HELP, type ProjectCheck, affected, affectedText, checkProject, fails, forecastLines, heldForecasts, heldUserFacing, projectText, userFacingLines } from "./components.ts"
import { render } from "./render.ts"
import { type Pointer, WORKFLOWS, WORKFLOW_COMMANDS, WORKFLOW_HELP, WorkflowUsage, guidancePointers, guideAlone, pointerLines, runTrust, renderGuidance, runWorkflow } from "./workflow.ts"
import { PATTERNS_HELP, PatternsUsage, runPatterns } from "./patterns.ts"
import { DOCS_HELP, DocsUsage, runDocs } from "./docs.ts"
import { isHook, runHook } from "./hooks.ts"
import { EVAL_COMMANDS, EVAL_DETAIL_HELP, EVAL_HELP, EvalUsageError, runEval } from "./eval.ts"
import { OPEN_HELP, openProjectLink } from "./open.ts"
import { CardUsage, isCard, runCard } from "./card.ts"
import { sendSnapshot } from "./send.ts"

const HELP = `atelier: Atelier's work from Git, and the commands that change it.

Reading (writes nothing):
  status                         what the caller holds and does next, and the backlog
  show <ID>                      one item or mission, with where it was read from
  open <ADDRESS> --sources FILE [--json]
                                 a portable Markdown or mission link at an explicitly granted local revision
  list [--done] [--startable] [--blocked] [--needs-human] [--mine] [--proposed] [--mission M] [--label L]
                                 every open (or finished) item by mission; each flag given narrows it
  list --deferred | --disputed [--mission M]
                                 instead, unsettled deferred findings of done items, or what is disputed
  check [--staged]               records that do not read, and what is wrong with the checkout's atelier.ts,
                                 the components it declares and their documents; with --staged, only the
                                 index's, which the pre-commit hook checks with the staged records; exit 1 if any
${AFFECTED_HELP}
  gate <ID> | gate <BRANCH>      whether an approved item, a proposed plan, or a branch's plan changes may merge,
                                 and what holds it
  log [<ID>] [--all]             each commit that changed records, newest first (--all: oldest first), with each override
${PATTERNS_HELP}
${DOCS_HELP}
  snapshot                       the repository's state as one small JSON document for a reader on another machine:
                                 what waits on a human, the missions, what is in review and what can start next
  snapshot --send                send it, in place of printing it, to the receiver that
                                 ~/.config/atelier/snapshot-receiver.toml names; exit 1 unless the receiver says it took it

Changing (each commits to one branch and pushes nothing):
  plan "<title>"                 a new mission on its own branch, planned by you
  new "<title>" [--in MISSION] [--branch B] [--blocked-by IDS] [--priority P] [--from ITEM/FINDING]
                                 an open item, filed on a branch that will merge; --from takes
                                 a done item's deferred finding into it
  lead <MISSION> [--branch B]    lead an agreed mission (on a backlog branch)
  start <ID> | start --new "<title>" [--in MISSION]
                                 start an item on its branch, or take one over
  start --backlog <SLUG>         make the branch backlog/<SLUG> at the base's tip, for record changes
                                 tied to no item or mission (any --branch backlog/<SLUG> also makes it)
  submit [<ID>]                  send your item to review
  review <ID> [--branch B]       open this round's review of an item, a plan, or an agreed
                                 plan's amendment on backlog branch B
  verdict approve|conditional|changes [<ID>] [--model M] [--branch B]
                                 record your verdict with the review you wrote
  respond <FINDING> --fixed [COMMIT] | --rebutted "<fact>" | --not-built "<reason>" | --declined "<reason>" [--on ID] [--branch B]
                                 answer one finding
  close <ID> ["<result>"] [--branch B]
                                 close an agreed mission, or an open item with its result
  set <ID> [--title T] [--priority P] [--labels A,B] [--mission M] [--blocked-by IDS] [--caused-by C] [--branch B]
                                 change an item's or mission's fields; "" clears a list or an optional field
  drop <ID> --reason "<why>" [--branch B]
                                 end an item or mission that will not be done, or drop a done
                                 item's deferred finding, named ITEM/FINDING
  rule <ID> fix|reshape --reason "<why>"
                                 as its mission's lead, or its holder with no mission, rule on an item whose round at the cap asked for changes

Delivering:
  merge [<BRANCH>]               land an item's, mission's or backlog branch (the checkout's by default) once its
                                 gate holds and the base's checks pass on the merged tree: with a forge, by the
                                 forge's merge of its pull request once CI passes on its head (exit 3: not yet)
  publish lead <MISSION> | publish set <ID> [set's flags] | publish drop <ID> --reason "<why>" | publish close <ID> "<result>"
                                 write one record change on a backlog branch of its own, in a private checkout,
                                 and merge it as merge does
  publish [--resume <BRANCH>]    commit the records a backlog branch's checkout holds and merge it; or finish a
                                 publish that stopped, reading again where its branch is
  setup [claude|codex]           install the Git hooks that run the installed atelier's checks, or the harness's
                                 session hooks, as the installed \`atelier setup\` writes them
  prune [--apply]                list the checkouts and local branches of landed work that could go, and why the
                                 rest stay; --apply removes them

Follow-up cards (kept by atelier-server; needs no repository; \`atelier card --help\` gives each one's flags):
  card add --kind decide|look|warning --subject "<one line>" [--body "<text>"]
                                 leave the human a card in T3 Code's sidebar: a decision, something to look at,
                                 or a warning
  card list [--all] [--replied] | card show <id> | card settle <id> | card reopen <id>
                                 read the cards and their replies, and settle or reopen one
  card export | card import [--verify] <file>
                                 write every card to a file, store such a file's cards, or compare the two

${WORKFLOW_HELP}

${EVAL_HELP}

Options:
  --repo DIR       a checkout of the repository (default: the current directory)
  --at REV         read the records at one revision, as the base, without branches
  --thread ID      act as this thread (default: from T3CODE_THREAD_ID and the harness variables)
  --json           print the structured account instead of text
  -h, --help
  -V, --version

The installed Rust tool's forms that differ are kept, mapped or refused with
their replacement: \`start --mission "<title>"\` is \`plan "<title>"\`, and
\`respond --mission M\` is \`--on M\`. ts/README.md lists each.

ATELIER_SKIP="<reason>" in front of start, close, gate or merge passes the rules in
its way, as the lead of the work's mission or, where nobody leads it, its holder, and the commit
records each as an Atelier-Skip trailer.

It reads the base branch's tip, the branch named for each record, and other
unmerged branches, local and the forge's remote-tracking ones, from commits
only. Only merge fetches, and only the base from the forge. Submit pushes the
item's branch and opens its pull request; merge pushes the branch it merges.`

export class UsageError extends Error {}

const WRITES = ["plan", "new", "lead", "start", "submit", "review", "verdict", "respond", "close", "set", "drop", "rule"]
const READS = ["status", "show", "open", "list", "check", "gate", "log", "patterns", "affected", "docs", "snapshot"]
const DELIVERY = ["merge", "publish", "setup", "prune"]
/** Every command `atelier` has: guidance that names another is stale. */
export const COMMANDS: readonly string[] = [...READS, ...WRITES, ...WORKFLOW_COMMANDS, "trust", ...DELIVERY, ...EVAL_COMMANDS, "card"]

/** `--fixed` with no commit after it means HEAD. */
function normalize(argv: readonly string[]): string[] {
  const out = [...argv]
  for (let i = 0; i < out.length; i++) if (out[i] === "--fixed" && (i + 1 === out.length || out[i + 1]!.startsWith("-"))) out.splice(i + 1, 0, "HEAD")
  return out
}

/** What the CLI reaches beyond Git: the forge, which a test replaces, and for tests, how long a merge waits for CI. */
export interface Deps {
  readonly forge?: Forge
  readonly ciWait?: number
  readonly ciPoll?: number
  /** What Git gives a pre-push hook on its standard input, or a caller gives `card add -`. */
  readonly stdin?: () => Promise<string>
  /** How long `card` waits for atelier-server, in milliseconds. */
  readonly cardWait?: number
  /** How long `snapshot --send` waits for the receiver, in milliseconds. */
  readonly sendWait?: number
}

/** A form of the installed Rust tool that this build does not have, refused with what to run instead. */
const notHere = (form: string, instead: string) => new UsageError(`\`atelier ${form}\` is a form of the installed Rust tool that this build does not have: ${instead}`)

export function run(argv: readonly string[], env: Readonly<Record<string, string | undefined>>, deps: Deps = {}) {
  return Effect.gen(function* () {
    // Before the parse: it reads its own flags, and no record or identity.
    if (isCard(argv))
      return yield* Effect.tryPromise({
        try: () => runCard(argv, env, { stdin: deps.stdin, wait: deps.cardWait }),
        catch: (e) => (e instanceof CardUsage ? new UsageError(e.message) : e),
      })
    // The Rust tool's `new --mission` takes no value, so it is caught before the parse.
    if (argv[0] === "new" && argv.some((a) => a === "--mission" || a.startsWith("--mission="))) return yield* Effect.fail(notHere("new --mission", 'a mission is made on its own branch by `atelier plan "<title>"`'))
    const { values, positionals, tokens } = yield* Effect.try({
      try: () =>
        parseArgs({
          args: normalize(argv),
          allowPositionals: true,
          tokens: true,
          options: {
            repo: { type: "string", default: "." },
            at: { type: "string" },
            thread: { type: "string" },
            json: { type: "boolean", default: false },
            done: { type: "boolean", default: false },
            help: { type: "boolean", short: "h", default: false },
            in: { type: "string" },
            branch: { type: "string" },
            "blocked-by": { type: "string" },
            priority: { type: "string" },
            new: { type: "string" },
            model: { type: "string" },
            from: { type: "string" },
            // Only `authorize` took it: still read, so the old form gets the refusal that explains.
            direction: { type: "string" },
            fixed: { type: "string" },
            rebutted: { type: "string" },
            "not-built": { type: "string" },
            declined: { type: "string" },
            on: { type: "string" },
            workflow: { type: "string" },
            details: { type: "boolean", default: false },
            revoke: { type: "boolean", default: false },
            verdict: { type: "string" },
            title: { type: "string" },
            labels: { type: "string" },
            mission: { type: "string" },
            "caused-by": { type: "string" },
            reason: { type: "string" },
            top: { type: "string" },
            apply: { type: "boolean", default: false },
            resume: { type: "string" },
            staged: { type: "boolean", default: false },
            version: { type: "boolean", short: "V", default: false },
            backlog: { type: "string" },
            all: { type: "boolean", default: false },
            summary: { type: "boolean", default: false },
            since: { type: "string" },
            until: { type: "string" },
            startable: { type: "boolean", default: false },
            blocked: { type: "boolean", default: false },
            "needs-human": { type: "boolean", default: false },
            mine: { type: "boolean", default: false },
            proposed: { type: "boolean", default: false },
            label: { type: "string" },
            deferred: { type: "boolean", default: false },
            disputed: { type: "boolean", default: false },
            trivial: { type: "string" },
            hook: { type: "string" },
            file: { type: "string", short: "f" },
            actor: { type: "string" },
            sources: { type: "string" },
            links: { type: "boolean", default: false },
            send: { type: "boolean", default: false },
          },
        }),
      catch: (e) => new UsageError(`${(e as Error).message}\n\n${HELP}`),
    })
    if ((values.help && positionals[0] === "open") || (positionals[0] === "help" && positionals[1] === "open")) return { out: OPEN_HELP, code: 0 }
    if ((values.help && positionals[0] === "eval") || (positionals[0] === "help" && positionals[1] === "eval")) {
      return { out: EVAL_DETAIL_HELP, code: 0 }
    }
    if (values.help || positionals[0] === "help") return { out: HELP, code: 0 }
    if (values.version) return { out: `atelier ${VERSION}`, code: 0 }
    let [command = "status", ...args] = positionals
    // The Rust tool's `start --mission "<title>"` is this build's `plan "<title>"`.
    if (command === "start" && values.mission !== undefined) {
      if (args.length || values.new !== undefined || values.backlog !== undefined) return yield* Effect.fail(new UsageError(HELP))
      ;[command, args] = ["plan", [values.mission]]
    }
    // Before the list of commands, which no longer holds it.
    if (command === "authorize") return yield* Effect.fail(notHere("authorize", "a plan needs nobody's sign-off: it merges with `atelier merge <MISSION>` once two reviews are in and answered, and `atelier gate <MISSION>` says what it still needs"))
    if (!COMMANDS.includes(command)) {
      return yield* Effect.fail(new UsageError(`\`${command}\` is not an atelier command: \`atelier --help\` lists them`))
    }
    const print = (json: unknown, text: () => string) => (values.json ? JSON.stringify(json, null, 2) : text())
    if (command === "open") {
      if (args.length !== 1 || tokens.some((t) => t.kind === "option" && !["sources", "json"].includes(t.name))) return yield* Effect.fail(new UsageError(OPEN_HELP))
      return yield* Effect.promise(() => openProjectLink(args[0]!, values.sources, values.json))
    }
    if (command === "docs") return yield* runDocs(args, values, env, print).pipe(Effect.mapError((e) => (e instanceof DocsUsage ? new UsageError(e.message) : e)))
    if (values.sources !== undefined) return yield* Effect.fail(new UsageError("`--sources` applies only to `atelier open` and `atelier docs --links`"))
    if (values.links) return yield* Effect.fail(new UsageError("`--links` applies only to `atelier docs`"))
    if (values.send && command !== "snapshot") return yield* Effect.fail(new UsageError("`--send` applies only to `atelier snapshot`"))
    if (command === "eval") {
      return yield* runEval(args, values, env, print).pipe(
        Effect.mapError((e) => (e instanceof EvalUsageError ? new UsageError(e.message) : e)),
      )
    }
    if (values.file !== undefined) return yield* Effect.fail(new UsageError("`--file` applies only to `atelier eval`"))
    if (values.actor !== undefined) return yield* Effect.fail(new UsageError("`--actor` applies only to `atelier eval`; use `--thread` for other commands"))
    // Checked before anything acts, so a mistyped workflow never follows a write.
    if (values.workflow !== undefined && !(WORKFLOWS as readonly string[]).includes(values.workflow)) return yield* Effect.fail(new UsageError(`--workflow is ${WORKFLOWS.join(" or ")}`))
    const caller = values.thread ?? identity(env)
    if (!readable(caller)) return yield* Effect.fail(new UsageError(`the identity \`${caller}\` cannot be named in a record: one line with no \`: \``))
    const usage = (n: number, m = n) => (args.length < n || args.length > m ? Effect.fail(new UsageError(HELP)) : Effect.void)

    if (command === "check" && values.hook !== undefined) {
      const hook = values.hook
      if (!isHook(hook)) return yield* Effect.fail(new UsageError(`check --hook takes pre-commit, pre-push or post-checkout`))
      return yield* runHook(hook, values.repo, args, env, deps.stdin ?? (() => Bun.stdin.text()))
    }
    if (command === "merge" && values.trivial !== undefined)
      return yield* Effect.fail(notHere("merge --trivial", 'have the item reviewed (`atelier submit`), or, as its mission\'s lead, or its holder where nobody leads it, pass the rules with `ATELIER_SKIP="<why>" atelier merge`'))
    if (command === "log" && (values.summary || values.since !== undefined || values.until !== undefined))
      return yield* Effect.fail(notHere(`log ${values.summary ? "--summary" : values.since !== undefined ? "--since" : "--until"}`, "`atelier log [<ID>]` prints each record change, `atelier list --done` what finished, and `atelier patterns` the history's patterns"))
    if (command === "patterns") return yield* runPatterns(args, values, env, print).pipe(Effect.mapError((e) => (e instanceof PatternsUsage ? new UsageError(e.message) : e)))
    if (command === "check" && values.staged) {
      // What the pre-commit hook reads: all the index's atelier.ts declares, staged or not, since a change to another file can break it.
      if (values.at !== undefined) return yield* Effect.fail(new UsageError("check --staged reads the index, not a revision: drop --at"))
      yield* usage(0)
      const git = new Git(values.repo)
      const p = yield* checkProject(git, (yield* projectAtBase(git, env)).project, "index", env)
      return { out: print({ project: p }, () => projectText(p)), code: fails(p) ? 1 : 0 }
    }
    if (command === "snapshot") {
      yield* usage(0)
      if (values.send) {
        // The base alone would replace a fuller snapshot with one that shows no work on a branch.
        if (values.at !== undefined) return yield* Effect.fail(new UsageError("snapshot --send sends the repository as it is now: drop --at"))
        const sent = yield* sendSnapshot(values.repo, env, deps.sendWait)
        return { out: print(sent, () => `Sent the snapshot of ${sent.slug} at ${sent.revision.slice(0, 12)}, and the receiver acknowledged it.`), code: 0 }
      }
      return { out: JSON.stringify(yield* snapshot(values.repo, { env, ...(values.at !== undefined ? { at: values.at } : {}) }), null, 2), code: 0 }
    }
    if (["status", "show", "list", "check"].includes(command) && values.at !== undefined) {
      const view: RepositoryView = yield* openRepository(values.repo, { at: values.at, env })
      const project = command === "check" ? yield* checkProject(new Git(values.repo), view.project, { revision: view.project }, env) : undefined
      return yield* read(command, args, new Work(view), caller, listOptions(values), print, usage, project)
    }
    if (command === "setup") {
      yield* usage(0, 1)
      const harness = args[0]
      if (harness !== undefined && harness !== "claude" && harness !== "codex") return yield* Effect.fail(new UsageError(`setup takes claude, codex or nothing\n\n${HELP}`))
      const r = yield* harness ? setupHarness(values.repo, harness) : setupHooks(values.repo)
      return { out: print(r, () => r.said), code: r.done ? 0 : 1 }
    }
    if (command === "prune") {
      yield* usage(0)
      const r = yield* Effect.result(prune(values.repo, { apply: values.apply, env }))
      if (r._tag === "Success") return { out: print(r.success, () => r.success.said), code: 0 }
      const e = r.failure
      if (e instanceof PruneRefused) return { out: print({ refused: "prune", message: e.message }, () => e.message), code: 1 }
      if (e instanceof Error && (e as { _tag?: string })._tag === "Locked") return { out: print({ refused: "prune", locked: e.message }, () => `\`prune --apply\` refused; nothing changed.\n- ${e.message}`), code: 3 }
      return yield* Effect.fail(e)
    }
    if (command === "merge") {
      yield* usage(0, 1)
      const r = yield* Effect.result(merge(values.repo, caller, { ...(args[0] ? { branch: args[0] } : {}), skip: env[SKIP_VARIABLE], env, ...(deps.forge ? { forge: deps.forge } : {}), ...waits(deps), ...(values.json ? {} : { say: (line: string) => process.stderr.write(line + "\n") }) }))
      if (r._tag === "Success") {
        const m = r.success
        return { out: print(m, () => [m.said, m.overridden ? `Passed by ${m.overridden.by}'s override, which the merge commit records:\n${skipped(m.overridden)}` : "", ...m.cleanup].filter(Boolean).join("\n")), code: 0 }
      }
      const e = r.failure
      if (e instanceof Refused) return { out: print({ refused: e.action, conditions: e.conditions }, () => e.message), code: 1 }
      if (e instanceof NotYet) return { out: print({ notYet: e.action, conditions: e.conditions }, () => e.message), code: 3 }
      if (e instanceof Error && (e as { _tag?: string })._tag === "Locked") return { out: print({ refused: "merge", locked: e.message }, () => `\`merge\` refused; nothing changed.\n- ${e.message}`), code: 3 }
      return yield* Effect.fail(e)
    }
    if (command === "publish") {
      const list = (x: string) => x.split(",").map((y) => y.trim()).filter(Boolean)
      let c: PublishCommand | undefined
      const [sub, id, ...rest] = args
      if (sub === undefined) c = undefined
      else if (id === undefined) return yield* Effect.fail(new UsageError(HELP))
      else if (sub === "lead" && !rest.length) c = { kind: "lead", id }
      else if (sub === "set" && !rest.length) c = { kind: "set", id, fields: fieldsOf(values, list) }
      else if (sub === "drop" && !rest.length) {
        if (values.reason === undefined) return yield* Effect.fail(new UsageError("drop gives its reason with --reason \"<why>\", on one line"))
        c = { kind: "drop", id, reason: values.reason }
      } else if (sub === "close" && rest.length <= 1) c = { kind: "close", id, ...(rest[0] !== undefined ? { result: rest[0] } : {}) }
      else return yield* Effect.fail(new UsageError(HELP))
      if (values.branch !== undefined) return yield* Effect.fail(new UsageError("publish makes its own branch, or names one with --resume: --branch does not apply"))
      const r = yield* Effect.result(
        publish(values.repo, caller, { ...(c ? { command: c } : {}), ...(values.resume ? { resume: values.resume } : {}), skip: env[SKIP_VARIABLE], env, ...(deps.forge ? { forge: deps.forge } : {}), ...waits(deps), ...(values.json ? {} : { say: (line: string) => process.stderr.write(line + "\n") }) }),
      )
      if (r._tag === "Success") {
        const p = r.success
        const o = p.merged?.overridden
        return { out: print(p, () => [p.said, o ? `Passed by ${o.by}'s override, which the merge commit records:\n${skipped(o)}` : "", ...p.cleanup].filter(Boolean).join("\n")), code: 0 }
      }
      const e = r.failure
      const stopped = e instanceof Unfinished ? e.stopped : e
      const resume = e instanceof Unfinished ? { branch: e.branch, checkout: e.checkout } : {}
      const notYet = stopped instanceof NotYet || (stopped instanceof Error && (stopped as { _tag?: string })._tag === "Locked")
      const text = e instanceof Error && (e as { _tag?: string })._tag === "Locked" ? `\`publish\` refused; nothing changed.\n- ${e.message}` : (e as Error).message
      if (stopped instanceof Refused || stopped instanceof NotYet || stopped instanceof WriteRefused || notYet)
        return { out: print({ refused: "publish", ...("conditions" in stopped ? { conditions: stopped.conditions } : { message: (stopped as Error).message }), ...resume }, () => text), code: notYet ? 3 : 1 }
      return yield* Effect.fail(e)
    }
    if (command === "trust") return yield* runTrust(args, values, values.repo, print).pipe(Effect.mapError((e) => (e instanceof WorkflowUsage ? new UsageError(e.message) : e)))
    // An empty path reads as this directory, so a script's unset variable would get some other place's guidance.
    if (command === "guide" && values.repo === "") return yield* Effect.fail(new UsageError("--repo is empty: it takes a directory"))
    // Reading guidance is the one thing that works without a project, or in a clone that has not trusted it. Where a trusted one does not load, `guide` says so as every command does.
    const project = command === "guide" ? yield* findProject(values.repo) : undefined
    const alone = (why: string) => guideAlone(args, values, why, print).pipe(Effect.mapError((e) => new UsageError(e.message)))
    if (project && !project.present) return yield* alone(project.root === null ? `${resolve(values.repo)} is not in a Git repository` : `the Git repository ${project.root} has no Atelier project`)
    const opened = yield* Effect.result(openSession(values.repo, caller, { skip: env[SKIP_VARIABLE], env }))
    if (opened._tag === "Failure") {
      if (project && opened.failure instanceof Untrusted) return yield* alone(`the project's own was not read, since ${opened.failure.message}`)
      if (project) return yield* Effect.fail(new ConfigError(`${opened.failure.message}\n\`guide\` prints the bundled guidance alone only where nothing says there is an Atelier project, or this clone has not trusted it, and here ${project.evidence}.`))
      return yield* Effect.fail(opened.failure)
    }
    const s: Session = opened.success
    if (WORKFLOW_COMMANDS.includes(command))
      return yield* runWorkflow(command, args, values, s, env, print).pipe(Effect.mapError((e) => (e instanceof WorkflowUsage ? new UsageError(e.message) : e)))
    if (READS.includes(command)) {
      if (command === "gate") {
        yield* usage(1)
        // An item's gate, with what its branch changes of a plan; a mission's plan; or any other branch's plan changes.
        if (s.work.mission(args[0]!) && !s.work.item(args[0]!)) {
          const p = proposalGate(s, args[0]!)
          return { out: print(p, () => render.proposal(p)), code: p.ok ? 0 : 1 }
        }
        if (!s.work.item(args[0]!)) {
          const p = yield* planGate(s, args[0]!)
          return { out: print(p, () => (p.ok ? `${p.branch} may merge as far as plans go${p.amendments.length ? `: it amends ${p.amendments.map((a) => a.mission).join(", ")}` : ""}.` : `${p.branch} may not merge yet:\n${conditions(p.conditions)}`)), code: p.ok ? 0 : 1 }
        }
        const m = mergeGate(s, args[0]!)
        const p = yield* planGate(s, m.branch)
        const g = { ...m, ok: m.ok && (p.ok || p.tip === null), conditions: [...m.conditions, ...(p.tip === null ? [] : p.conditions)] }
        const may = () => `${args[0]} may merge from ${g.branch} at ${g.tip?.slice(0, 12)}, ${g.overridden ? `past what held it, by ${g.overridden.by}'s override:\n${skipped(g.overridden)}` : `approved by ${g.approval}.`}`
        return { out: print(g, () => (g.ok ? may() : `${args[0]} may not merge yet:\n${conditions(g.conditions)}`)), code: g.ok ? 0 : 1 }
      }
      if (command === "log") {
        yield* usage(0, 1)
        const newest = yield* history(s, args[0])
        // The Rust tool's --all prints every one, oldest first; this build always prints every one.
        const logged = values.all ? [...newest].reverse() : newest
        return { out: print(logged, () => logged.map(logLine).join("\n") || "No record has changed."), code: 0 }
      }
      if (command === "affected") {
        yield* usage(0, 2)
        const a = yield* affected(s, env, args[0], args[1])
        return { out: print(a, () => affectedText(a)), code: "refused" in a ? 1 : 0 }
      }
      // Status reads the caller's checkout, and beside each role it names, where its guidance is, for an item it holds, the components people use that it touches, and for one it may merge, what the merge would run.
      if (command === "status") {
        yield* usage(0)
        const plain = s.work.orient(caller, s.checkout)
        const o: Orientation = { ...plain, guidance: yield* guidancePointers(s, seats(plain), values.workflow) }
        const userFacing = yield* heldUserFacing(s, env, o.held)
        const used = userFacing.flatMap((f) => [`What ${f.id} touches that people use${f.head ? `, from ${f.branch} at ${f.head.slice(0, 12)}` : ""}:`, ...userFacingLines(f).map((l) => `  ${l}`)])
        const forecasts = yield* heldForecasts(s, env, o.held)
        const base = o.repository.base
        const checks = forecasts.flatMap((f) => {
          const lines = forecastLines(base, f)
          return lines.length ? [`Merge checks for ${f.id}${f.head ? `, forecast from ${f.branch} at ${f.head.slice(0, 12)} merged into ${base}` : ""}:`, ...lines.map((l) => `  ${l}`)] : []
        })
        return { out: print({ ...o, userFacing, forecasts }, () => [render.status(o), ...used, ...checks, ...renderGuidance(o.guidance)].join("\n")), code: 0 }
      }
      const project = command === "check" ? yield* checkProject(new Git(s.checkout.root), s.view.project, "checkout", env) : undefined
      return yield* read(command, args, s.work, caller, listOptions(values), print, usage, project)
    }

    const answer = (): Answer | undefined =>
      values.fixed !== undefined
        ? { kind: "fixed", ...(values.fixed === "HEAD" ? {} : { commit: values.fixed }) }
        : values.rebutted !== undefined
          ? { kind: "rebutted", fact: values.rebutted }
          : values["not-built"] !== undefined
            ? { kind: "not built", reason: values["not-built"] }
            : values.declined !== undefined
              ? { kind: "declined", reason: values.declined }
              : undefined
    let op: Effect.Effect<Done, unknown>
    switch (command) {
      case "plan":
        yield* usage(1)
        op = plan(s, args[0]!)
        break
      case "new":
        yield* usage(1)
        op = (values.from !== undefined ? (o: NewItem) => takeFinding(s, values.from!, o) : (o: NewItem) => file(s, o))({
          title: args[0]!,
          mission: values.in ?? null,
          ...(values.branch ? { branch: values.branch } : {}),
          ...(values["blocked-by"] ? { blockedBy: values["blocked-by"].split(",").map((x) => x.trim()).filter(Boolean) } : {}),
          ...(values.priority ? { priority: values.priority } : {}),
        })
        break
      case "lead":
        yield* usage(1)
        op = lead(s, args[0]!, values.branch)
        break
      case "start":
        if (values.backlog !== undefined) {
          if (values.new !== undefined) return yield* Effect.fail(new UsageError(HELP))
          yield* usage(0)
          op = startBacklog(s, values.backlog)
        } else if (values.new !== undefined) {
          yield* usage(0)
          op = claimNew(s, values.new, values.in ?? null)
        } else {
          yield* usage(1)
          op = claim(s, args[0]!)
        }
        break
      case "submit": {
        yield* usage(0, 1)
        // The Rust tool's `submit` also shared a mission's or a backlog branch; here it submits an item alone.
        const config = s.view.config
        const branch = s.checkout.branch
        const mission = args[0] !== undefined ? (s.work.mission(args[0]) ? args[0] : undefined) : branch !== null ? s.work.missions.find((m) => branch === `${config.branchPrefix}${m.dir.mission.id}`)?.dir.mission.id : undefined
        if (mission !== undefined && !s.work.item(mission)) {
          const push = config.forgeRemote ? `push its branch (git push ${config.forgeRemote} ${config.branchPrefix}${mission})` : `share its branch ${config.branchPrefix}${mission}`
          return yield* Effect.fail(notHere("submit", `it submits an item, and ${mission} is a mission: ${push}, then have two threads that did not plan it each run \`atelier review ${mission}\``))
        }
        if (args[0] === undefined && branch !== null && branch.startsWith(`${config.branchPrefix}backlog/`))
          return yield* Effect.fail(notHere("submit", `it submits an item, and ${branch} is a backlog branch: land its records with \`atelier publish\` in this checkout`))
        op = submit(s, args[0])
        break
      }
      case "review":
        yield* usage(1)
        op = openReview(s, args[0]!, values.branch)
        break
      case "verdict": {
        yield* usage(1, 2)
        const v = args[0]
        if (v !== "approve" && v !== "conditional" && v !== "changes") return yield* Effect.fail(new UsageError("a verdict is approve, conditional or changes"))
        const id = args[1] ?? heldReview(s)
        if (!id) return yield* Effect.fail(new UsageError("you hold no open review, or several: name the item or mission after the verdict"))
        op = verdict(s, id, v, values.model, values.branch)
        break
      }
      case "respond": {
        yield* usage(1)
        const a = answer()
        if (!a) return yield* Effect.fail(new UsageError("respond takes one of --fixed [COMMIT], --rebutted, --not-built or --declined"))
        // The Rust tool names the plan review's mission with --mission.
        op = respond(s, args[0]!, a, values.on ?? values.mission, values.branch)
        break
      }
      case "close":
        yield* usage(1, 2)
        op = close(s, args[0]!, args[1], values.branch)
        break
      case "set": {
        yield* usage(1)
        const list = (x: string) => x.split(",").map((y) => y.trim()).filter(Boolean)
        op = set(s, args[0]!, fieldsOf(values, list), values.branch)
        break
      }
      case "rule": {
        yield* usage(2)
        const kind = args[1]
        if (kind !== "fix" && kind !== "reshape") return yield* Effect.fail(new UsageError("a ruling is fix or reshape: to merge past it, run the merge with ATELIER_SKIP; to drop it, atelier drop"))
        if (values.reason === undefined) return yield* Effect.fail(new UsageError("rule gives its reason with --reason \"<why>\", on one line"))
        op = rule(s, args[0]!, kind, values.reason)
        break
      }
      case "drop":
        yield* usage(1)
        if (values.reason === undefined) return yield* Effect.fail(new UsageError("drop gives its reason with --reason \"<why>\", on one line"))
        op = drop(s, args[0]!, values.reason, values.branch)
        break
      default:
        return yield* Effect.fail(new UsageError(HELP))
    }
    const r = yield* Effect.result(op)
    if (r._tag === "Success") {
      const d = r.success
      // What the caller reads next: a reviewer gets the workflow's brief
      // itself, every other seat where its guidance is.
      const brief = command === "review" && !values.json ? (yield* runWorkflow("brief", [d.id], { workflow: values.workflow }, s, env, (_, text) => text())).out : ""
      const seat: Pointer | undefined = ({ plan: { seat: "planner" as const, id: d.id }, lead: { seat: "lead" as const, id: d.id }, start: { seat: "implementer" as const, id: d.id }, review: { seat: "reviewer" as const, id: d.id } } as Record<string, Pointer>)[command]
      const guidance = seat && !values.json ? (yield* pointerLines(s, [seat], values.workflow)).join("\n") : ""
      // Submit sends the branch to the forge's remote, so its review and CI see the same commit. A push that fails leaves the submit standing and says why.
      const remote = s.view.config.forgeRemote
      // With a forge it also finds or opens the branch's pull request.
      const shared =
        command === "submit" && d.written && remote
          ? yield* share(s.git, s.view.config, d.written.branch, d.written.commit, pullRequestText(d.written.branch, d.id, s.work.item(d.id)?.dir.item.title ?? "", s.view.config.baseBranch, "item"), deps.forge)
          : undefined
      const pushed = shared?.pushed
      const pr = shared?.pull ? ` Its pull request is #${shared.pull.number}${shared.pull.url ? ` (${shared.pull.url})` : ""}.` : shared?.problem ? ` It has no pull request: ${shared.problem}` : ""
      const where = !d.written ? "" : pushed?.pushed ? `Committed ${d.written.commit.slice(0, 12)} on ${d.written.branch} and pushed it to ${pushed.remote}.${pr}` : pushed ? `Committed ${d.written.commit.slice(0, 12)} on ${d.written.branch}; pushing it to ${pushed.remote} failed: ${pushed.reason}` : `Committed ${d.written.commit.slice(0, 12)} on ${d.written.branch}; nothing was pushed.`
      const text = () =>
        [
          d.said,
          d.overridden ? `Passed by ${d.overridden.by}'s override, which the commit records:\n${skipped(d.overridden)}` : "",
          where,
          d.task ? `Task: ${d.task}` : "",
          command === "submit" ? `Its reviewer's brief: atelier brief ${d.id}` : "",
          brief ? `\n${brief}` : "",
          guidance,
        ]
          .filter(Boolean)
          .join("\n")
      return { out: print(pushed ? { ...d, pushed, ...(shared?.pull ? { pull: shared.pull } : {}) } : d, text), code: 0 }
    }
    const e = r.failure
    if (e instanceof Refused) return { out: print({ refused: e.action, conditions: e.conditions }, () => e.message), code: 1 }
    if (e instanceof WriteRefused) return { out: print({ refused: command, write: e.reason, message: e.message }, () => `\`${command}\` refused; nothing changed.\n- ${e.message}`), code: 1 }
    return yield* Effect.fail(e)
  })
}

/** The CI waits a test gave. */
const waits = (deps: Deps) => ({ ...(deps.ciWait !== undefined ? { ciWait: deps.ciWait } : {}), ...(deps.ciPoll !== undefined ? { ciPoll: deps.ciPoll } : {}) })

/** `set`'s fields from its flags; an empty value clears a list or an optional field. */
function fieldsOf(values: Record<string, string | boolean | undefined>, list: (x: string) => string[]): Fields {
  const str = (k: string) => (typeof values[k] === "string" ? (values[k] as string) : undefined)
  return {
    ...(str("title") !== undefined ? { title: str("title")! } : {}),
    ...(str("priority") !== undefined ? { priority: str("priority")! } : {}),
    ...(str("labels") !== undefined ? { labels: list(str("labels")!) } : {}),
    ...(str("mission") !== undefined ? { mission: str("mission")!.trim() || null } : {}),
    ...(str("blocked-by") !== undefined ? { blockedBy: list(str("blocked-by")!) } : {}),
    ...(str("caused-by") !== undefined ? { causedBy: str("caused-by")!.trim() || null } : {}),
  }
}

/** What `list` shows: open or finished work, narrowed by each flag given, as the Rust tool's flags narrow it. */
interface ListOptions {
  readonly done: boolean
  readonly startable: boolean
  readonly blocked: boolean
  readonly needsHuman: boolean
  readonly mine: boolean
  readonly proposed: boolean
  readonly mission: string | undefined
  readonly label: string | undefined
  readonly deferred: boolean
  readonly disputed: boolean
}

function listOptions(v: Record<string, string | boolean | undefined>): ListOptions {
  const str = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : undefined)
  return {
    done: v.done === true,
    startable: v.startable === true,
    blocked: v.blocked === true,
    needsHuman: v["needs-human"] === true,
    mine: v.mine === true,
    proposed: v.proposed === true,
    mission: str("mission"),
    label: str("label"),
    deferred: v.deferred === true,
    disputed: v.disputed === true,
  }
}

function narrows(o: ListOptions, e: Entry): boolean {
  return (
    (!o.startable || e.readiness === "startable") &&
    (!o.blocked || e.blockers.some((b) => !blockerSatisfied(b.status))) &&
    (!o.needsHuman || e.labels.includes(NEEDS_HUMAN)) &&
    (!o.mine || e.role !== null) &&
    (!o.proposed || e.proposed) &&
    (o.mission === undefined || e.mission === o.mission) &&
    (o.label === undefined || e.labels.includes(o.label))
  )
}

/** The seats `status` names for the caller, each with its record; `unassigned` when it holds none. */
function seats(o: Orientation): Pointer[] {
  const out: Pointer[] = [
    ...o.held.map((e) => ({ seat: "implementer" as const, id: e.id })),
    ...o.reviewing.map((e) => ({ seat: "reviewer" as const, id: e.id })),
    ...o.reviewingPlans.map((r) => ({ seat: "reviewer" as const, id: r.mission.id })),
    ...o.planning.map((p) => ({ seat: "planner" as const, id: p.mission.id })),
    ...o.led.map((v) => ({ seat: "lead" as const, id: v.mission.id })),
  ]
  return out.length ? out : [{ seat: "unassigned" }]
}

/** The one item or mission whose open review the caller holds. */
function heldReview(s: Session): string | undefined {
  const mine = s.work.reviewsHeld(s.caller)
  return mine.length === 1 ? mine[0] : undefined
}

const skipped = (o: Overridden) => o.rules.map((r) => `- ${r}: ${o.reason}`).join("\n")

const conditions = (cs: readonly Condition[]) => cs.map((c) => `- ${c.message}${c.decision ? ` [decision: ${c.resolver}]` : ""}`).join("\n")

function read(
  command: string,
  args: readonly string[],
  work: Work,
  caller: string,
  list: ListOptions,
  print: (json: unknown, text: () => string) => string,
  usage: (n: number, m?: number) => Effect.Effect<void, UsageError>,
  project?: ProjectCheck,
) {
  return Effect.gen(function* () {
    switch (command) {
      case "status": {
        yield* usage(0)
        const o: Orientation = work.orient(caller)
        return { out: print(o, () => render.status(o)), code: 0 }
      }
      case "show": {
        yield* usage(1)
        const id = args[0]!
        const item = work.entry(id, caller)
        if (item) {
          const i = work.item(id)!
          const reviews = i.dir.reviews.map((r) => ({ review: `${r.name.round}-${r.name.suffix}`, commit: r.review.commit, reviewers: r.review.reviewers, verdict: r.review.verdict }))
          return { out: print({ kind: "item", item, reviews, problems: work.problems }, () => render.item(item, reviews)), code: 0 }
        }
        const mission: MissionView | undefined = work.missionView(id, caller)
        if (mission) return { out: print({ kind: "mission", mission, problems: work.problems }, () => render.mission(mission)), code: 0 }
        const bad = work.problems.filter((p) => p.file.includes(`/${id}/`))
        if (bad.length) return { out: print({ kind: "invalid", problems: bad }, () => render.problems(bad)), code: 1 }
        return yield* Effect.fail(new UsageError(`no item or mission ${id} on the base or any branch this clone has`))
      }
      case "list": {
        yield* usage(0)
        if (list.deferred && list.disputed) return yield* Effect.fail(new UsageError("list takes --deferred or --disputed, not both"))
        if (list.disputed) {
          const d = work.disputes(list.mission)
          return { out: print({ disputes: d }, () => render.disputed(d)), code: 0 }
        }
        if (list.deferred) {
          const found = work.items.flatMap((i) => (list.mission === undefined || i.dir.item.mission === list.mission ? work.entry(i.dir.item.id, caller)!.deferred : []))
          return { out: print({ deferred: found }, () => render.deferred(found)), code: 0 }
        }
        const entries = work.items.map((i) => work.entry(i.dir.item.id, caller)!).filter((e) => isFinished(e.status) === list.done && narrows(list, e))
        const missions = work.missions.map((m) => work.summary(m.dir.mission.id)!)
        return { out: print({ items: entries, missions, problems: work.problems }, () => render.list(entries, missions)), code: 0 }
      }
      case "check": {
        yield* usage(0)
        const problems = work.problems
        const records = () => (problems.length ? render.problems(problems) : "Every record reads.")
        return {
          out: print({ problems, ...(project ? { project } : {}) }, () => [records(), ...(project ? [projectText(project)] : [])].join("\n")),
          code: problems.length || (project && fails(project)) ? 1 : 0,
        }
      }
    }
    return yield* Effect.fail(new UsageError(HELP))
  })
}

/** The command line of this process. */
export async function main(): Promise<void> {
  const result = await Effect.runPromise(Effect.result(run(process.argv.slice(2), process.env)))
  if (result._tag === "Success") {
    // A hook that passes says nothing, not even a blank line.
    if (result.success.out) console.log(result.success.out)
    process.exitCode = result.success.code
  } else {
    const e = result.failure
    console.error(e instanceof Error ? e.message : String(e))
    process.exitCode = e instanceof UsageError ? 2 : 1
  }
}

if (import.meta.main) await main()
