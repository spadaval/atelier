// Component descriptors and merge checks in the CLI: the descriptors `check`
// validates (the checkout's, the index's with `--staged`, or one revision's
// with `--at`), the forecast `status` gives on an approved item, and
// `affected`. Ported from crates/atelier-cli (check.rs, commands.rs,
// output.rs and view_output.rs). Every answer comes from
// `@atelier/delivery`: `scan` for descriptors and `select` for checks, the
// selection `merge` acts on, judged by the base tip's policy. Nothing here
// runs a check or a setup command.
import { Effect } from "effect"
import { type Git, GitError, type Session, deliveryKind, oneLine, recordBranch } from "@atelier/core"
import {
  Catalog,
  type Forecast,
  type Invalid,
  type Policy,
  type Problem,
  type Selection,
  basePolicy,
  catalogAt,
  catalogInCheckout,
  catalogInIndex,
  forecast,
  parsePolicy,
  ChecksUnreadable,
  problemLine,
  select,
  selectedIds,
} from "@atelier/delivery"

export const AFFECTED_HELP = `  affected [<BASE> [<HEAD>]]     which components and merge checks merging HEAD would run, as merge selects
                                 them; or those a change from BASE to HEAD (default HEAD) selects`

/** Which descriptors `check` read: the checkout's, its index's, or one revision's. */
export type Where = { readonly kind: "checkout" } | { readonly kind: "index" } | { readonly kind: "revision"; readonly rev: string }

/** What `check` found of the descriptors it read: how many components validate, or every problem. */
export interface DescriptorCheck {
  readonly read: string
  readonly components: number
  readonly problems: readonly Problem[]
}

const placeName = (w: Where) => (w.kind === "checkout" ? "the checkout" : w.kind === "index" ? "the index" : w.rev)

/** Every component descriptor `where` holds, validated as a merge validates them. Git failing is an error, never no components. */
export function checkDescriptors(git: Git, where: Where): Effect.Effect<DescriptorCheck, GitError> {
  return Effect.gen(function* () {
    const found = where.kind === "checkout" ? yield* catalogInCheckout(git) : where.kind === "index" ? yield* catalogInIndex(git) : yield* catalogAt(git, where.rev)
    const read = placeName(where)
    return found instanceof Catalog ? { read, components: found.components.length, problems: [] } : { read, components: 0, problems: found }
  })
}

export function descriptorText(d: DescriptorCheck): string {
  if (!d.problems.length) return `Every component descriptor in ${d.read} validates (${d.components} component${d.components === 1 ? "" : "s"}).`
  return [`Component descriptors in ${d.read} that are not valid:`, ...d.problems.map((p) => `  ${problemLine(p)}`)].join("\n")
}

// ------------------------------------------------------------ forecast

/** The forecast for one item `status` shows: what its merge would run, or why that cannot be told yet. */
export interface ItemForecast {
  readonly id: string
  readonly branch: string
  readonly head: string | null
  readonly forecast: Forecast | null
  readonly policy: Policy | null
  /** Why no forecast could be made, which `merge` refuses on too. */
  readonly unknown: string | null
}

/** Why no selection can be made: the descriptors `invalid` names. */
export function invalidText(base: string, invalid: Invalid): string {
  const said =
    invalid.invalid === "merged"
      ? `merged into ${base}, the branch leaves component descriptors or merge checks that are not valid:`
      : `${base}'s component descriptors are not valid, so which component checks run cannot be told:`
  return [said, ...invalid.problems.map((p) => `  ${problemLine(p)}`)].join("\n")
}

const noun = (n: number) => (n === 1 ? "check" : "checks")
const ids = (xs: readonly string[]) => xs.map((x) => `\`${oneLine(x)}\``).join(", ")

/** What `status` forecasts of the merge checks `merge` runs, in the Rust tool's words; empty where none is configured. */
export function forecastLines(base: string, f: ItemForecast): string[] {
  if (f.unknown !== null || !f.forecast || !f.policy) return [`\`atelier merge\` cannot tell yet which merge checks it runs, and refuses until it can: ${f.unknown}`]
  const s = f.forecast.selection
  if ("invalid" in s) return `\`atelier merge\` refuses as things stand: ${invalidText(base, s)}`.split("\n")
  const ran = selectedIds(s)
  const out: string[] = []
  if (ran.length) out.push("`atelier merge` runs these merge checks on the tree merging makes:", ...ran.map((id) => `  ${id}`))
  const n = s.skipped.length
  if (n)
    out.push(
      ran.length
        ? `It skips ${n} merge ${noun(n)}, since the branch changes no file ${n === 1 ? "it watches" : "they watch"}: ${ids(s.skipped)}.`
        : `\`atelier merge\` runs none of the ${n} merge ${noun(n)} configured, since the branch changes no file ${n === 1 ? "it watches" : "they watch"}: ${ids(s.skipped)}.`,
    )
  for (const g of s.gone) out.push(`It does not run component \`${g.name}\`'s ${g.checks} merge ${noun(g.checks)}: the merged tree no longer holds component \`${g.name}\` at ${g.descriptor}.`)
  // Only where what runs depends on what changed is the forecast's ground worth saying.
  const scoped = f.policy.components || f.policy.checks.some((c) => c.paths.length)
  if (f.forecast.conflicts && scoped) out.push(`The branch does not merge cleanly into ${base}, so this forecast is from its changes since it forked.`)
  return out
}

/**
 * The forecast of what `merge` would run for each item the caller holds
 * whose next action is to merge it: its branch, as `merge` reads it,
 * merged virtually into the base's tip and judged by the base tip's policy.
 * A failure is said, never thrown: `status` still prints.
 */
export function heldForecasts(s: Session, held: readonly { readonly id: string; readonly next: { readonly action: string } | null }[]): Effect.Effect<ItemForecast[]> {
  return Effect.forEach(
    held.filter((e) => e.next?.action === "merge"),
    (e) => {
      const branch = recordBranch(s.view.config, e.id)
      const unknown = (why: string, head: string | null = null): ItemForecast => ({ id: e.id, branch, head, forecast: null, policy: null, unknown: why })
      return Effect.gen(function* () {
        const head = yield* s.git.ref(`refs/heads/${branch}`)
        if (!head) return unknown(`this clone has no local branch ${branch}`)
        const policy = yield* basePolicy(s.git, s.view.baseTip)
        if ("unreadable" in policy) return unknown(policy.unreadable, head)
        return { id: e.id, branch, head, forecast: yield* forecast(s.git, policy, s.view.baseTip, head), policy, unknown: null } satisfies ItemForecast
      }).pipe(Effect.catchTag("GitError", (err) => Effect.succeed(unknown(err.message))))
    },
  )
}

// ------------------------------------------------------------ affected

/** What `affected` compared: HEAD's forecast merge into the base, or two revisions given. */
export type Compared =
  | { readonly kind: "forecast"; readonly base: string; readonly baseTip: string; readonly head: string; readonly conflicts: boolean }
  | { readonly kind: "range"; readonly base: readonly [string, string]; readonly head: readonly [string, string] }

/** What `affected` printed: the account, or nothing to forecast, or a refusal. */
export type Affected =
  | { readonly compared: Compared; readonly components: boolean; readonly selection: Selection }
  | { readonly nothing: string }
  | { readonly refused: "affected"; readonly message: string }

const short = (c: string) => c.slice(0, 7)

/**
 * `affected`: which components and merge checks a change touches, by the
 * one selection `merge` uses. With no revision, `HEAD` merged virtually
 * into the base, as `status` forecasts it; a branch of record changes
 * alone, or `HEAD` already in the base, has nothing to forecast, which is
 * said rather than refused. With `base` (and `head`, `HEAD` unless given),
 * `select` on those two commits, read by `base`'s configuration and
 * components, with components `head` adds. A revision that names no commit,
 * a missing configuration, descriptors that do not validate and a diff that
 * fails each refuse, never an empty answer.
 */
export function affected(s: Session, base?: string, head?: string): Effect.Effect<Affected, GitError> {
  return Effect.gen(function* () {
    const refused = (why: string): Affected => ({ refused: "affected", message: `\`atelier-next affected\` refused: ${why}` })
    const git = s.git
    if (base === undefined) {
      const baseName = s.view.config.baseBranch
      const resolved = yield* git.exec(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])
      if (resolved.code !== 0) return refused("HEAD names no commit yet.")
      const at = new TextDecoder().decode(resolved.stdout).trim()
      const branch = s.checkout.branch
      // The branch's kind is `merge`'s own answer, so the two cannot disagree: a records branch runs no merge check.
      const kind = branch ? yield* deliveryKind(git, s.view, branch, at) : undefined
      if (kind && kind.kind !== "item")
        return { nothing: `Nothing to forecast: ${branch} holds record changes alone, which \`atelier merge\` lands with its records checked and no merge check run. \`atelier-next affected <base> [<head>]\` compares two revisions.` }
      if (yield* git.isAncestor(at, s.view.baseTip))
        return { nothing: `Nothing to forecast: HEAD (${short(at)}) is already in ${baseName}, so merging it changes nothing. \`atelier-next affected <base> [<head>]\` compares two revisions.` }
      const policy = yield* basePolicy(git, s.view.baseTip)
      if ("unreadable" in policy) return refused(`${policy.unreadable}.`)
      const f = yield* forecast(git, policy, s.view.baseTip, at)
      if ("invalid" in f.selection) return refused(invalidText(baseName, f.selection))
      return { compared: { kind: "forecast", base: baseName, baseTip: s.view.baseTip, head: at, conflicts: f.conflicts }, components: policy.components, selection: f.selection }
    }
    const headRev = head ?? "HEAD"
    const commits: string[] = []
    for (const rev of [base, headRev]) {
      const r = yield* git.exec(["rev-parse", "--verify", "--quiet", "--end-of-options", `${rev}^{commit}`])
      if (r.code !== 0) return refused(`\`${rev}\` names no commit in this clone.`)
      commits.push(new TextDecoder().decode(r.stdout).trim())
    }
    const [from, to] = commits as [string, string]
    const text = yield* git.file(from, ".atelier/config.toml")
    if (text === undefined) return refused(`\`${base}\` holds no .atelier/config.toml, so it has no merge checks or components to select from.`)
    let policy: Policy
    try {
      policy = parsePolicy(text)
    } catch (e) {
      if (e instanceof ChecksUnreadable) return refused(`${base}'s merge checks cannot be read: ${e.message}`)
      throw e
    }
    const selection = yield* select(git, policy, from, to, yield* git.changedPaths(from, to))
    if ("invalid" in selection) return refused(invalidText(base, selection))
    return { compared: { kind: "range", base: [base, from], head: [headRev, to] }, components: policy.components, selection }
  })
}

/** `affected`'s account: one fact a line, a fixed label and its value, identities one-line, so a line can be read by a script or pasted into `ATELIER_SKIP`. */
export function affectedText(a: Affected): string {
  if ("nothing" in a) return a.nothing
  if ("refused" in a) return a.message
  const { compared: c, selection: s } = a
  const out: string[] = []
  let policy: string
  if (c.kind === "forecast") {
    out.push(`Forecast: HEAD (${short(c.head)}) merged into ${c.base} (${short(c.baseTip)}), as \`atelier merge\` would merge it now.`)
    if (c.conflicts) out.push(`HEAD does not merge cleanly into ${c.base}, so this forecast is from its changes since it forked.`)
    policy = c.base
  } else {
    out.push(`Range: ${c.base[0]} (${short(c.base[1])}) to ${c.head[0]} (${short(c.head[1])}), with the config and components of ${c.base[0]}, and components ${c.head[0]} adds.`)
    policy = c.base[0]
  }
  out.push(`Changed paths: ${s.changed.length}`)
  out.push(!a.components ? `Components: not enabled, since ${policy}'s .atelier/config.toml does not set components = true` : s.touched.length ? `Components: ${s.touched.join(", ")}` : "Components: none touched")
  const ran = selectedIds(s)
  for (const id of ran) out.push(`Runs: ${oneLine(id)}`)
  for (const id of s.skipped) out.push(`Skips: ${oneLine(id)}`)
  for (const g of s.gone) out.push(`Not run: component ${g.name}'s ${g.checks} merge ${noun(g.checks)}, since the merged tree no longer holds component ${g.name} at ${g.descriptor}`)
  out.push(`Merge checks: ${ran.length} run, ${s.skipped.length} skipped, of ${ran.length + s.skipped.length} configured`)
  return out.join("\n")
}
