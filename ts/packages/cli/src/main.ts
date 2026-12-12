#!/usr/bin/env bun
// atelier-next: the TypeScript reader's CLI. It reads committed records only
// and writes nothing. Each command prints text for a person or agent, or with
// --json the same account other clients read.
import { Effect } from "effect"
import { parseArgs } from "node:util"
import {
  type Entry,
  type MissionView,
  type Orientation,
  type RepositoryView,
  Work,
  identity,
  openRepository,
  readable,
} from "@atelier/core"
import { render } from "./render.ts"

const HELP = `atelier-next: read Atelier work from Git and say what it needs. Writes nothing.

Usage:
  atelier-next status [--thread ID]     what the caller holds and does next, and the backlog
  atelier-next show <ID>                one item or one mission, with where it was read from
  atelier-next list [--done]            every open (or finished) item by mission
  atelier-next check                    records that do not read; exit 1 if any

Options:
  --repo DIR       a checkout of the repository (default: the current directory)
  --at REV         read the records at one revision, as the base, without branches
  --thread ID      act as this thread (default: from T3CODE_THREAD_ID and the harness variables)
  --json           print the structured account instead of text
  -h, --help

It reads the base branch's tip, the branch named for each record, and other
unmerged branches, local and the forge's remote-tracking ones, from commits
only. Nothing here fetches.`

export class UsageError extends Error {}

export function run(argv: readonly string[], env: Readonly<Record<string, string | undefined>>) {
  return Effect.gen(function* () {
    const { values, positionals } = yield* Effect.try({
      try: () =>
        parseArgs({
          args: [...argv],
          allowPositionals: true,
          options: {
            repo: { type: "string", default: "." },
            at: { type: "string" },
            thread: { type: "string" },
            json: { type: "boolean", default: false },
            done: { type: "boolean", default: false },
            help: { type: "boolean", short: "h", default: false },
          },
        }),
      catch: (e) => new UsageError(`${(e as Error).message}\n\n${HELP}`),
    })
    const [command = "status", id, ...extra] = positionals
    if (values.help) return { out: HELP, code: 0 }
    const known = ["status", "show", "list", "check"]
    if (!known.includes(command) || extra.length || (command === "show") !== (id !== undefined))
      return yield* Effect.fail(new UsageError(HELP))
    const caller = values.thread ?? identity(env)
    if (!readable(caller)) return yield* Effect.fail(new UsageError(`the identity \`${caller}\` cannot be named in a record: one line with no \`: \``))
    const view: RepositoryView = yield* openRepository(values.repo, values.at === undefined ? {} : { at: values.at })
    const work = new Work(view)
    const print = (json: unknown, text: () => string) => (values.json ? JSON.stringify(json, null, 2) : text())

    switch (command) {
      case "status": {
        const o: Orientation = work.orient(caller)
        return { out: print(o, () => render.status(o)), code: 0 }
      }
      case "show": {
        const item = work.entry(id!, caller)
        if (item) {
          const i = work.item(id!)!
          const reviews = i.dir.reviews.map((r) => ({ review: `${r.name.round}-${r.name.suffix}`, commit: r.review.commit, reviewers: r.review.reviewers, verdict: r.review.verdict }))
          return { out: print({ kind: "item", item, reviews, problems: work.problems }, () => render.item(item, reviews)), code: 0 }
        }
        const mission: MissionView | undefined = work.missionView(id!, caller)
        if (mission) return { out: print({ kind: "mission", mission, problems: work.problems }, () => render.mission(mission)), code: 0 }
        const bad = work.problems.filter((p) => p.file.includes(`/${id}/`))
        if (bad.length) return { out: print({ kind: "invalid", problems: bad }, () => render.problems(bad)), code: 1 }
        return yield* Effect.fail(new UsageError(`no item or mission ${id} on the base or any branch this clone has`))
      }
      case "list": {
        const finished = (e: Entry) => e.status === "done" || e.status === "dropped"
        const entries = work.items
          .map((i) => work.entry(i.dir.item.id, caller)!)
          .filter((e) => finished(e) === values.done)
        const missions = work.missions.map((m) => work.summary(m.dir.mission.id)!)
        return { out: print({ items: entries, missions, problems: work.problems }, () => render.list(entries, missions)), code: 0 }
      }
      case "check": {
        const problems = work.problems
        return { out: print({ problems }, () => (problems.length ? render.problems(problems) : "Every record reads.")), code: problems.length ? 1 : 0 }
      }
    }
    return yield* Effect.fail(new UsageError(HELP))
  })
}

if (import.meta.main) {
  const result = await Effect.runPromise(
    Effect.result(run(Bun.argv.slice(2), process.env)),
  )
  if (result._tag === "Success") {
    console.log(result.success.out)
    process.exitCode = result.success.code
  } else {
    const e = result.failure
    console.error(e instanceof Error ? e.message : String(e))
    process.exitCode = e instanceof UsageError ? 2 : 1
  }
}
