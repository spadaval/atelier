// Runnable CLI command for static and runtime orientation across all five atelier-ewfq projects.
// Usage:
//   bun ts/trials/ewfq/orient.ts <kiln|journal|construction|localization|film|all> [--demo] [--changed-journal] [--json]
import { extendWorkflow } from "./compose.ts"
import constructionProject from "./examples/construction/atelier.ts"
import filmProject from "./examples/film/atelier.ts"
import journalProject, { atLeastReports } from "./examples/journal/atelier.ts"
import kilnProject from "./examples/kiln/atelier.ts"
import localizationProject from "./examples/localization/atelier.ts"
import {
  type ConditionInspection,
  explainOutcome,
  inspectItem,
  inspectProject,
  type ItemOrientation,
  type ProjectOrientation,
  type SourceLocation,
  type SourceProvenance,
  type StaticConditionOrientation,
  withSourceResolver,
} from "./introspect.ts"
import { createProject, type Project } from "./workflow.ts"

export const EXAMPLE_PROJECTS = {
  kiln: kilnProject,
  journal: journalProject,
  construction: constructionProject,
  localization: localizationProject,
  film: filmProject,
} as const satisfies Readonly<Record<string, Project>>

export type ExampleProjectName = keyof typeof EXAMPLE_PROJECTS

export interface ChangedJournalDemo {
  readonly description: string
  readonly beforeAct: ItemOrientation
  readonly actAttempt: Awaited<ReturnType<typeof explainOutcome>>
}

export async function runChangedJournalDemo(): Promise<ChangedJournalDemo> {
  const strictJournal = {
    manuscript: extendWorkflow(journalProject.manuscript, {
      update: [
        {
          from: journalProject.manuscript.states.review,
          on: journalProject.manuscript.actions.revise,
          replaceRequires: atLeastReports(2),
        },
      ],
    }),
  }

  const app = createProject(strictJournal)
  app.create("manuscript", "ms-101", {
    title: "Composable Workflows for Multi-Discipline Teams",
    revision: "r1",
    reports: [],
    responseLetters: [],
    decisions: [],
  })
  app.run("ms-101", "submit", "author:nina")
  app.run("ms-101", "report", "referee:omar", {
    recommendation: "revise",
    summary: "Clarify section 3 evaluation.",
  })

  return withSourceResolver(async (resolver) => {
    const beforeAct = await inspectItem(app, "ms-101", "editor:lin", { resolver })
    const outcome = app.run("ms-101", "revise", "editor:lin", {
      letter: "Please address referee comments.",
    })
    const actAttempt = await explainOutcome(strictJournal.manuscript, outcome, resolver)
    return {
      description:
        "Journal manuscript ms-101 in review (r1) with 1 referee report after changing revise.requires to atLeastReports(2).",
      beforeAct,
      actAttempt,
    }
  })
}

export async function runProjectDemo(name: ExampleProjectName): Promise<ItemOrientation> {
  return withSourceResolver(async (resolver) => {
    if (name === "journal") {
      const app = createProject(journalProject)
      app.create("manuscript", "ms-101", {
        title: "Composable Workflows for Multi-Discipline Teams",
        revision: "r1",
        reports: [],
        responseLetters: [],
        decisions: [],
      })
      app.run("ms-101", "submit", "author:nina")
      return inspectItem(app, "ms-101", "editor:lin", { resolver })
    }
    if (name === "kiln") {
      const app = createProject(kilnProject)
      app.create("delivery", "drydock-ships-pipeline", {
        title: "Drydock ship compiler and runtime pipeline",
        workIds: ["tsk-70"],
        suitePassed: false,
        landedRevision: null,
      })
      app.create(
        "code",
        "tsk-70",
        {
          title: "Ship blueprint compiler",
          parentId: null,
          blockedBy: [],
          implementer: "agent:dev",
          reviewer: "reviewer:sol",
          reviewNote: "Approved",
          checks: [{ name: "unit", passed: true }],
          outcome: null,
        },
        "approved",
      )
      return inspectItem(app, "tsk-70", "agent:dev", { resolver })
    }
    if (name === "construction") {
      const app = createProject(constructionProject)
      app.create("rfi", "rfi-042", {
        title: "Level 3 mechanical duct beam penetration",
        drawingRevision: "rev-A",
        replies: [],
        designation: null,
        officialAnswers: [],
      })
      app.run("rfi-042", "reply", "specialist:mep", { body: "Need 200mm sleeve." })
      return inspectItem(app, "rfi-042", "manager:pat", { resolver })
    }
    if (name === "localization") {
      const app = createProject(localizationProject)
      app.create("source", "checkout-count", {
        key: "checkout.items_count",
        text: "{count} items in cart",
        revision: 1,
      })
      app.create("translation", "tr-ja", {
        sourceId: "checkout-count",
        locale: "ja-JP",
        text: "カートに {count} 件の商品",
        approvals: [],
      })
      return inspectItem(app, "tr-ja", "reviewer:fr-FR", { resolver })
    }
    const app = createProject(filmProject)
    app.create("shot", "shot-042", {
      shotCode: "SH042",
      takes: [],
      selection: null,
    })
    return inspectItem(app, "shot-042", "supervisor:kiran", { resolver })
  })
}

function fmtLoc(loc: SourceLocation): string {
  return `${loc.file}:${loc.startLine}:${loc.startColumn}-${loc.endLine}:${loc.endColumn}`
}

function formatSource(source: SourceProvenance | undefined, indent: string): string[] {
  if (!source) return []
  if (source.status === "role_prefix") {
    const decl = source.declaration ? ` (${fmtLoc(source.declaration.location)})` : ""
    return [`${indent}source: role prefix "${source.roleId}" -> ${source.pattern}${decl}`]
  }
  if (source.status === "unsupported") {
    return [`${indent}source: [UNSUPPORTED] ${source.reason}`]
  }
  const lines: string[] = []
  lines.push(`${indent}source: ${fmtLoc(source.location)}`)
  lines.push(`${indent}  code: ${source.code.replace(/\s+/g, " ")}`)
  if (source.factory) {
    const argText = source.factory.args
      .map((a) => `${a.name ? `${a.name}=` : ""}${JSON.stringify(a.value)}`)
      .join(", ")
    lines.push(`${indent}  rule factory: ${source.factory.name}(${argText}) @ ${fmtLoc(source.factory.location)}`)
    lines.push(`${indent}    factory code: ${source.factory.code.replace(/\s+/g, " ")}`)
  }
  for (const h of source.helpers) {
    lines.push(`${indent}  helper ${h.name} @ ${fmtLoc(h.location)}: ${h.code.replace(/\s+/g, " ")}`)
  }
  return lines
}

function formatStaticCondition(c: StaticConditionOrientation, indent: string): string[] {
  const roleTag = c.role ? ` role=${c.role.id} ("${c.role.description}")` : ""
  const lines = [`${indent}- ${c.kind}[${c.index}]${roleTag}`]
  lines.push(...formatSource(c.source, `${indent}  `))
  return lines
}

export function formatProjectOrientation(name: string, orient: ProjectOrientation): string {
  const lines: string[] = []
  lines.push(`=== Static Orientation: ${name} ===`)
  for (const [wfKey, wf] of Object.entries(orient.workflows)) {
    lines.push("")
    lines.push(`Workflow "${wfKey}" (id=${wf.id}, initial=${wf.initial})`)
    lines.push(`  Description: ${wf.description}`)
    lines.push(`  Complete states: ${wf.completeStates.join(", ") || "none"}`)
    lines.push(
      `  Same-state actions: ${wf.graph.sameStateActions.map((s) => `${s.state}.${s.action}`).join(", ") || "none"}`,
    )
    lines.push(
      `  Reopen/revision loops: ${wf.graph.reopenLoops.map((l) => l.join(" -> ")).join("; ") || "none"}`,
    )
    lines.push("  States:")
    for (const st of wf.states) {
      const tags = [st.isInitial ? "initial" : "", st.complete ? "complete" : ""].filter(Boolean)
      lines.push(`    - ${st.id}${tags.length ? ` [${tags.join(", ")}]` : ""}: ${st.description}`)
    }
    lines.push("  Roles:")
    for (const r of wf.roles) {
      lines.push(`    - ${r.id} (${r.matcherKind}): ${r.description}`)
      if (r.matcherKind === "predicate") {
        lines.push(...formatSource(r.matcherSource, "      "))
      }
    }
    lines.push("  Actions:")
    for (const act of wf.actions) {
      const fields = act.inputFields
        .map((f) => `${f.name}${f.required ? "" : "?"}${f.description ? ` (${f.description})` : ""}`)
        .join(", ")
      lines.push(`    - ${act.id}: ${act.description}${fields ? ` | input: ${fields}` : " | input: none"}`)
    }
    lines.push("  Transitions:")
    for (const tr of wf.transitions) {
      const selfTag = tr.sameState ? " [same-state]" : ""
      lines.push(`    [${tr.index}] ${tr.from} --(${tr.on})--> ${tr.to}${selfTag}`)
      if (tr.description) lines.push(`      row description: ${tr.description}`)
      if (tr.by) lines.push(...formatStaticCondition(tr.by, "      "))
      for (const req of tr.requires) lines.push(...formatStaticCondition(req, "      "))
      for (const val of tr.validate) lines.push(...formatStaticCondition(val, "      "))
    }
  }
  return lines.join("\n")
}

function formatConditionInspection(c: ConditionInspection, indent: string): string[] {
  const roleTag = c.role ? ` role=${c.role.id}` : ""
  const lines = [`${indent}- [${c.status.toUpperCase()}] ${c.kind}[${c.index}]${roleTag}`]
  if (c.source) lines.push(...formatSource(c.source, `${indent}  `))
  if (Object.keys(c.evidence).length > 0) {
    lines.push(`${indent}  evidence: ${JSON.stringify(c.evidence)}`)
  }
  if (c.schemaIssues?.length) {
    lines.push(`${indent}  schemaIssues: ${c.schemaIssues.join("; ")}`)
  }
  if (c.error) {
    lines.push(`${indent}  error: ${c.error}`)
  }
  return lines
}

export function formatItemOrientation(orient: ItemOrientation): string {
  const lines: string[] = []
  lines.push(
    `--- Runtime Orientation: ${orient.item.type} "${orient.item.id}" for actor "${orient.actor}" ---`,
  )
  lines.push(
    `Current state: ${orient.currentState.id} (complete=${orient.currentState.complete}) — ${orient.currentState.description}`,
  )
  if (orient.dependencies) {
    lines.push(
      `Dependencies: unfinished=[${orient.dependencies.unfinished.join(", ")}], missing=[${orient.dependencies.missing.join(", ")}]`,
    )
  }
  for (const row of orient.applicableRows) {
    lines.push(
      `  Row [${row.rowIndex}] ${row.from} --(${row.on})--> ${row.to} => ${row.status.toUpperCase()}${row.sameState ? " [same-state]" : ""}`,
    )
    if (row.description) lines.push(`    row description: ${row.description}`)
    for (const c of row.conditions) {
      lines.push(...formatConditionInspection(c, "    "))
    }
  }
  return lines.join("\n")
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const asJson = args.includes("--json")
  const withDemo = args.includes("--demo")
  const changedJournal = args.includes("--changed-journal")
  const positional = args.filter((a) => !a.startsWith("--"))
  const target = positional[0] ?? (changedJournal ? "journal" : "all")

  const names: ExampleProjectName[] =
    target === "all"
      ? (Object.keys(EXAMPLE_PROJECTS) as ExampleProjectName[])
      : target in EXAMPLE_PROJECTS
        ? [target as ExampleProjectName]
        : (() => {
            console.error(
              `Unknown project "${target}". Expected one of: ${Object.keys(EXAMPLE_PROJECTS).join(", ")}, all`,
            )
            process.exit(1)
          })()

  await withSourceResolver(async (resolver) => {
    const staticResults: Record<string, ProjectOrientation> = {}
    for (const name of names) {
      staticResults[name] = await inspectProject(EXAMPLE_PROJECTS[name], resolver)
    }

    const demos: Record<string, ItemOrientation> = {}
    if (withDemo) {
      for (const name of names) {
        demos[name] = await runProjectDemo(name)
      }
    }

    const changedDemo = changedJournal ? await runChangedJournalDemo() : undefined

    if (asJson) {
      console.log(
        JSON.stringify(
          {
            projects: staticResults,
            ...(withDemo ? { demos } : {}),
            ...(changedDemo ? { changedJournalDemo: changedDemo } : {}),
          },
          null,
          2,
        ),
      )
      return
    }

    for (const name of names) {
      console.log(formatProjectOrientation(name, staticResults[name]!))
      if (withDemo && demos[name]) {
        console.log("")
        console.log(formatItemOrientation(demos[name]!))
      }
      console.log("")
    }

    if (changedDemo) {
      console.log("=== Changed Journal Rule Demo (atLeastReports(2)) ===")
      console.log(changedDemo.description)
      console.log(formatItemOrientation(changedDemo.beforeAct))
      console.log(
        `Act attempt (${changedDemo.actAttempt.actor} -> ${changedDemo.actAttempt.action}): ok=${changedDemo.actAttempt.ok}`,
      )
      for (const f of changedDemo.actAttempt.failedConditions) {
        console.log(formatConditionInspection(f, "  ").join("\n"))
      }
    }
  })
}
