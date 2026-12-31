// Integration tests for external callers, second-process & second-checkout reads,
// definition changes removing occupied states or invalidating fields, manual repair,
// Git recovery of historical judgments, independent branch claims, and v3 coexistence.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { openRepository } from "@atelier/core"
import { projectText } from "../../core/test/fixture.ts"
import {
  defineModel,
  isWorkflowRefusalError,
  NonBlankString,
  openProject,
  parseRecordText,
  Schema as S,
  WorkflowRefusalError,
} from "../src/index.ts"

const PACKAGE_ENTRY = pathToFileURL(resolve(import.meta.dir, "../src/index.ts")).href

const tempDirs: string[] = []
function makeTempDir(prefix = "atelier-wf-int-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function git(cwd: string, ...args: string[]): string {
  const proc = Bun.spawnSync(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test User",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test User",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
  })
  if (proc.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${proc.stderr.toString()}`)
  }
  return proc.stdout.toString().trim()
}

function initGitRepo(prefix = "atelier-wf-git-"): string {
  const dir = makeTempDir(prefix)
  git(dir, "init", "-b", "master")
  git(dir, "config", "user.name", "Test User")
  git(dir, "config", "user.email", "test@example.com")
  writeFileSync(join(dir, "README.md"), "# Disposable test repo\n")
  git(dir, "add", "README.md")
  git(dir, "commit", "-m", "Initial commit")
  return dir
}

const TaskV1Data = S.Struct({
  title: NonBlankString,
  priority: S.Literals(["low", "medium", "high"]),
  implementer: S.NullOr(NonBlankString),
  reviewer: S.NullOr(NonBlankString),
  reviewNote: S.NullOr(NonBlankString),
  subjectCommit: S.NullOr(NonBlankString),
})

const BuildingV1Data = S.Struct({
  ...TaskV1Data.fields,
  implementer: NonBlankString,
})

const ReviewedV1Data = S.Struct({
  ...BuildingV1Data.fields,
  reviewer: NonBlankString,
  reviewNote: NonBlankString,
  subjectCommit: NonBlankString,
})

function makeWorkflowV1() {
  const model = defineModel({
    id: "task",
    description: "V1 task workflow with review state.",
    schema: TaskV1Data,
    states: {
      open: { description: "Open task." },
      building: { description: "Being built.", schema: BuildingV1Data },
      review: { description: "In review with recorded judgment.", schema: ReviewedV1Data },
      done: { description: "Completed.", complete: true, schema: ReviewedV1Data },
    },
    roles: {
      dev: { description: "Developer." },
      reviewer: { description: "Independent reviewer." },
    },
  })
  const { open, building, review, done } = model.states
  const { dev, reviewer } = model.roles
  return model.workflow({
    initial: open,
    transitions: [
      { from: open, to: building, by: dev },
      { from: building, to: review, by: reviewer, requires: ({ item, actor }) => item.data.implementer !== actor },
      { from: review, to: done, by: dev },
    ],
  })
}

function makeWorkflowV2RemovedReview() {
  // Definition change: removes the `review` state and narrows `priority` to exclude "low".
  const TaskV2Data = S.Struct({
    title: NonBlankString,
    priority: S.Literals(["medium", "high"]),
    implementer: S.NullOr(NonBlankString),
    reviewer: S.NullOr(NonBlankString),
    reviewNote: S.NullOr(NonBlankString),
    subjectCommit: S.NullOr(NonBlankString),
  })
  const DoneV2Data = S.Struct({
    ...TaskV2Data.fields,
    implementer: NonBlankString,
    reviewer: NonBlankString,
    reviewNote: NonBlankString,
    subjectCommit: NonBlankString,
  })
  const model = defineModel({
    id: "task",
    description: "V2 task workflow without review state and with stricter priority.",
    schema: TaskV2Data,
    states: {
      open: { description: "Open task." },
      building: { description: "Being built." },
      done: { description: "Completed.", complete: true, schema: DoneV2Data },
    },
    roles: {
      dev: { description: "Developer." },
    },
  })
  const { open, building, done } = model.states
  const { dev } = model.roles
  return model.workflow({
    initial: open,
    transitions: [
      { from: open, to: building, by: dev },
      { from: building, to: done, by: dev },
    ],
  })
}

describe("external caller and multi-process durability", () => {
  test("external script outside the repo runs sequential writes, stops on uncaught refusal, and a second process observes persisted state", () => {
    const repo = initGitRepo("atelier-wf-ext-repo-")
    const callerDir = makeTempDir("atelier-wf-ext-caller-")
    const script1 = join(callerDir, "write-and-fail.ts")
    const script2 = join(callerDir, "read-second-process.ts")

    writeFileSync(
      script1,
      `import { defineModel, NonBlankString, openProject, Schema as S } from ${JSON.stringify(PACKAGE_ENTRY)}

const Data = S.Struct({
  title: NonBlankString,
  implementer: S.NullOr(NonBlankString),
})
const model = defineModel({
  id: "task",
  description: "External caller workflow.",
  schema: Data,
  states: {
    open: { description: "Open." },
    building: { description: "Building.", schema: S.Struct({ ...Data.fields, implementer: NonBlankString }) },
    done: { description: "Done.", complete: true },
  },
  roles: { dev: { description: "Developer." } },
})
const { open, building, done } = model.states
const task = model.workflow({
  initial: open,
  transitions: [
    { from: open, to: building, by: model.roles.dev },
    { from: building, to: done, by: model.roles.dev },
  ],
})

const store = openProject({ root: process.argv[2]!, workflows: { task }, actor: "dev:ext" })
const tasks = store.for(task)
tasks.create({ id: "ext-1", data: { title: "Survives failure", implementer: null }, body: "External prose.\\n" })
tasks.create({ id: "ext-2", data: { title: "Stays open", implementer: null } })
tasks.transition("ext-1", building, { implementer: "dev:ext" })
// Uncaught refusal: no open -> done edge. Must stop the script immediately!
tasks.transition("ext-2", done)
// Unreachable line if refusal stops execution:
tasks.transition("ext-2", building, { implementer: "dev:ext" })
`,
    )

    writeFileSync(
      script2,
      `import { defineModel, NonBlankString, openProject, Schema as S } from ${JSON.stringify(PACKAGE_ENTRY)}

const Data = S.Struct({
  title: NonBlankString,
  implementer: S.NullOr(NonBlankString),
})
const model = defineModel({
  id: "task",
  description: "External caller workflow.",
  schema: Data,
  states: {
    open: { description: "Open." },
    building: { description: "Building.", schema: S.Struct({ ...Data.fields, implementer: NonBlankString }) },
    done: { description: "Done.", complete: true },
  },
  roles: { dev: { description: "Developer." } },
})
const { open, building, done } = model.states
const task = model.workflow({
  initial: open,
  transitions: [
    { from: open, to: building, by: model.roles.dev },
    { from: building, to: done, by: model.roles.dev },
  ],
})

const store = openProject({ root: process.argv[2]!, workflows: { task }, actor: "dev:reader" })
const items = store.list(task).map((i) => ({
  id: i.id,
  status: i.status,
  implementer: i.data.implementer,
  body: i.body,
  historyLen: i.history.length,
}))
console.log(JSON.stringify(items))
`,
    )

    // Process 1 runs from outside the repo and terminates non-zero on the uncaught refusal.
    const run1 = Bun.spawnSync([process.execPath, script1, repo], {
      cwd: callerDir,
      stdout: "pipe",
      stderr: "pipe",
    })
    expect(run1.exitCode).not.toBe(0)
    expect(run1.stderr.toString()).toContain('Refused transition "ext-2" -> "done"')

    // Process 2 reads the durable YAML + Markdown written by Process 1.
    const run2 = Bun.spawnSync([process.execPath, script2, repo], {
      cwd: callerDir,
      stdout: "pipe",
      stderr: "pipe",
    })
    expect(run2.exitCode).toBe(0)
    const observed = JSON.parse(run2.stdout.toString()) as Array<Record<string, unknown>>
    expect(observed).toEqual([
      {
        id: "ext-1",
        status: "building",
        implementer: "dev:ext",
        body: "External prose.\n",
        historyLen: 2,
      },
      {
        id: "ext-2",
        status: "open",
        implementer: null,
        body: "",
        historyLen: 1,
      },
    ])
  })
})

describe("definition changes, manual repair, and Git recovery", () => {
  test("removing an occupied state or invalidating a field preserves original data, explains invalidity, refuses writes, recovers after manual repair, and recovers historical judgments via Git", () => {
    const repo = initGitRepo("atelier-wf-defchange-")
    const wfV1 = makeWorkflowV1()
    const storeV1 = openProject({ root: repo, workflows: { task: wfV1 }, actor: "dev:alice" })

    // Create a subject code commit whose SHA the review judgment will cite.
    writeFileSync(join(repo, "app.ts"), "export const answer = 42\n")
    git(repo, "add", "app.ts")
    git(repo, "commit", "-m", "Implement feature")
    const subjectCommit = git(repo, "rev-parse", "HEAD")

    // Item 1 enters state `review` (which V2 will remove).
    storeV1.create("task", {
      id: "task-occupied",
      data: {
        title: "Reviewed work",
        priority: "high",
        implementer: null,
        reviewer: null,
        reviewNote: null,
        subjectCommit: null,
      },
      body: "## Review Context\n\nChecked edge cases on app.ts.\n",
    })
    storeV1.transition("task-occupied", wfV1.states.building, { implementer: "dev:alice" })
    storeV1.as("reviewer:ada").transition("task-occupied", wfV1.states.review, {
      reviewer: "reviewer:ada",
      reviewNote: "Verified answer === 42 and error paths.",
      subjectCommit,
    })

    // Item 2 has priority "low" (which V2 will invalidate).
    storeV1.create("task", {
      id: "task-lowprio",
      data: {
        title: "Low priority cleanup",
        priority: "low",
        implementer: null,
        reviewer: null,
        reviewNote: null,
        subjectCommit: null,
      },
    })

    git(repo, "add", ".atelier/work")
    git(repo, "commit", "-m", "Record review judgment and open task")
    const judgmentCommit = git(repo, "rev-parse", "HEAD")

    // Switch to V2 definition: `review` removed, `priority: "low"` invalidated.
    const wfV2 = makeWorkflowV2RemovedReview()
    const storeV2 = openProject({ root: repo, workflows: { task: wfV2 }, actor: "dev:alice" })

    // 1. Removed occupied state is inspectable with preserved data and clear explanation.
    const occupiedInsp = storeV2.inspect("task-occupied")!
    expect(occupiedInsp.valid).toBe(false)
    if (!occupiedInsp.valid) {
      expect(occupiedInsp.raw.status).toBe("review")
      expect((occupiedInsp.raw.data as Record<string, unknown>).reviewNote).toBe(
        "Verified answer === 42 and error paths.",
      )
      expect((occupiedInsp.raw.data as Record<string, unknown>).subjectCommit).toBe(subjectCommit)
      expect(occupiedInsp.raw.body).toContain("Checked edge cases")
      expect(occupiedInsp.problems[0]?.kind).toBe("unknown_state")
      expect(occupiedInsp.problems[0]?.occupiedState).toBe("review")
      expect(occupiedInsp.problems[0]?.knownStates).toEqual(["open", "building", "done"])
      expect(occupiedInsp.transitions).toEqual([])
    }

    // 2. Invalidated field is inspectable with preserved data and schema explanation.
    const lowPrioInsp = storeV2.inspect("task-lowprio")!
    expect(lowPrioInsp.valid).toBe(false)
    if (!lowPrioInsp.valid) {
      expect((lowPrioInsp.raw.data as Record<string, unknown>).priority).toBe("low")
      expect(lowPrioInsp.problems[0]?.kind).toBe("schema_invalid")
      expect(lowPrioInsp.problems[0]?.issues?.length).toBeGreaterThan(0)
    }
    expect(storeV2.problems().map((p) => p.id)).toEqual(["task-lowprio", "task-occupied"])

    // 3. Writes (and typed reads) are refused on both invalid items without modifying disk.
    const occupiedBefore = readFileSync(storeV2.itemPath("task-occupied"), "utf8")
    const lowPrioBefore = readFileSync(storeV2.itemPath("task-lowprio"), "utf8")

    let occupiedErr: unknown
    try {
      storeV2.transition("task-occupied", wfV2.states.done)
    } catch (err) {
      occupiedErr = err
    }
    expect(isWorkflowRefusalError(occupiedErr)).toBe(true)
    expect((occupiedErr as WorkflowRefusalError).problems[0]?.kind).toBe("unknown_state")
    expect(readFileSync(storeV2.itemPath("task-occupied"), "utf8")).toBe(occupiedBefore)

    expect(() => storeV2.update("task-occupied", { title: "Edit blocked" })).toThrow(
      WorkflowRefusalError,
    )
    expect(() => storeV2.get("task-occupied")).toThrow(WorkflowRefusalError)
    expect(readFileSync(storeV2.itemPath("task-occupied"), "utf8")).toBe(occupiedBefore)

    expect(() => storeV2.update("task-lowprio", { priority: "high" })).toThrow(WorkflowRefusalError)
    expect(() => storeV2.transition("task-lowprio", wfV2.states.building)).toThrow(
      WorkflowRefusalError,
    )
    expect(readFileSync(storeV2.itemPath("task-lowprio"), "utf8")).toBe(lowPrioBefore)

    // 4. Manual correction on disk restores validity and allows normal writes to resume.
    writeFileSync(
      storeV2.itemPath("task-occupied"),
      occupiedBefore.replace("status: review\n", "status: done\n"),
    )
    writeFileSync(
      storeV2.itemPath("task-lowprio"),
      lowPrioBefore.replace("priority: low\n", "priority: medium\n"),
    )

    expect(storeV2.problems()).toEqual([])
    const repairedOccupied = storeV2.read(wfV2, "task-occupied")
    expect(repairedOccupied?.status).toBe("done")
    expect(repairedOccupied?.data.reviewer).toBe("reviewer:ada")

    const repairedLow = storeV2.transition("task-lowprio", wfV2.states.building, {
      implementer: "dev:alice",
    })
    expect(repairedLow.status).toBe("building")
    expect(repairedLow.data.priority).toBe("medium")

    // Mutate and commit later changes so HEAD no longer holds the old `review` judgment.
    storeV2.update("task-occupied", { reviewNote: "Superseded note after migration" })
    git(repo, "add", ".atelier/work")
    git(repo, "commit", "-m", "Manual repair and later edit")

    // 5. Fresh clone + Git history recovers the earlier judgment, rationale, reviewer, and subject commit!
    const cloneDir = makeTempDir("atelier-wf-clone-")
    git(cloneDir, "clone", repo, ".")
    const historicalYaml = git(
      cloneDir,
      "show",
      `${judgmentCommit}:.atelier/work/task-occupied/item.yaml`,
    )
    const historicalBody = git(
      cloneDir,
      "show",
      `${judgmentCommit}:.atelier/work/task-occupied/body.md`,
    )
    const parsedHistorical = parseRecordText(historicalYaml, ".atelier/work/task-occupied/item.yaml")
    expect(parsedHistorical.ok).toBe(true)
    if (parsedHistorical.ok) {
      const data = parsedHistorical.record.data as Record<string, unknown>
      expect(parsedHistorical.record.status).toBe("review")
      expect(data.reviewer).toBe("reviewer:ada")
      expect(data.reviewNote).toBe("Verified answer === 42 and error paths.")
      expect(data.subjectCommit).toBe(subjectCommit)
      // Verify the cited subject commit itself is recoverable in the clone.
      const subjectFile = git(cloneDir, "show", `${data.subjectCommit}:app.ts`)
      expect(subjectFile).toBe("export const answer = 42")
    }
    expect(historicalBody).toContain("Checked edge cases on app.ts.")
  })

  test("malformed YAML, duplicate keys, id mismatch, and violated invariants stay inspectable, refuse writes, and do not break unrelated valid items", () => {
    const repo = initGitRepo("atelier-wf-corrupt-")
    const wf = makeWorkflowV1()
    const store = openProject({ root: repo, workflows: { task: wf }, actor: "dev:alice" })

    store.create("task", {
      id: "good-1",
      data: {
        title: "Healthy item",
        priority: "high",
        implementer: null,
        reviewer: null,
        reviewNote: null,
        subjectCommit: null,
      },
    })
    store.create("task", {
      id: "bad-yaml",
      data: {
        title: "Will be corrupted",
        priority: "high",
        implementer: null,
        reviewer: null,
        reviewNote: null,
        subjectCommit: null,
      },
    })
    store.create("task", {
      id: "dup-key",
      data: {
        title: "Will have duplicate YAML key",
        priority: "high",
        implementer: null,
        reviewer: null,
        reviewNote: null,
        subjectCommit: null,
      },
    })
    store.create("task", {
      id: "id-mismatch",
      data: {
        title: "Will have mismatched ID",
        priority: "high",
        implementer: null,
        reviewer: null,
        reviewNote: null,
        subjectCommit: null,
      },
    })

    // Corrupt three items on disk manually.
    writeFileSync(store.itemPath("bad-yaml"), "schema: [unterminated\n")
    const dupText = readFileSync(store.itemPath("dup-key"), "utf8")
    writeFileSync(store.itemPath("dup-key"), dupText.replace("status: open\n", "status: open\nstatus: done\n"))
    const misText = readFileSync(store.itemPath("id-mismatch"), "utf8")
    writeFileSync(store.itemPath("id-mismatch"), misText.replace("id: id-mismatch\n", "id: wrong-id\n"))

    // Healthy item still lists and transitions cleanly.
    expect(store.list(wf).map((i) => i.id)).toEqual(["good-1"])
    expect(store.transition("good-1", wf.states.building, { implementer: "dev:alice" }).status).toBe("building")

    // All three broken items surface with exact problem kinds and refuse writes.
    const byId = new Map(store.problems().map((p) => [p.id, p]))
    expect(byId.get("bad-yaml")?.problems[0]?.kind).toBe("parse_error")
    expect(byId.get("bad-yaml")?.raw.rawYaml).toContain("unterminated")
    expect(byId.get("dup-key")?.problems[0]?.kind).toBe("parse_error")
    expect(byId.get("id-mismatch")?.problems[0]?.kind).toBe("id_mismatch")

    expect(() => store.update("bad-yaml", { title: "x" })).toThrow(WorkflowRefusalError)
    expect(() => store.update("dup-key", { title: "x" })).toThrow(WorkflowRefusalError)
    expect(() => store.update("id-mismatch", { title: "x" })).toThrow(WorkflowRefusalError)
    // Duplicate creation is still refused even when the existing record is invalid!
    expect(() =>
      store.create("task", {
        id: "bad-yaml",
        data: {
          title: "Overwrite broken",
          priority: "high",
          implementer: null,
          reviewer: null,
          reviewNote: null,
          subjectCommit: null,
        },
      }),
    ).toThrow(WorkflowRefusalError)

    // Test invariant invalidation from a definition change (state invariant tightened).
    const stricterModel = defineModel({
      id: "task",
      description: "Tightened invariant on building.",
      schema: TaskV1Data,
      states: {
        open: { description: "Open." },
        building: {
          description: "Building must have reviewer pre-assigned.",
          schema: BuildingV1Data,
          invariants: ({ item }) => item.data.reviewer !== null,
        },
      },
    })
    const stricterWf = stricterModel.workflow({
      initial: stricterModel.states.open,
      transitions: [{ from: stricterModel.states.open, to: stricterModel.states.building }],
    })
    const stricterStore = openProject({ root: repo, workflows: { task: stricterWf }, actor: "dev:alice" })
    const invInsp = stricterStore.inspect("good-1")!
    expect(invInsp.valid).toBe(false)
    if (!invInsp.valid) {
      expect(invInsp.problems[0]?.kind).toBe("invariant_failed")
      expect((invInsp.raw.data as Record<string, unknown>).implementer).toBe("dev:alice")
    }
    expect(() => stricterStore.update("good-1", { reviewer: "reviewer:ada" })).toThrow(
      WorkflowRefusalError,
    )
  })
})

describe("independent branches claiming work vs same-branch second claim", () => {
  test("independent branches can claim the same item while a second claim on the same branch fails against current state", () => {
    const repo = initGitRepo("atelier-wf-branches-")
    const wf = makeWorkflowV1()
    const baseStore = openProject({ root: repo, workflows: { task: wf }, actor: "dev:init" })

    baseStore.create("task", {
      id: "claim-1",
      data: {
        title: "Contested item",
        priority: "high",
        implementer: null,
        reviewer: null,
        reviewNote: null,
        subjectCommit: null,
      },
    })
    git(repo, "add", ".atelier/work")
    git(repo, "commit", "-m", "Add open item on master")

    // Branch A claims the item as dev:alice.
    const wtA = makeTempDir("atelier-wf-wt-a-")
    const wtB = makeTempDir("atelier-wf-wt-b-")
    git(repo, "worktree", "add", "-b", "branch-a", wtA, "master")
    git(repo, "worktree", "add", "-b", "branch-b", wtB, "master")

    const storeA = openProject({ root: wtA, workflows: { task: wf }, actor: "dev:alice" })
    const claimedA = storeA.transition("claim-1", wf.states.building, { implementer: "dev:alice" })
    expect(claimedA.status).toBe("building")
    expect(claimedA.data.implementer).toBe("dev:alice")

    // A second claim on Branch A by dev:bob MUST fail against current state on disk.
    const yamlAfterAlice = readFileSync(storeA.itemPath("claim-1"), "utf8")
    let secondClaimErr: unknown
    try {
      storeA.as("dev:bob").transition("claim-1", wf.states.building, { implementer: "dev:bob" })
    } catch (err) {
      secondClaimErr = err
    }
    expect(isWorkflowRefusalError(secondClaimErr)).toBe(true)
    expect((secondClaimErr as WorkflowRefusalError).failedConditions[0]?.kind).toBe("self_loop")
    expect(readFileSync(storeA.itemPath("claim-1"), "utf8")).toBe(yamlAfterAlice)

    // Meanwhile, independent Branch B sees master's open item and CAN claim it as dev:bob.
    const storeB = openProject({ root: wtB, workflows: { task: wf }, actor: "dev:bob" })
    const claimedB = storeB.transition("claim-1", wf.states.building, { implementer: "dev:bob" })
    expect(claimedB.status).toBe("building")
    expect(claimedB.data.implementer).toBe("dev:bob")

    // Commit Branch A and open from a second checkout of Branch A: sees dev:alice's claim and refuses another claim.
    git(wtA, "add", ".atelier/work")
    git(wtA, "commit", "-m", "Alice claims claim-1")
    const wtACheck = makeTempDir("atelier-wf-wt-a-check-")
    git(repo, "worktree", "add", "--detach", wtACheck, "branch-a")
    const storeACheck = openProject({ root: wtACheck, workflows: { task: wf }, actor: "dev:carol" })
    expect(storeACheck.read(wf, "claim-1")?.data.implementer).toBe("dev:alice")
    expect(() =>
      storeACheck.transition("claim-1", wf.states.building, { implementer: "dev:carol" }),
    ).toThrow(WorkflowRefusalError)

    git(repo, "worktree", "remove", "--force", wtA)
    git(repo, "worktree", "remove", "--force", wtB)
    git(repo, "worktree", "remove", "--force", wtACheck)
  })
})

describe("coexistence with unconverted v3 records", () => {
  test("opt-in .atelier/work storage leaves v3 records untouched and readable by @atelier/core", async () => {
    const repo = initGitRepo("atelier-wf-v3-")

    // Write valid Atelier v3 project, mission, and item.
    const projectPath = join(repo, "atelier.ts")
    const missionPath = join(repo, ".atelier/missions/t-m1/mission.md")
    const itemPath = join(repo, ".atelier/items/t-i1/item.md")

    const missionText = `---
schema: atelier.mission
schema_version: 3
id: t-m1
title: Existing v3 mission
status: open
labels: []
lead: human
planners:
- human
created_at: 2026-12-14T00:00:00Z
---

## Why

Keep v3 intact.

## Outcome

V3 continues working unchanged.

## Success criteria

- Unconverted records stay readable.

## Scope

None.

## Authority

Human.

## Result
`
    const itemText = `---
schema: atelier.item
schema_version: 3
id: t-i1
title: Existing v3 item
status: open
mission: t-m1
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-14T00:00:00Z
---

## Goal

Stay untouched.

## Ready for review

- [ ] Untouched.

## Scope

v3 only.
`

    writeFileSync(join(repo, ".gitignore"), "")
    const mkdirp = (p: string) => {
      const dir = p.slice(0, p.lastIndexOf("/"))
      Bun.spawnSync(["mkdir", "-p", dir])
    }
    mkdirp(missionPath)
    mkdirp(itemPath)
    writeFileSync(projectPath, projectText())
    writeFileSync(missionPath, missionText)
    writeFileSync(itemPath, itemText)
    git(repo, "add", "atelier.ts", ".atelier")
    git(repo, "commit", "-m", "Add unconverted v3 records")
    git(repo, "config", "atelier.base", "master")
    git(repo, "config", "atelier.trust", "true")

    // Exercise opt-in @atelier/workflows store in the same repo.
    const wf = makeWorkflowV1()
    const store = openProject({ root: repo, workflows: { task: wf }, actor: "dev:alice" })
    store.create("task", {
      id: "w-1",
      data: {
        title: "Opt-in typed workflow item",
        priority: "high",
        implementer: null,
        reviewer: null,
        reviewNote: null,
        subjectCommit: null,
      },
      body: "Opt-in prose.\n",
    })
    store.transition("w-1", wf.states.building, { implementer: "dev:alice" })
    git(repo, "add", ".atelier/work")
    git(repo, "commit", "-m", "Add opt-in typed workflow record")

    // Verify v3 files are byte-for-byte untouched.
    expect(readFileSync(projectPath, "utf8")).toBe(projectText())
    expect(readFileSync(missionPath, "utf8")).toBe(missionText)
    expect(readFileSync(itemPath, "utf8")).toBe(itemText)
    expect(existsSync(join(repo, ".atelier/work/w-1/item.yaml"))).toBe(true)

    // Verify @atelier/core's v3 repository reader reads v3 cleanly with zero problems.
    const view = await Effect.runPromise(openRepository(repo))
    expect(view.problems).toEqual([])
    expect(view.items.map((i) => i.id)).toEqual(["t-i1"])
    expect(view.missions.map((m) => m.id)).toEqual(["t-m1"])
  })
})
