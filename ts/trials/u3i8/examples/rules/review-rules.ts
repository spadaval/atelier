import type { ReviewRule } from "@atelier/workflow"

/**
 * Additive project rule: approving any change under `src/cli/` requires an
 * observed command transcript in the reviewer's `checked` evidence.
 */
export const requireCliTranscript: ReviewRule = {
  id: "require-cli-transcript",
  description: "Approving a CLI change requires an observed command transcript.",
  guidance: (ctx) =>
    ctx.change.paths.some((p) => p.startsWith("src/cli/"))
      ? ["Project rule (require-cli-transcript): run the changed CLI command and record a `Transcript:` entry in `checked`."]
      : [],
  check: (ctx) => {
    if (ctx.verdict === "changes") return []
    if (!ctx.change.paths.some((p) => p.startsWith("src/cli/"))) return []
    const hasTranscript = ctx.assessment.checked.some((entry) => /^\s*Transcript:/i.test(entry))
    return hasTranscript
      ? []
      : ["Approving a change under src/cli/ requires a `Transcript:` entry in `checked`."]
  },
}

/**
 * Replacement project rule for a local-only solo repository where self-review
 * is explicitly permitted as long as a `Self-check:` entry is recorded.
 */
export const soloLocalReview: ReviewRule = {
  id: "solo-local-review",
  description: "Solo local repository rule: permits self-review with an explicit Self-check entry.",
  guidance: () => ["Project rule (solo-local-review): record a `Self-check:` entry in `checked` describing what you verified."],
  check: (ctx) => {
    if (ctx.verdict === "changes") return []
    const hasSelfCheck = ctx.assessment.checked.some((entry) => /^\s*Self-check:/i.test(entry))
    return hasSelfCheck
      ? []
      : ["Solo local review requires a `Self-check:` entry in `checked`."]
  },
}
