// Type inference and negative compile-time tests for @atelier/workflows.
// Every `@ts-expect-error` line is enforced by `tsc --noEmit -p .`.
import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  defineModel,
  extendWorkflow,
  NonBlankString,
  openProject,
  Schema as S,
  type WorkflowData,
  type WorkflowStatus,
  WorkflowRefusalError,
} from "../src/index.ts"

const tempDirs: string[] = []
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "atelier-wf-types-"))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const TaskData = S.Struct({
  title: NonBlankString,
  implementer: S.NullOr(NonBlankString),
  reviewer: S.NullOr(NonBlankString),
})
type TaskData = typeof TaskData.Type

const BuildingTaskData = S.Struct({
  ...TaskData.fields,
  implementer: NonBlankString,
})

const DoneTaskData = S.Struct({
  ...BuildingTaskData.fields,
  reviewer: NonBlankString,
})

const taskModel = defineModel({
  id: "task",
  description: "Engineering task workflow.",
  schema: TaskData,
  states: {
    open: { description: "Ready to claim." },
    building: { description: "In progress.", schema: BuildingTaskData },
    done: {
      description: "Completed after review.",
      complete: true,
      schema: DoneTaskData,
      invariants: ({ item }) => item.data.reviewer !== item.data.implementer,
    },
  },
  roles: {
    dev: { description: "Developer." },
    reviewer: { description: "Independent reviewer." },
  },
})

const taskWf = taskModel.workflow({
  initial: taskModel.states.open,
  transitions: [
    { from: taskModel.states.open, to: taskModel.states.building, by: taskModel.roles.dev },
    { from: taskModel.states.building, to: taskModel.states.done, by: taskModel.roles.reviewer },
  ],
})

const NoteData = S.Struct({
  title: NonBlankString,
  summary: S.String,
})

const noteModel = defineModel({
  id: "note",
  description: "Simple note workflow without roles.",
  schema: NoteData,
  states: {
    draft: { description: "Draft note." },
    published: { description: "Published note.", complete: true },
  },
})

const noteWf = noteModel.workflow({
  initial: noteModel.states.draft,
  transitions: [{ from: noteModel.states.draft, to: noteModel.states.published }],
})

const foreignModel = defineModel({
  id: "foreign",
  description: "Unregistered workflow for cross-workflow negative type checks.",
  schema: S.Struct({ title: NonBlankString }),
  states: {
    queued: { description: "Queued." },
    closed: { description: "Closed.", complete: true },
  },
  roles: {
    operator: { description: "Operator." },
  },
})

// Compile-time type equality helper.
type AssertEqual<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

const _checkData: AssertEqual<WorkflowData<typeof taskWf>, TaskData> = true
const _checkStatus: AssertEqual<WorkflowStatus<typeof taskWf>, "open" | "building" | "done"> = true
void _checkData
void _checkStatus

// Compile-time negative checks (never executed, checked strictly by tsc).
function compileTimeNegativeChecks() {
  const dir = "/tmp/unused"
  const store = openProject({
    root: dir,
    workflows: { task: taskWf, note: noteWf },
    actor: "dev:alice",
  })
  const tasks = store.for(taskWf)

  // 1. Raw string instead of first-class State in workflow definition.
  taskModel.workflow({
    // @ts-expect-error raw string is not a first-class State
    initial: "open",
    transitions: [],
  })

  // 2. Cross-workflow State in workflow initial & transitions.
  taskModel.workflow({
    // @ts-expect-error foreign state cannot be initial for taskModel
    initial: noteModel.states.draft,
    transitions: [
      {
        from: taskModel.states.open,
        // @ts-expect-error cross-workflow target state is rejected
        to: noteModel.states.published,
      },
    ],
  })

  // 3. Cross-workflow Role in transition authority.
  taskModel.workflow({
    initial: taskModel.states.open,
    transitions: [
      {
        from: taskModel.states.open,
        to: taskModel.states.building,
        // @ts-expect-error role belongs to foreignModel, not taskModel
        by: foreignModel.roles.operator,
      },
    ],
  })

  // 4. Invalid state schema adding a field not present in base schema.
  defineModel({
    id: "bad-refine",
    description: "Invalid refinement adding extra field.",
    schema: TaskData,
    states: {
      open: { description: "Open." },
      extra: {
        description: "Invalid extra field.",
        // @ts-expect-error refined schema cannot add fields absent from base schema
        schema: S.Struct({ ...TaskData.fields, extraField: S.String }),
      },
    },
  })

  // 5. Invalid state schema widening/mismatched type vs base schema.
  defineModel({
    id: "bad-widen",
    description: "Invalid refinement widening field type.",
    schema: TaskData,
    states: {
      open: { description: "Open." },
      widened: {
        description: "Widened title.",
        // @ts-expect-error refined schema must be a subtype of base schema
        schema: S.Struct({ ...TaskData.fields, title: S.Number }),
      },
    },
  })

  // 6. Cross-workflow target on typed collection.transition.
  // @ts-expect-error noteWf.states.published is not a State owned by taskWf
  tasks.transition("t-1", noteWf.states.published)

  // 7. Raw string target on typed collection.transition and store.transition.
  // @ts-expect-error raw string is rejected; pass first-class State
  tasks.transition("t-1", "done")
  // @ts-expect-error raw string is rejected; pass first-class State
  store.transition("t-1", "done")

  // 8. Unregistered foreign workflow state on store.transition.
  // @ts-expect-error foreignModel state is not registered in this project store
  store.transition("t-1", foreignModel.states.closed)

  // 9. Invalid patch field name or field type on typed collection.
  // @ts-expect-error unknown field in patch
  tasks.update("t-1", { nonexistent: 123 })
  // @ts-expect-error wrong type for title
  tasks.update("t-1", { title: 42 })

  // 10. Invalid workflow type or data on store.create.
  // @ts-expect-error unknown workflow type key
  store.create("missing", { data: { title: "x" } })
  store.create("task", {
    // @ts-expect-error missing required fields in TaskData
    data: { title: "incomplete" },
  })
  store.create("task", {
    data: { title: "ok", implementer: null, reviewer: null },
    // @ts-expect-error cross-workflow initial state
    status: noteWf.states.draft,
  })

  // 11. Duplicate role collision in extendWorkflow.
  extendWorkflow(taskWf, {
    roles: {
      // @ts-expect-error role "dev" already exists on base workflow
      dev: { description: "Duplicate dev role." },
    },
  })

  // 12. Positive inference checks (zero casts).
  const created = store.create("task", {
    data: { title: "Typed", implementer: null, reviewer: null },
  })
  const _title: string = created.data.title
  const _status: "open" | "building" | "done" = created.status
  const readBack = store.read(taskWf, created.id)
  if (readBack) {
    const _impl: string | null = readBack.data.implementer
    const _st: "open" | "building" | "done" = readBack.status
    void _impl
    void _st
  }
  const listed = tasks.list()
  const _firstTitle: string | undefined = listed[0]?.data.title
  void _title
  void _status
  void _firstTitle
}
void compileTimeNegativeChecks

describe("type and runtime ownership boundaries", () => {
  test("workflows are ordinary plain objects and reject self-loops, duplicate edges, and foreign targets at runtime", () => {
    expect(Object.getPrototypeOf(taskWf)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(noteWf)).toBe(Object.prototype)

    expect(() =>
      taskModel.workflow({
        initial: taskModel.states.open,
        transitions: [{ from: taskModel.states.open, to: taskModel.states.open }],
      }),
    ).toThrow(/self-loop/i)

    expect(() =>
      taskModel.workflow({
        initial: taskModel.states.open,
        transitions: [
          { from: taskModel.states.open, to: taskModel.states.building },
          { from: taskModel.states.open, to: taskModel.states.building },
        ],
      }),
    ).toThrow(/duplicate transition/i)

    expect(() =>
      taskModel.workflow({
        initial: noteModel.states.draft as any,
        transitions: [],
      }),
    ).toThrow(/does not belong/i)

    const store = openProject({
      root: makeTempDir(),
      workflows: { task: taskWf, note: noteWf },
      actor: "dev:alice",
    })
    const created = store.create("task", {
      id: "task-1",
      data: { title: "Check runtime ownership", implementer: null, reviewer: null },
    })
    expect(created.status).toBe("open")

    // Cross-workflow State passed through store.transition is refused at runtime.
    let caught: unknown
    try {
      store.transition("task-1", noteWf.states.published)
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(WorkflowRefusalError)
    const refusal = caught as WorkflowRefusalError
    expect(refusal.failedConditions[0]?.kind).toBe("foreign_state")

    // Raw string bypassed via cast is also refused at runtime.
    expect(() => store.transition("task-1", "building" as any)).toThrow(WorkflowRefusalError)
  })
})
