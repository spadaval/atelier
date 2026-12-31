// Reads every record at each first-parent commit of a repository's base,
// read-only, and reports what did not read. It shows the reader takes
// historical records as they were written: legacy `Done when` checklists,
// `draft` and `ready` statuses, decisions sections and started records that
// landed through their merge. Each is read under the policy of the base's tip,
// since most of the history is older than `atelier.ts`.
//
//   bun scripts/history.ts [--since REV] <repo>...
import { Effect } from "effect"
import { basename } from "node:path"
import { parseArgs } from "node:util"
import { Git, Work, projectAtBase, readRevision } from "../packages/core/src/index.ts"

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: { since: { type: "string" } },
})

let failed = false
for (const repo of positionals) {
  const git = new Git(repo)
  const report = await Effect.runPromise(
    Effect.gen(function* () {
      const { base, project } = yield* projectAtBase(git, process.env)
      const range = values.since ? `${values.since}..${base.tip}` : base.tip
      const commits = (yield* git.text(["rev-list", "--first-parent", range, "--", ".atelier"])).split("\n").filter(Boolean)
      let read = 0
      let records = 0
      let legacyChecklists = 0
      let legacyStatuses = 0
      let landedStarted = 0
      let oldest: string | undefined
      const failures: { commit: string; problems: string[] }[] = []
      for (const commit of commits) {
        // Records older than schema 3 are not in these directories.
        if (!(yield* git.text(["ls-tree", "--name-only", commit, "--", ".atelier/items", ".atelier/missions"]))) continue
        const view = yield* readRevision(git, commit, project)
        const work = new Work(view)
        read++
        oldest = commit
        records += work.items.length + work.missions.length
        for (const i of work.items) {
          if (/^## Done when$/m.test(i.dir.item.body)) legacyChecklists++
          if (i.dir.item.writtenStatus === "draft" || i.dir.item.writtenStatus === "ready") legacyStatuses++
          if (i.located.base && i.dir.item.status === "done" && ["building", "in_review", "changes_requested", "approved"].includes(i.dir.item.writtenStatus)) landedStarted++
        }
        if (work.problems.length) failures.push({ commit, problems: work.problems.map((p) => `${p.file}: ${p.field}: ${p.message}`) })
      }
      return {
        repository: basename(repo),
        base: base.branch,
        tip: commits[0],
        oldestV3: oldest,
        revisionsRead: read,
        recordsRead: records,
        legacyChecklists,
        legacyStatuses,
        landedStarted,
        revisionsWithProblems: failures.length,
        firstProblems: failures.slice(0, 3),
      }
    }),
  )
  console.log(JSON.stringify(report, null, 2))
  if (report.revisionsWithProblems) failed = true
}
process.exitCode = failed ? 1 : 0
