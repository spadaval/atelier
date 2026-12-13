// Shared local helper module imported by both programmable and fixed trial
// configurations in atelier-19s9. Uses only `@atelier/workflow` public types.
import type { Blocker, WorkItem, WorkQuery } from "@atelier/workflow"

function requiredForTargets(item: WorkItem): readonly string[] {
  if (!item.requiredFor) return []
  return typeof item.requiredFor === "string" ? [item.requiredFor] : item.requiredFor
}

/**
 * Derived blocker rule: any unfinished sibling in the same mission whose own
 * record declares `requiredFor` naming `item.id` blocks `item`, carrying the
 * child's recorded reason without editing `item`'s YAML file.
 */
export function derivedRequiredForBlockers(item: WorkItem, work: WorkQuery): readonly Blocker[] {
  const out: Blocker[] = []
  for (const other of work.inMission(item.mission)) {
    if (other.id === item.id || other.stage === "done") continue
    if (!requiredForTargets(other).includes(item.id)) continue
    const detail =
      typeof other.fields?.requiredForReason === "string" && other.fields.requiredForReason.trim().length > 0
        ? other.fields.requiredForReason.trim()
        : `declared requiredFor ${item.id}`
    out.push({
      id: other.id,
      reason: `derived from ${other.id} (${other.stage}): ${detail}`,
    })
  }
  return out
}

/**
 * Naive sibling rule (for comparison, per design.md): every unfinished sibling
 * in the mission blocks a `cutover` item — including unrelated post-cutover
 * follow-ups such as `atelier-zmho`.
 */
export function naiveSiblingBlockers(item: WorkItem, work: WorkQuery): readonly Blocker[] {
  if (item.kind !== "cutover") return []
  const out: Blocker[] = []
  for (const other of work.inMission(item.mission)) {
    if (other.id === item.id || other.stage === "done") continue
    out.push({
      id: other.id,
      reason: `unfinished sibling ${other.id} (${other.stage}) blocks cutover`,
    })
  }
  return out
}
