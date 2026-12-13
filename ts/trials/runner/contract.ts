// Shared trial runner contract coordinated across atelier-u3i8, atelier-19s9,
// and atelier-ygil. Each trial emits comparable structured outcomes so the
// human architecture decision (atelier-75lp) rests on the same evidence shape.
import type { DesignKind, ProjectCodeExecuted, ProjectCodeState } from "../runtime/loader.ts"

export interface TrialMetrics {
  readonly recordWrites: number
  readonly merges: number
  readonly conflicts: number
  readonly cliCalls: number
  readonly refusals: number
  readonly humanInterruptions: number
}

export interface StepTrace {
  readonly actor: string
  readonly checkout: string
  readonly command: string
  readonly ok: boolean
  readonly outcome?: "ok" | "refused" | "failed"
  readonly summary: string
  readonly reasons?: readonly string[]
}

export interface TypecheckOutcome {
  readonly fixtureName: string
  readonly ok: boolean
  readonly diagnostics: string
}

export interface VariantOutcome {
  readonly design: DesignKind
  readonly variant: string
  readonly passed: boolean
  readonly policySource: string
  readonly importedFiles: readonly string[]
  readonly steps: readonly StepTrace[]
  readonly yamlDiff?: string
  readonly independentRead?: {
    readonly checkout: string
    readonly stage: string
    readonly reviewedCommit?: string
    readonly reviewer?: string
    readonly verdict?: string
    readonly rationale?: string
    readonly policyStatus: string
    readonly projectCodeExecuted: ProjectCodeExecuted
    readonly projectCodeAttempted?: boolean
    readonly projectCodeState?: ProjectCodeState
    readonly unavailableJudgments?: readonly string[]
  }
  readonly refusals: readonly {
    readonly action: string
    readonly actor: string
    readonly reasons: readonly string[]
    readonly passed?: boolean
    readonly expectedReason?: string
  }[]
  readonly metrics: TrialMetrics
}

export interface TrialReport {
  readonly trialId: string
  readonly binaryPath: string
  readonly typechecks: readonly TypecheckOutcome[]
  readonly variants: readonly VariantOutcome[]
  readonly simulated: readonly string[]
}

export function formatTrialReport(report: TrialReport): string {
  const lines: string[] = [
    `=== Trial ${report.trialId} ===`,
    `Standalone CLI binary: ${report.binaryPath}`,
    "",
    "External fixture typechecks (public imports only):",
  ]
  for (const tc of report.typechecks) {
    lines.push(`  [${tc.ok ? "PASS" : "FAIL"}] ${tc.fixtureName}`)
    if (!tc.ok && tc.diagnostics) {
      lines.push(`    ${tc.diagnostics.split("\n").join("\n    ")}`)
    }
  }
  lines.push("")
  for (const v of report.variants) {
    lines.push(`--- ${v.design} / ${v.variant} [${v.passed ? "PASS" : "FAIL"}] ---`)
    lines.push(`Policy: ${v.policySource}${v.importedFiles.length ? ` (imports: ${v.importedFiles.join(", ")})` : ""}`)
    for (const s of v.steps) {
      const badge = s.outcome ?? (s.ok ? "ok" : "refused")
      lines.push(`  [${badge}] (${s.checkout} as ${s.actor}) ${s.command} -> ${s.summary}`)
      for (const r of s.reasons ?? []) lines.push(`      reason: ${r}`)
    }
    if (v.independentRead) {
      const ir = v.independentRead
      const codeDetails = [
        `projectCodeExecuted=${ir.projectCodeExecuted}`,
        ...(ir.projectCodeAttempted !== undefined ? [`projectCodeAttempted=${ir.projectCodeAttempted}`] : []),
        ...(ir.projectCodeState ? [`projectCodeState=${ir.projectCodeState}`] : []),
      ].join(", ")
      lines.push(
        `  Independent read (${ir.checkout}): stage=${ir.stage}, verdict=${ir.verdict ?? "none"}, commit=${ir.reviewedCommit?.slice(0, 12) ?? "none"}, policy=${ir.policyStatus}, ${codeDetails}`,
      )
      if (ir.unavailableJudgments?.length) {
        lines.push(`    unavailable live judgments: ${ir.unavailableJudgments.join(", ")}`)
      }
    }
    if (v.yamlDiff) {
      lines.push("  YAML diff (review commit):")
      for (const diffLine of v.yamlDiff.split("\n").slice(0, 64)) {
        lines.push(`    ${diffLine}`)
      }
    }
    lines.push(
      `  Metrics: cliCalls=${v.metrics.cliCalls}, recordWrites=${v.metrics.recordWrites}, refusals=${v.metrics.refusals}, merges=${v.metrics.merges}, conflicts=${v.metrics.conflicts}`,
    )
    lines.push("")
  }
  lines.push("Still simulated in this trial:")
  for (const s of report.simulated) lines.push(`  - ${s}`)
  return lines.join("\n")
}
