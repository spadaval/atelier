/**
 * What is wrong with a set of records read together, as Rust's
 * `records/validate.rs` judges it: what reading one record alone cannot
 * see, such as a `blocked_by` naming no item, or a response naming no
 * finding, or a conditional plan review. Reading (`readForValidation`)
 * already refused what does not parse and a record whose ID is not its
 * directory's name. The pre-commit hook reports these for the records a commit
 * changes, judged against every record the index holds.
 */
import { type Decision, type Finding, type FindingName, type Problem, type Response, type ReviewName, findingKey, parseDecisions, parseFindings, parsePlanResponses, parseResponses } from "./records.ts"
import { type ItemDir, type MissionDir, type ReviewFile, isOpen, waitsOnLead } from "./findings.ts"
import { CHECKLIST_HEADING, LEGACY_CHECKLIST_HEADING, checklistHeadings, section } from "./markdown.ts"

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/
const COMMIT = /^[0-9a-f]{7,64}$/

export function validate(items: ReadonlyMap<string, ItemDir>, missions: ReadonlyMap<string, MissionDir>, unreadReviews: ReadonlyMap<string, readonly ReviewName[]> = new Map()): Problem[] {
  const problems: Problem[] = []
  for (const dir of missions.values()) {
    const { mission } = dir
    if (section(mission.body, 2, "Outcome") === undefined) problems.push({ file: dir.path, field: "Outcome", message: "the mission has no `## Outcome` section" })
    const named = reviews(dir.reviews, [], [], problems, unreadReviews.get(dir.path) ?? [])
    for (const r of dir.reviews)
      if (r.review.verdict === "conditional") problems.push({ file: r.path, field: "verdict", message: "conditional, which only an item's review gives: a plan review approves or asks for changes" })
    for (const r of parsePlanResponses(mission.body)) {
      if (r.ok && !named(r.value.finding))
        problems.push({ file: dir.path, field: "Plan responses", message: `\`${findingKey(r.value.finding)}\` names no finding of this mission's plan reviews` })
    }
  }
  for (const dir of items.values()) {
    const { item } = dir
    const problem = (field: string, message: string) => problems.push({ file: dir.path, field, message })
    if (item.mission && !missions.has(item.mission)) problem("mission", `\`${item.mission}\` names no mission`)
    for (const blocker of item.blockedBy) if (!items.has(blocker)) problem("blocked_by", `\`${blocker}\` names no item`)
    if (item.causedBy !== null && !ID.test(item.causedBy) && !COMMIT.test(item.causedBy))
      problem("caused_by", `\`${item.causedBy}\` is neither an item ID nor a commit hash`)
    if (section(item.body, 2, "Goal") === undefined) problem("Goal", "the item has no `## Goal` section")
    const headings = checklistHeadings(item.body).map((s) => s.heading)
    if (!headings.length) problem(CHECKLIST_HEADING, `the item has no \`## ${CHECKLIST_HEADING}\` section`)
    else if (headings.length > 1) {
      if (headings.includes(CHECKLIST_HEADING) && headings.includes(LEGACY_CHECKLIST_HEADING))
        problem(CHECKLIST_HEADING, `the item has both \`## ${CHECKLIST_HEADING}\` and \`## ${LEGACY_CHECKLIST_HEADING}\` sections; keep only \`## ${CHECKLIST_HEADING}\``)
      else problem(headings[0]!, `the item has more than one \`## ${headings[0]}\` section`)
    }
    let decisions: Decision[] = []
    try {
      decisions = parseDecisions(dir.path, item.body)
    } catch (e) {
      problems.push(problemOf(e, dir.path, "Decisions"))
    }
    const responses = parseResponses(item.body).flatMap((r) => (r.ok ? [r.value] : []))
    const named = reviews(dir.reviews, decisions, responses, problems, unreadReviews.get(dir.path) ?? [])
    for (const d of decisions) {
      if (d.finding && !named(d.finding)) problem(`Decisions: ${d.question}`, `\`Finding: ${findingKey(d.finding)}\` names no finding of this item's reviews`)
    }
    for (const r of responses) if (!named(r.finding)) problem("Responses", `\`${findingKey(r.finding)}\` names no finding of this item's reviews`)
  }
  return problems
}

/**
 * What is wrong with the reviews of one item or mission, given its
 * decisions and responses. Returns whether a finding name is one of
 * theirs, counting every name in a review that does not read or whose
 * findings do not read, which is reported once.
 */
function reviews(files: readonly ReviewFile[], decisions: readonly Decision[], responses: readonly Response[], problems: Problem[], unreadFiles: readonly ReviewName[]): (name: FindingName) => boolean {
  const findings: Finding[] = []
  const unread: string[] = unreadFiles.map((n) => `${n.round}-${n.suffix}`)
  for (const r of files) {
    if (r.review.round !== r.name.round) problems.push({ file: r.path, field: "round", message: `round ${r.review.round} is not the file name's round` })
    try {
      findings.push(...parseFindings(r.path, r.name, r.review.body))
    } catch (e) {
      problems.push(problemOf(e, r.path, "findings"))
      unread.push(`${r.name.round}-${r.name.suffix}`)
    }
  }
  const named = (n: FindingName) => findings.some((f) => findingKey(f.name) === findingKey(n)) || unread.includes(`${n.review.round}-${n.review.suffix}`)
  for (const r of files) {
    for (const f of findings.filter((f) => f.name.review.round === r.name.round && f.name.review.suffix === r.name.suffix)) {
      const field = `## Finding ${f.name.number}: ${f.title}`
      if (f.was && (!named(f.was) || f.was.review.round >= r.name.round))
        problems.push({ file: r.path, field, message: `\`Was: ${findingKey(f.was)}\` names no finding of an earlier round` })
      // One answered `not built` waits on the lead, and `merge` holds it.
      if (r.review.verdict === "approve" && isOpen(f, findings, decisions) && waitsOnLead(f.name, findings, responses) === undefined)
        problems.push({ file: r.path, field: "verdict", message: `approve, while fix-now finding ${findingKey(f.name)} is open` })
    }
  }
  return named
}

function problemOf(e: unknown, file: string, field: string): Problem {
  const p = (e as { problem?: Problem }).problem
  return p ?? { file, field, message: e instanceof Error ? e.message : String(e) }
}
