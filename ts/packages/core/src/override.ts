// The lead's recorded override and the round cap. Ported from
// crates/atelier-core/src/skip.rs and the cap in actions.rs, with one rule
// the Rust tool lacks: only the lead of the work's mission, the thread
// holding work in no mission, or the human, may pass a rule.
//
// An override passes the rules one operation meets with a reason. The
// commit the operation makes carries each as an `Atelier-Skip: <rule>:
// <reason>` trailer, then `Atelier-Skip-By: <thread>`, as the current tool
// writes them, so the Rust `atelier log` and this tool's `log` both print it. A
// refusal of anything but a rule (a record that is not found or does not
// read, a branch to write on) is not passed.
//
// A failed merge check is passed only by a reason that names its command
// (`passChecks`), so a reason given for another rule cannot carry a merge
// past it (atelier-7ci6).
//
// Round `ROUND_CAP` or later asking for changes waits on the lead: the
// next submit is refused until the lead rules under the item's `## Rulings`
// to fix it or reshape it. Merging past it is an override of the merge
// gate, and dropping it is `drop`.
import type { Condition, Reason, Resolver } from "./actions.ts"
import * as md from "./markdown.ts"
import type { Read } from "./records.ts"

// Built here rather than with actions.ts's `refusal`, which reads this
// module's rulings: a condition is plain data.
const refusal = (reason: Reason, resolver: Resolver, message: string, decision = false): Condition => ({ kind: "refused", reason, resolver, decision, message })

/** The thread that stands for the human, as `--thread human` names it. */
export const HUMAN = "human"

/** The variable that gives a command an override's reason, as the current tool reads it. */
export const SKIP_VARIABLE = "ATELIER_SKIP"
/** The trailer key of one rule passed, `<rule>: <reason>`. */
export const SKIP_TRAILER = "Atelier-Skip"
/** The trailer key of the thread that passed a commit's rules. */
export const SKIP_BY_TRAILER = "Atelier-Skip-By"

/** `text` with its whitespace made single spaces, as a trailer's one line and a check's identity are compared. */
export const oneLine = (text: string) => text.split(/\s+/).filter(Boolean).join(" ")

/** The rules an operation passed, the reason given, and who gave it. */
export interface Overridden {
  readonly rules: readonly string[]
  readonly reason: string
  readonly by: string
}

/**
 * Whether a condition is a rule, which an override may pass: not a record
 * that is missing, proposed or does not read, input that does not hold, a
 * branch to write on, or a review that cannot be judged.
 */
export function isRule(c: Condition): boolean {
  if (c.kind === "refused")
    return !["not found", "invalid input", "branch", "behind", "stale", "invalid review", "no writeup", "proposed", "code", "conflict", "moved", "invalid records", "validator", "unfinished", "forge"].includes(c.reason)
  return !["malformed response", "no branch", "branch exists"].includes(c.kind)
}

/** Who may override: on work in `mission`, its lead; on work in none, its `holder` (atelier-i72a); on either, the human. */
export interface OverrideScope {
  readonly caller: string
  readonly mission: string | null
  readonly lead: string | null
  /**
   * The thread answering for work in no mission: an item's holder, or the
   * caller where the operation is what takes the work up (`start`) or
   * nobody holds it (a backlog branch). Null where no thread does. Read
   * only when `mission` is null.
   */
  readonly holder: string | null
  /** The reason given, if any: `ATELIER_SKIP`'s value. */
  readonly reason: string | undefined
}

/** Whether the caller may depart from the process on this work: see `OverrideScope`. */
export function mayRule(scope: Omit<OverrideScope, "reason">): boolean {
  if (scope.caller === HUMAN) return true
  const answers = scope.mission === null ? scope.holder : scope.lead
  return answers !== null && answers === scope.caller
}

/**
 * `conditions` passed by the override in `scope`, or the conditions that
 * still refuse the operation. With no conditions nothing is passed. With no
 * reason the conditions stand. An empty reason, a caller who may not pass
 * rules here (`mayRule`), or a condition that is not a rule refuses, each
 * said beside the conditions.
 */
export function override(scope: OverrideScope, conditions: readonly Condition[]): { readonly passed: Overridden | null } | { readonly refused: readonly Condition[] } {
  if (!conditions.length) return { passed: null }
  if (scope.reason === undefined) return { refused: conditions }
  const out = [...conditions]
  const reason = oneLine(scope.reason)
  if (!reason) out.push(refusal("invalid input", "lead", `${SKIP_VARIABLE} is set but empty: an override needs a reason, which the commit records`))
  if (!mayRule(scope))
    out.push(
      scope.mission
        ? refusal("not lead", "lead", `only ${scope.mission}'s lead${scope.lead ? `, ${scope.lead},` : ""} or the human may pass a rule with ${SKIP_VARIABLE}`)
        : refusal(
            "not holder",
            "lead",
            scope.holder
              ? `this work has no mission, so only the thread holding it, ${scope.holder}, or the human may pass a rule with ${SKIP_VARIABLE}`
              : `nobody holds this work, or a rule in the way is about a mission's work, so only the human may pass it here with ${SKIP_VARIABLE}`,
          ),
    )
  // A decision that is the human's, such as the go-ahead for a plan, is passed by the human alone: the lead's authority does not stand in for it.
  const human = scope.caller === HUMAN ? [] : conditions.filter((c) => c.resolver === "human" && c.decision)
  if (human.length) out.push(refusal("not lead", "human", `only the human may pass ${human.map((c) => `"${oneLine(c.message)}"`).join(", ")}, which waits on the human's decision`, true))
  const fixed = conditions.filter((c) => !isRule(c))
  if (fixed.length) out.push(refusal("not a rule", "lead", `${SKIP_VARIABLE} passes only a rule, and ${fixed.map((c) => `"${oneLine(c.message)}"`).join(", ")} is not one`))
  if (out.length > conditions.length) return { refused: out }
  return { passed: { rules: conditions.map((c) => oneLine(c.message)), reason, by: scope.caller } }
}

/** `message` with a trailer for each rule `passed` passed, and the thread that passed them. */
export function withTrailers(message: string, passed: Overridden | null | undefined): string {
  if (!passed || !passed.rules.length) return message
  const lines = [...new Set(passed.rules.map((r) => `${SKIP_TRAILER}: ${oneLine(r)}: ${passed.reason}`)), `${SKIP_BY_TRAILER}: ${passed.by}`]
  return `${message.replace(/\n+$/, "")}\n\n${lines.join("\n")}\n`
}

// --------------------------------------------------------- merge checks

/**
 * The identities among `identities` (every check one merge could run) that
 * `reason` names, each in its one-line form. Ported from skip.rs `named`:
 * the reason is read once, left to right. At the reason's start and after a
 * space, a quote or a backtick, of the identities written there and
 * followed by `:` and then a space or the end, the longest is named, and
 * reading resumes after its colon. Nothing else names a check, so text
 * inside a named identity, or straddling it and its explanation, names
 * nothing: "make desk: flaky" names `make desk` and not `desk`.
 */
export function namedChecks(reason: string, identities: readonly string[]): Set<string> {
  const text = oneLine(reason)
  const ids = [...new Set(identities.map(oneLine).filter(Boolean))]
  const explained = (rest: string, id: string) => rest.startsWith(id + ":") && (rest.length === id.length + 1 || rest[id.length + 1] === " ")
  const found = new Set<string>()
  let at = 0
  let boundary = true
  while (at < text.length) {
    const rest = text.slice(at)
    const longest = boundary ? ids.filter((id) => explained(rest, id)).sort((a, b) => b.length - a.length)[0] : undefined
    if (longest !== undefined) {
      found.add(longest)
      at += longest.length + 1
      boundary = false
      continue
    }
    const next = String.fromCodePoint(rest.codePointAt(0)!)
    boundary = next === " " || "\"'`".includes(next)
    at += next.length
  }
  return found
}

/** What `passChecks` decided: the merge may go ahead past `passed`, or `refused` says why not. */
export type ChecksPassed = { readonly ok: true; readonly passed: Overridden | null } | { readonly ok: false; readonly conditions: readonly Condition[] }

/**
 * Whether a merge may go ahead with `failed` checks failing, for
 * atelier-2463's merge: each failed check must be named by the override's
 * reason (`namedChecks` over `identities`, every check the merge could
 * run), and the caller may pass rules on this work (`mayRule`). `passed` carries a
 * rule per failed check for the merge commit's trailers.
 */
export function passChecks(scope: OverrideScope, identities: readonly string[], failed: readonly string[]): ChecksPassed {
  const conditions = failed.map((check) => refusal("check failed", "lead", `merge check \`${oneLine(check)}\` failed`, true))
  if (!conditions.length) return { ok: true, passed: null }
  const named = namedChecks(scope.reason ?? "", [...identities, ...failed])
  const unnamed = scope.reason === undefined ? [] : failed.filter((check) => !named.has(oneLine(check)))
  const r = override(scope, conditions)
  const extra = unnamed.map((check) =>
    refusal("not a rule", "lead", `${SKIP_VARIABLE}'s reason does not name \`${oneLine(check)}\`, so it does not pass its failure: write "${oneLine(check)}: <why>" in the reason`),
  )
  if ("refused" in r) return { ok: false, conditions: [...r.refused, ...extra] }
  if (extra.length) return { ok: false, conditions: [...conditions, ...extra] }
  return { ok: true, passed: r.passed }
}

// ------------------------------------------------------------- rulings

/** How the lead rules on an item at the round cap, where a record says it: fix it, or reshape it. */
export type RulingKind = "fix" | "reshape"

/** One line under an item's `## Rulings`. */
export interface Ruling {
  readonly round: number
  readonly kind: RulingKind
  readonly by: string
  readonly at: string
  readonly reason: string
}

export const RULINGS_HEADING = "Rulings"
const RULING = /^- Round ([1-9][0-9]*): (fix|reshape), by (.+?), ([0-9]{4}-[0-9]{2}-[0-9]{2}T[^ ]+): (.+)$/

export function rulingLine(r: Ruling): string {
  return `- Round ${r.round}: ${r.kind}, by ${r.by}, ${r.at}: ${oneLine(r.reason)}`
}

/** Each line under `## Rulings`, read or why it does not read. */
export function parseRulings(body: string): Read<Ruling>[] {
  const content = md.section(body, 2, RULINGS_HEADING)
  if (content === undefined) return []
  return content
    .split("\n")
    .filter((l) => l.trim())
    .map((line): Read<Ruling> => {
      const m = RULING.exec(line.trim())
      if (!m) return { ok: false, message: `a ruling reads "- Round <n>: fix|reshape, by <thread>, <time>: <reason>", not "${line.trim()}"` }
      return { ok: true, value: { round: Number(m[1]), kind: m[2] as RulingKind, by: m[3]!, at: m[4]!, reason: m[5]! } }
    })
}

/** The lead's ruling on round `round`, if the record holds one. */
export function rulingOn(body: string, round: number): Ruling | undefined {
  return parseRulings(body).flatMap((r) => (r.ok && r.value.round === round ? [r.value] : []))[0]
}
