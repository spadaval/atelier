// Runnable CLI command for static and runtime orientation across all five atelier-ewfq projects.
// Shows workflow graphs independently of available operations, uses Function.prototype.toString.call
// plus explicit bound arguments, and NEVER runs operations during inspection.
// Usage:
//   bun ts/trials/ewfq/orient.ts <kiln|journal|construction|localization|film|all> [--demo] [--changed-journal] [--json]
import { extendWorkflow } from "./compose.ts"
import constructionProject from "./examples/construction/atelier.ts"
import filmProject from "./examples/film/atelier.ts"
import journalProject, { atLeastReports } from "./examples/journal/atelier.ts"
import kilnProject from "./examples/kiln/atelier.ts"
import localizationProject from "./examples/localization/atelier.ts"
import {
  type ExplainedOutcome,
  explainOutcome,
  inspectItem,
  inspectProject,
  type ItemOrientation,
  type ProjectOrientation,
  type StaticConditionOrientation,
} from "./introspect.ts"
import {
  type ConditionEvaluation,
  createProject,
  type PredicateText,
  type Project,
} from "./workflow.ts"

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
  readonly actAttempt: ExplainedOutcome
}

export function runChangedJournalDemo(): ChangedJournalDemo {
  const baseManuscript = journalProject.workflows.manuscript
  const strictJournal: Project = {
    workflows: {
      manuscript: extendWorkflow(baseManuscript, {
        update: [
          {
            from: baseManuscript.states.review,
            to: baseManuscript.states.revision,
            replaceRequires: atLeastReports(2),
          },
        ],
      }),
    },
    operations: journalProject.operations,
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

  const beforeAct = inspectItem(app, "ms-101", "editor:lin")
  const outcome = app.run("ms-101", "revise", "editor:lin", {
    letter: "Please address referee comments.",
  })
  const actAttempt = explainOutcome(outcome)
  return {
    description:
      "Journal manuscript ms-101 in review (r1) with 1 referee report after changing review -> revision requires to atLeastReports(2).",
    beforeAct,
    actAttempt,
  }
}

export function runProjectDemo(name: ExampleProjectName): ItemOrientation {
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
    return inspectItem(app, "ms-101", "editor:lin")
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
    return inspectItem(app, "tsk-70", "agent:dev")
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
    return inspectItem(app, "rfi-042", "manager:pat")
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
    return inspectItem(app, "tr-ja", "reviewer:fr-FR")
  }
  const app = createProject(filmProject)
  app.create("shot", "shot-042", {
    shotCode: "SH042",
    takes: [],
    selection: null,
  })
  return inspectItem(app, "shot-042", "supervisor:kiran")
}

function formatPredicate(pred: PredicateText | undefined, indent: string): string[] {
  if (!pred) return []
  if (pred.status === "role_prefix") {
    return [`${indent}rule: role prefix "${pred.roleId}" -> ${pred.pattern}`]
  }
  if (pred.status === "unavailable") {
    const lines = [`${indent}rule: [UNAVAILABLE] ${pred.reason}`]
    if (pred.boundArgs && Object.keys(pred.boundArgs).length > 0) {
      lines.push(`${indent}boundArgs: ${JSON.stringify(pred.boundArgs)}`)
    }
    return lines
  }
  const nameTag = pred.name ? `${pred.name}: ` : ""
  const lines = [`${indent}rule: ${nameTag}${pred.text.replace(/\s+/g, " ")}`]
  if (pred.boundArgs && Object.keys(pred.boundArgs).length > 0) {
    lines.push(`${indent}boundArgs: ${JSON.stringify(pred.boundArgs)}`)
  }
  return lines
}

function formatStaticCondition(c: StaticConditionOrientation, indent: string): string[] {
  const roleTag = c.role ? ` role=${c.role.id} ("${c.role.description}")` : ""
  const lines = [`${indent}- ${c.kind}[${c.index}]${roleTag}`]
  lines.push(...formatPredicate(c.predicate, `${indent}  `))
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
      `  Reopen/revision loops: ${wf.graph.reopenLoops.map((l) => l.join(" -> ")).join("; ") || "none"}`,
    )
    lines.push("  States:")
    for (const st of wf.states) {
      const tags = [
        st.isInitial ? "initial" : "",
        st.complete ? "complete" : "",
        st.hasRefinedSchema ? "refined-schema" : "",
      ].filter(Boolean)
      lines.push(`    - ${st.id}${tags.length ? ` [${tags.join(", ")}]` : ""}: ${st.description}`)
      for (const inv of st.invariants) {
        lines.push(...formatStaticCondition(inv, "      "))
      }
    }
    lines.push("  Roles:")
    for (const r of wf.roles) {
      lines.push(`    - ${r.id} (${r.matcherKind}): ${r.description}`)
      if (r.matcherKind === "predicate") {
        lines.push(...formatPredicate(r.matcher, "      "))
      }
    }
    lines.push("  In-state updates:")
    if (wf.updates.length === 0) {
      lines.push("    (none)")
    } else {
      for (const upd of wf.updates) {
        lines.push(`    [${upd.index}] in ${upd.state}`)
        if (upd.description) lines.push(`      description: ${upd.description}`)
        lines.push(...formatStaticCondition(upd.by, "      "))
        for (const req of upd.requires) lines.push(...formatStaticCondition(req, "      "))
        for (const chk of upd.check) lines.push(...formatStaticCondition(chk, "      "))
      }
    }
    lines.push("  Transitions:")
    if (wf.transitions.length === 0) {
      lines.push("    (none — ongoing single-state workflow)")
    } else {
      for (const tr of wf.transitions) {
        lines.push(`    [${tr.index}] ${tr.from} -> ${tr.to}`)
        if (tr.description) lines.push(`      description: ${tr.description}`)
        if (tr.by) lines.push(...formatStaticCondition(tr.by, "      "))
        for (const req of tr.requires) lines.push(...formatStaticCondition(req, "      "))
        for (const chk of tr.check) lines.push(...formatStaticCondition(chk, "      "))
      }
    }
  }

  lines.push("")
  lines.push("Operations (independent of state tables):")
  const opEntries = Object.entries(orient.operations)
  if (opEntries.length === 0) {
    lines.push("  (none installed)")
  } else {
    for (const [, op] of opEntries) {
      const fields = op.inputFields
        .map((f) => `${f.name}${f.required ? "" : "?"}${f.description ? ` (${f.description})` : ""}`)
        .join(", ")
      lines.push(
        `  - ${op.name} [${op.workflow}: ${op.states.join(" | ")}]: ${op.description}${fields ? ` | input: ${fields}` : " | input: none"}`,
      )
      if (op.by) lines.push(...formatStaticCondition(op.by, "    "))
      for (const req of op.requires) lines.push(...formatStaticCondition(req, "    "))
      for (const val of op.validate) lines.push(...formatStaticCondition(val, "    "))
    }
  }

  return lines.join("\n")
}

function formatConditionInspection(c: ConditionEvaluation, indent: string): string[] {
  const roleTag = c.role ? ` role=${c.role.id}` : ""
  const lines = [`${indent}- [${c.status.toUpperCase()}] ${c.kind}[${c.index}]${roleTag}`]
  if (c.predicate) lines.push(...formatPredicate(c.predicate, `${indent}  `))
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
  lines.push("  Permitted/blocked state transitions:")
  if (orient.transitions.length === 0) {
    lines.push("    (none from this state)")
  } else {
    for (const tr of orient.transitions) {
      lines.push(`    [${tr.rowIndex}] ${tr.from} -> ${tr.to} => ${tr.status.toUpperCase()}`)
      if (tr.description) lines.push(`      description: ${tr.description}`)
      for (const c of tr.conditions) lines.push(...formatConditionInspection(c, "      "))
    }
  }
  lines.push("  Permitted/blocked in-state updates:")
  if (orient.updates.length === 0) {
    lines.push("    (none allowed in this state)")
  } else {
    for (const upd of orient.updates) {
      lines.push(`    [${upd.rowIndex}] update in ${upd.state} => ${upd.status.toUpperCase()}`)
      if (upd.description) lines.push(`      description: ${upd.description}`)
      for (const c of upd.conditions) lines.push(...formatConditionInspection(c, "      "))
    }
  }
  lines.push("  Applicable operations (inspected without running):")
  if (orient.operations.length === 0) {
    lines.push("    (none installed for this state)")
  } else {
    for (const op of orient.operations) {
      lines.push(
        `    - ${op.operation} (${op.states.join(" | ")}) => ${op.status.toUpperCase()} — ${op.description}`,
      )
      for (const c of op.conditions) lines.push(...formatConditionInspection(c, "      "))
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

  const staticResults: Record<string, ProjectOrientation> = {}
  for (const name of names) {
    staticResults[name] = inspectProject(EXAMPLE_PROJECTS[name])
  }

  const demos: Record<string, ItemOrientation> = {}
  if (withDemo) {
    for (const name of names) {
      demos[name] = runProjectDemo(name)
    }
  }

  const changedDemo = changedJournal ? runChangedJournalDemo() : undefined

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
    process.exit(0)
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
      `Operation attempt (${changedDemo.actAttempt.actor} -> ${changedDemo.actAttempt.target}): ok=${changedDemo.actAttempt.ok}`,
    )
    for (const f of changedDemo.actAttempt.failedConditions) {
      console.log(formatConditionInspection(f, "  ").join("\n"))
    }
  }
}
