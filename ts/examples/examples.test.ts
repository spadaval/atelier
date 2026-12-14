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
  }, 60_000)
})
