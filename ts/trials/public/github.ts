// Public `@atelier/github` helpers for trial examples.
// Zero internal runtime, Bun, or Effect dependencies.
import type { MergeRule } from "./workflow.ts"

function matchesGlob(filePath: string, pattern: string): boolean {
  if (pattern.endsWith("/**")) {
    const prefix = pattern.slice(0, -3)
    return filePath === prefix || filePath.startsWith(`${prefix}/`)
  }
  if (pattern.includes("*")) {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*")
    return new RegExp(`^${escaped}$`).test(filePath)
  }
  return filePath === pattern
}

export interface RequireCheckOptions {
  readonly paths?: readonly string[]
}

/**
 * Require a named CI check (recorded under `item.fields.checks[checkName] === "passed"`)
 * before merge whenever the branch touches matching paths (or always if `paths` is omitted).
 */
export function requireCheck(checkName: string, options: RequireCheckOptions = {}): MergeRule {
  const paths = options.paths
  return {
    id: `require-check:${checkName}`,
    description: paths?.length
      ? `CI check "${checkName}" must pass when changes touch ${paths.join(", ")}.`
      : `CI check "${checkName}" must pass before merge.`,
    check: (ctx) => {
      if (paths?.length) {
        const touched = ctx.change.paths.some((p) => paths.some((pat) => matchesGlob(p, pat)))
        if (!touched) return []
      }
      const checks = ctx.item.fields?.checks as Readonly<Record<string, unknown>> | undefined
      const status = checks?.[checkName]
      if (status === "passed") return []
      const actual = typeof status === "string" ? status : "missing"
      return [`CI check "${checkName}" has status "${actual}" (required "passed").`]
    },
  }
}
