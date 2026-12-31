// `atelier patterns`: the gardener's history and change analysis
// (atelier-kw1a). The core decides; this only words it.
import { Effect } from "effect"
import { type Env, Git, NO_COMPONENT, type Patterns, type Row, openRepository, patterns } from "@atelier/core"

export const PATTERNS_HELP = `  patterns [--top N] [--at REV]  which paths and components merged items changed most often, how many of
                                 those items needed more than one review round, and an item to inspect and one
                                 to compare for each, with the commits each was read at`

export class PatternsUsage extends Error {}

const short = (c: string) => c.slice(0, 12)

function table(title: string, rows: readonly Row[], p: Patterns): string[] {
  if (!rows.length) return [`${title}: none.`]
  const out = [`${title}:`]
  for (const r of rows) {
    const mark = r.aboveBaseline ? "  above baseline" : ""
    out.push(`  ${r.key}: ${r.items.length} item${r.items.length === 1 ? "" : "s"}, ${r.repeated} of ${r.known} with reviews took more than one round${mark}`)
    if (r.inspect) out.push(`    inspect ${r.inspect.id}: ${r.inspect.rounds} rounds, merge ${short(r.inspect.merge)} onto ${short(r.inspect.parent)}`)
    if (r.compare) out.push(`    compare ${r.compare.id}: 1 round, merge ${short(r.compare.merge)} onto ${short(r.compare.parent)}, ${r.compare.shared} path${r.compare.shared === 1 ? "" : "s"} in common`)
    else if (r.inspect) out.push(`    compare: no one-round item changed it`)
    if (r.bearsOn.length) out.push(`    bears on: ${r.bearsOn.map((b) => (b.from === "base" ? b.id : `${b.id} (on ${b.from} at ${short(b.commit)})`)).join(", ")}`)
  }
  void p
  return out
}

export function renderPatterns(p: Patterns): string {
  const byReason = new Map<string, string[]>()
  for (const u of p.unattributed) byReason.set(u.reason, [...(byReason.get(u.reason) ?? []), u.id])
  const unknown = [...byReason].map(([reason, ids]) => `  ${ids.length} with ${reason}: ${ids.slice(0, 8).join(", ")}${ids.length > 8 ? `, and ${ids.length - 8} more (--json lists them)` : ""}`)
  const share = p.baseline.known ? `${p.baseline.repeated} of ${p.baseline.known}` : "none"
  return [
    `Read at ${p.base.branch} ${p.base.tip}. Re-run: ${p.rerun}`,
    ...(p.unread.length
      ? [
          `Incomplete: ${p.unread.length} item record${p.unread.length === 1 ? "" : "s"} at the tip do not read, so their items are in no count:`,
          ...p.unread.map((u) => `  ${u.file}: ${u.field}: ${u.message}`),
        ]
      : []),
    `${p.done} done items: ${p.delivered.length} attributed to a merge of their own branch, ${p.unattributed.length} unknown.`,
    ...unknown,
    `Of the attributed items with recorded reviews, ${share} needed more than one round: the baseline each row is compared with.`,
    "",
    ...table("Paths changed by the most items (records left out)", p.paths, p),
    "",
    ...table(`Components (by descriptor at the base tip; ${NO_COMPONENT} is everything outside them)`, p.components, p),
    "",
    "A count of rounds says how a review went, not why, and nothing here judges a model or a reviewer.",
    "The re-run reproduces everything read from the base. An item that bears on a row from an unmerged branch is a live suggestion, named with its branch and commit.",
    "To follow up, add a row's evidence (--json gives it as a paragraph) to an item it bears on, or file one",
    `with \`atelier new "<title>"\` and put the evidence under its Goal.`,
    `How changes were attributed: ${p.rule}`,
  ].join("\n")
}

export function runPatterns(
  args: readonly string[],
  values: { repo: string; at?: string; top?: string },
  env: Env,
  print: (json: unknown, text: () => string) => string,
) {
  return Effect.gen(function* () {
    if (args.length) return yield* Effect.fail(new PatternsUsage("patterns takes no arguments"))
    const top = values.top === undefined ? undefined : Number(values.top)
    if (top !== undefined && !(Number.isInteger(top) && top > 0)) return yield* Effect.fail(new PatternsUsage(`--top takes a positive whole number, not \`${values.top}\``))
    const view = yield* openRepository(values.repo, { env, ...(values.at === undefined ? {} : { at: values.at }) })
    const p = yield* patterns(new Git(view.root), view, top === undefined ? {} : { top })
    return { out: print(p, () => renderPatterns(p)), code: 0 }
  })
}
