// End-to-end verification of the six supported editable `@atelier/workflows` projects
// driven through the real TypeScript `atelier` CLI in isolated Git repositories.
import { describe, expect, test } from "bun:test"
import { ALL_SECTIONS, runExamples } from "./run.ts"
import { workflows as atelierWorkflows } from "./atelier/atelier.ts"
import { workflows as kilnWorkflows } from "./kiln/atelier.ts"
import { workflows as journalWorkflows } from "./journal/atelier.ts"
import { workflows as constructionWorkflows } from "./construction/atelier.ts"
import { workflows as localizationWorkflows } from "./localization/atelier.ts"
import { workflows as filmWorkflows } from "./film/atelier.ts"
import { inspectProject, validateProjectDefinition } from "@atelier/workflows"

describe("supported editable workflow projects", () => {
  test("all six projects export valid plain-object workflows with no operations layer", () => {
    const projects = [
      ["atelier", atelierWorkflows],
      ["kiln", kilnWorkflows],
      ["journal", journalWorkflows],
      ["construction", constructionWorkflows],
      ["localization", localizationWorkflows],
      ["film", filmWorkflows],
    ] as const

    for (const [name, workflows] of projects) {
      validateProjectDefinition({ workflows })
      const inspected = inspectProject({ workflows })
      expect(Object.keys(inspected.workflows).length).toBeGreaterThan(0)
      for (const wf of Object.values(workflows)) {
        expect(Object.getPrototypeOf(wf)).toBe(Object.prototype)
        expect(wf.description.trim().length).toBeGreaterThan(0)
      }
      // Verify no hidden operations property is attached
      expect("operations" in workflows).toBe(false)
      expect(name.length).toBeGreaterThan(0)
    }
    // Keep baseline rule bindings strictly verified even as the runner accepts author edits
    const hasBoundArg = (
      conditions: readonly { readonly predicate?: { readonly status: string; readonly boundArgs?: Readonly<Record<string, unknown>> } }[] | undefined,
      key: string,
      value: unknown,
    ) =>
      conditions?.some(
        (c) => c.predicate?.status === "available" && c.predicate.boundArgs?.[key] === value,
      ) ?? false

    const atelierInspected = inspectProject({ workflows: atelierWorkflows }).workflows.code!
    expect(
      hasBoundArg(atelierInspected.states.find((s) => s.id === "done")?.invariants, "checkName", "ts"),
    ).toBe(true)
    expect(
      hasBoundArg(
        atelierInspected.transitions.find((t) => t.from === "approved" && t.to === "done")?.requires,
        "checkName",
        "ts",
      ),
    ).toBe(true)

    const journalInspected = inspectProject({ workflows: journalWorkflows }).workflows.manuscript!
    expect(
      hasBoundArg(
        journalInspected.transitions.find((t) => t.from === "review" && t.to === "revision")?.requires,
        "minReports",
        1,
      ),
    ).toBe(true)
    expect(
      hasBoundArg(
        journalInspected.transitions.find((t) => t.from === "review" && t.to === "accepted")?.requires,
        "minReports",
        1,
      ),
    ).toBe(true)

    const constructionInspected = inspectProject({ workflows: constructionWorkflows }).workflows.rfi!
    expect(
      hasBoundArg(
        constructionInspected.transitions.find((t) => t.from === "open" && t.to === "closed")?.requires,
        "discipline",
        "structural",
      ),
    ).toBe(true)
  })

  test("all six projects, rule change, Git recovery, manual repair, and v3 compat pass via real CLI", () => {
    const summary = runExamples({ sections: ALL_SECTIONS })
    for (const section of summary.sections) {
      if (!section.ok) {
        throw new Error(`Section ${section.section} failed: ${section.error ?? "unknown error"}`)
      }
      expect(section.ok).toBe(true)
      expect(section.steps.length).toBeGreaterThan(0)
    }
    expect(summary.ok).toBe(true)

    const bySection = new Map(summary.sections.map((s) => [s.section, s]))
    expect(
      bySection
        .get("atelier")
        ?.steps.some((step) => step.summary.includes('requireCheck.boundArgs={"checkName":"ts"}')),
    ).toBe(true)
    expect(
      bySection
        .get("journal")
        ?.steps.some((step) => step.summary.includes('boundArgs={"minReports":1}')),
    ).toBe(true)
    expect(
      bySection
        .get("construction")
        ?.steps.some((step) =>
          step.failedConditions?.some(
            (c: any) => c.predicate?.boundArgs?.discipline === "structural",
          ),
        ),
    ).toBe(true)
    expect(
      bySection
        .get("kiln")
        ?.steps.filter((step) => step.label.startsWith("Non-shipwright cannot")).length,
    ).toBe(4)
  }, 60_000)
})
