// Project helpers for the "Atelier itself" example in design.md.
// Pure ESNext TypeScript importing only `@atelier/workflow`.
import type { Blocker, MergeRule, ReviewRule, WorkItem, WorkQuery } from "@atelier/workflow"

/**
 * Derive cutover blockers from children that declare `requiredFor: <cutover-id>`
 * in their own YAML record, leaving the cutover file untouched and ignoring
 * unrelated follow-up siblings in the same mission.
 */
export function requiredForCutoverBlockers(item: WorkItem, work: WorkQuery): readonly Blocker[] {
  if (item.kind !== "cutover") return []
  return work
    .inMission(item.mission)
    .filter((other) => other.id !== item.id && other.requiredFor === item.id && other.stage !== "done")
    .map((other) => ({
      id: other.id,
      reason: `${other.id} (${other.stage}) declares requiredFor ${item.id}: ${other.title}`,
    }))
}

/**
 * Contrasting naive policy: every unfinished sibling in the mission blocks
 * cutover, including unrelated follow-up items that did not declare `requiredFor`.
 */
export function allMissionSiblingsBlockCutover(item: WorkItem, work: WorkQuery): readonly Blocker[] {
  if (item.kind !== "cutover") return []
  return work
    .inMission(item.mission)
    .filter((other) => other.id !== item.id && other.stage !== "done")
    .map((other) => ({
      id: other.id,
      reason: `unfinished mission sibling ${other.id} (${other.stage}) blocks cutover`,
    }))
}

/**
 * Local-only repository replacement review rule: allows self-review while still
 * requiring concrete verification notes and rationale.
 */
export const localSoloReview: ReviewRule = {
  id: "local-solo-review",
  description: "Local-only repository allows the implementer to self-review when concrete checks and rationale are recorded.",
  phase: "assessment",
  check: (ctx) => {
    const errs: string[] = []
    if (ctx.assessment.checked.length === 0) errs.push("Record at least one check performed in `checked`.")
    if (!ctx.assessment.rationale.trim()) errs.push("Record why the check convinced you in `rationale`.")
    return errs
  },
}

/**
 * Local-only replacement merge rule: drops remote CI check requirements and
 * requires only a recorded local verification note on the item.
 */
export const localMergeNoteRequired: MergeRule = {
  id: "local-merge-note",
  description: "Local-only repository requires `fields.localSmoke === \"passed\"` instead of GitHub CI.",
  check: (ctx) =>
    ctx.item.fields?.localSmoke === "passed"
      ? []
      : ["Local-only merge requires `fields.localSmoke: \"passed\"`."],
}
