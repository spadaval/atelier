// Focused regression tests for round-1 review findings (1-e4v5.1 through 1-e4v5.7).
import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { SchemaTransformation } from "effect"
import fs, {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  defineModel,
  extendWorkflow,
  inspectWorkflow,
  isWorkflowRefusalError,
  NonBlankString,
  openProject,
  Schema as S,
  WorkflowRefusalError,
} from "../src/index.ts"

const tempDirs: string[] = []
function makeTempDir(prefix = "atelier-wf-reg-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function expectRefusal(fn: () => unknown): WorkflowRefusalError {
  try {
    fn()
  } catch (err) {
    if (isWorkflowRefusalError(err)) return err
    throw err
  }
  throw new Error("Expected WorkflowRefusalError, but call succeeded.")
}

// ---------------------------------------------------------------------------
// Finding 1: Codec round-trip and refusal of unpersistable values before writes
// ---------------------------------------------------------------------------

describe("Finding 1: public decoded inputs and persisted YAML schema round-trip", () => {
  test("codec fields (DateFromString, NumberFromString) round-trip across create, get, update, transition, and state refinements", () => {
    const root = makeTempDir("atelier-wf-f1-codec-")
    const CodecData = S.Struct({
      title: NonBlankString,
      count: S.NumberFromString,
      due: S.NullOr(S.DateFromString),
    })
    const DoneCodecData = S.Struct({
      ...CodecData.fields,
      count: S.NumberFromString.check(S.isGreaterThan(0)),
      due: S.DateFromString,
    })

    const model = defineModel({
      id: "codec",
      description: "Workflow using Effect codecs.",
      schema: CodecData,
      states: {
        open: { description: "Open." },
        done: { description: "Done.", complete: true, schema: DoneCodecData },
      },
    })
    const { open, done } = model.states
    const wf = model.workflow({
      initial: open,
      transitions: [{ from: open, to: done }],
    })

    const store = openProject({ root, workflows: { codec: wf }, actor: "dev:alice" })
    const due1 = new Date("2026-12-14T00:00:00.000Z")
    const created = store.create("codec", {
      id: "codec-1",
      data: { title: "Ship codecs", count: 0, due: due1 },
    })
    expect(created.data.count).toBe(0)
    expect(created.data.due).toBeInstanceOf(Date)
    expect(created.data.due?.toISOString()).toBe("2026-12-14T00:00:00.000Z")

    // On disk, encoded YAML representation stores strings for both codecs.
    const rawYaml = readFileSync(store.itemPath("codec-1"), "utf8")
    expect(rawYaml).toContain('count: "0"')
    expect(rawYaml).toContain("due: 2026-12-14T00:00:00.000Z")

    // Fresh store read decodes back identically.
    const reader = openProject({ root, workflows: { codec: wf }, actor: "dev:bob" })
    const fetched = reader.read(wf, "codec-1")
    expect(fetched?.data.count).toBe(0)
    expect(fetched?.data.due).toBeInstanceOf(Date)
    expect(fetched?.data.due?.toISOString()).toBe("2026-12-14T00:00:00.000Z")

    // Passing encoded-side string instead of public decoded number is refused before touching disk.
    const badCreate = expectRefusal(() =>
      store.create("codec", {
        id: "codec-bad",
        data: { title: "Wrong type", count: "1" as unknown as number, due: null },
      }),
    )
    expect(badCreate.failedConditions[0]?.kind).toBe("schema")
    expect(existsSync(store.itemDir("codec-bad"))).toBe(false)

    // State schema refinement rejects count=0 on transition without modifying item.yaml.
    const beforeTransitionYaml = readFileSync(store.itemPath("codec-1"), "utf8")
    const badTransition = expectRefusal(() => store.transition("codec-1", done))
    expect(badTransition.failedConditions[0]?.kind).toBe("state_schema")
    expect(readFileSync(store.itemPath("codec-1"), "utf8")).toBe(beforeTransitionYaml)

    // In-state update and transition with decoded values persist and round-trip cleanly.
    const codecs = store.for(wf)
    const updated = codecs.update("codec-1", { count: 2 })
    expect(updated.data.count).toBe(2)
    expect(reader.read(wf, "codec-1")?.data.count).toBe(2)

    const due2 = new Date("2026-12-15T12:30:00.000Z")
    const finished = codecs.transition("codec-1", done, { count: 5, due: due2 })
    expect(finished.status).toBe("done")
    expect(finished.data.count).toBe(5)
    expect(finished.data.due?.toISOString()).toBe("2026-12-15T12:30:00.000Z")

    const reloaded = reader.read(wf, "codec-1")
    expect(reloaded?.status).toBe("done")
    expect(reloaded?.data.count).toBe(5)
    expect(reloaded?.data.due?.toISOString()).toBe("2026-12-15T12:30:00.000Z")
  })

  test("refuses Schema.Date, undefined values, non-plain objects, and lossy codecs before creating or modifying files", () => {
    const root = makeTempDir("atelier-wf-f1-unpersistable-")

    // 1. S.Date encodes to Date instance (not YAML-persistable without a string/number codec).
    const dateModel = defineModel({
      id: "rawdate",
      description: "Uses raw Date without string codec.",
      schema: S.Struct({ due: S.Date }),
      states: { open: { description: "Open." } },
    })
    const dateWf = dateModel.workflow({ initial: dateModel.states.open, transitions: [] })
    const dateStore = openProject({ root, workflows: { rawdate: dateWf }, actor: "dev:a" })

    const dateErr = expectRefusal(() =>
      dateStore.create("rawdate", {
        id: "rawdate-1",
        data: { due: new Date("2026-12-14T00:00:00Z") },
      }),
    )
    expect(dateErr.failedConditions[0]?.kind).toBe("schema")
    expect(dateErr.message).toContain("DateFromString")
    expect(existsSync(dateStore.itemDir("rawdate-1"))).toBe(false)

    // 2. Values silently altered by YAML normalization: undefined in arrays/objects, Map, Set, BigInt.
    const anyModel = defineModel({
      id: "flex",
      description: "Permissive payload schema to test YAML normalization boundary.",
      schema: S.Struct({ title: NonBlankString, payload: S.Any }),
      states: {
        open: { description: "Open." },
        done: { description: "Done.", complete: true },
      },
    })
    const anyWf = anyModel.workflow({
      initial: anyModel.states.open,
      transitions: [{ from: anyModel.states.open, to: anyModel.states.done }],
    })
    const flexStore = openProject({
      root: makeTempDir("atelier-wf-f1-flex-"),
      workflows: { flex: anyWf },
      actor: "dev:a",
    })

    for (const [idx, badPayload] of [
      [1, undefined, 2],
      { nested: undefined },
      new Date("2026-12-14T00:00:00Z"),
      new Map([["k", 1]]),
      new Set([1, 2]),
      10n,
    ].entries()) {
      const id = `flex-bad-${idx}`
      const err = expectRefusal(() =>
        flexStore.create("flex", { id, data: { title: "Bad", payload: badPayload } }),
      )
      expect(err.failedConditions[0]?.kind).toBe("schema")
      expect(existsSync(flexStore.itemDir(id))).toBe(false)
    }

    // Existing item must stay byte-for-byte untouched when update/transition proposes an unpersistable value.
    flexStore.create("flex", { id: "flex-ok", data: { title: "Good", payload: { ok: true } } })
    const origYaml = readFileSync(flexStore.itemPath("flex-ok"), "utf8")

    expectRefusal(() => flexStore.update("flex-ok", { payload: [1, undefined] }))
    expect(readFileSync(flexStore.itemPath("flex-ok"), "utf8")).toBe(origYaml)

    expectRefusal(() =>
      flexStore.transition("flex-ok", anyWf.states.done, { payload: new Date("2026-12-14T00:00:00Z") }),
    )
    expect(readFileSync(flexStore.itemPath("flex-ok"), "utf8")).toBe(origYaml)

    // 3. Required key with UndefinedOr fails round-trip before writing.
    const undefModel = defineModel({
      id: "undef",
      description: "Uses UndefinedOr required field.",
      schema: S.Struct({ title: NonBlankString, note: S.UndefinedOr(S.String) }),
      states: { open: { description: "Open." } },
    })
    const undefWf = undefModel.workflow({ initial: undefModel.states.open, transitions: [] })
    const undefStore = openProject({
      root: makeTempDir("atelier-wf-f1-undef-"),
      workflows: { undef: undefWf },
      actor: "dev:a",
    })
    expectRefusal(() =>
      undefStore.create("undef", { id: "undef-1", data: { title: "X", note: undefined } }),
    )
    expect(existsSync(undefStore.itemDir("undef-1"))).toBe(false)

    // 4. Lossy custom codec: truncates decimals on encode, so 1.5 does not round-trip while 2 does.
    const LossyInt = S.String.pipe(
      S.decodeTo(
        S.Number,
        SchemaTransformation.transform({
          decode: (s: string) => Number(s),
          encode: (n: number) => String(Math.floor(n)),
        }),
      ),
    )
    const lossyModel = defineModel({
      id: "lossy",
      description: "Lossy custom codec.",
      schema: S.Struct({ n: LossyInt }),
      states: { open: { description: "Open." } },
    })
    const lossyWf = lossyModel.workflow({ initial: lossyModel.states.open, transitions: [] })
    const lossyStore = openProject({
      root: makeTempDir("atelier-wf-f1-lossy-"),
      workflows: { lossy: lossyWf },
      actor: "dev:a",
    })
    expectRefusal(() => lossyStore.create("lossy", { id: "lossy-bad", data: { n: 1.5 } }))
    expect(existsSync(lossyStore.itemDir("lossy-bad"))).toBe(false)

    const okLossy = lossyStore.create("lossy", { id: "lossy-ok", data: { n: 2 } })
    expect(okLossy.data.n).toBe(2)
    expect(lossyStore.read(lossyWf, "lossy-ok")?.data.n).toBe(2)
  })
})

// ---------------------------------------------------------------------------
// Finding 2: Single-item mutation boundary across item.yaml and body.md
// ---------------------------------------------------------------------------

describe("Finding 2: failed prose replacement, removal, or pre-publish write leaves item unchanged", () => {
  function makeProseStore() {
    const root = makeTempDir("atelier-wf-f2-")
    const model = defineModel({
      id: "task",
      description: "Simple prose workflow.",
      schema: S.Struct({ title: NonBlankString }),
      states: {
        open: { description: "Open." },
        done: { description: "Done.", complete: true },
      },
    })
    const wf = model.workflow({
      initial: model.states.open,
      transitions: [{ from: model.states.open, to: model.states.done }],
    })
    const store = openProject({ root, workflows: { task: wf }, actor: "dev:alice" })
    // Prior successful item that must remain durable across any later failure.
    store.create("task", { id: "prior-1", data: { title: "Already committed" }, body: "Prior prose." })
    store.create("task", { id: "target-1", data: { title: "Before" }, body: "Original prose." })
    return { root, wf, store }
  }

  function assertUnchanged(
    store: ReturnType<typeof makeProseStore>["store"],
    origYaml: string,
    origBody: string | null,
    origPriorYaml: string,
  ) {
    expect(readFileSync(store.itemPath("target-1"), "utf8")).toBe(origYaml)
    if (origBody === null) {
      expect(existsSync(store.bodyPath("target-1"))).toBe(false)
    } else {
      expect(readFileSync(store.bodyPath("target-1"), "utf8")).toBe(origBody)
    }
    // No leftover .tmp files in the item directory.
    const entries = readdirSync(store.itemDir("target-1"))
    expect(entries.some((e) => e.endsWith(".tmp"))).toBe(false)
    // Earlier successful call was NOT rolled back.
    expect(readFileSync(store.itemPath("prior-1"), "utf8")).toBe(origPriorYaml)
  }

  test("transition and update preserve YAML, history, and body when body.md rename fails", () => {
    const { wf, store } = makeProseStore()
    const origYaml = readFileSync(store.itemPath("target-1"), "utf8")
    const origBody = readFileSync(store.bodyPath("target-1"), "utf8")
    const origPriorYaml = readFileSync(store.itemPath("prior-1"), "utf8")

    const origRename = fs.renameSync
    const spy = spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (String(to).endsWith("body.md")) {
        throw new Error("EIO: injected body.md rename failure")
      }
      return origRename(from, to)
    })

    try {
      expect(() =>
        store.transition("target-1", wf.states.done, { title: "After" }, { body: "Replacement prose." }),
      ).toThrow("injected body.md rename failure")
      assertUnchanged(store, origYaml, origBody, origPriorYaml)

      expect(() =>
        store.update("target-1", { title: "Updated" }, { body: "Replacement prose." }),
      ).toThrow("injected body.md rename failure")
      assertUnchanged(store, origYaml, origBody, origPriorYaml)
    } finally {
      spy.mockRestore()
    }

    const fresh = store.read(wf, "target-1")
    expect(fresh?.status).toBe("open")
    expect(fresh?.data.title).toBe("Before")
    expect(fresh?.body).toBe("Original prose.\n")
    expect(fresh?.history).toHaveLength(1)
  })

  test("transition and update preserve YAML, history, and body when staging fails before publishing either file", () => {
    const { wf, store } = makeProseStore()
    const origYaml = readFileSync(store.itemPath("target-1"), "utf8")
    const origBody = readFileSync(store.bodyPath("target-1"), "utf8")
    const origPriorYaml = readFileSync(store.itemPath("prior-1"), "utf8")

    const origWrite = fs.writeFileSync
    const spy = spyOn(fs, "writeFileSync").mockImplementation(((file: any, data: any, opts: any) => {
      if (String(file).includes(".body.md.")) {
        throw new Error("ENOSPC: injected body temp write failure")
      }
      return origWrite(file, data, opts)
    }) as typeof fs.writeFileSync)

    try {
      expect(() =>
        store.transition("target-1", wf.states.done, { title: "After" }, { body: "New prose." }),
      ).toThrow("injected body temp write failure")
      assertUnchanged(store, origYaml, origBody, origPriorYaml)

      expect(() =>
        store.update("target-1", { title: "Updated" }, { body: "New prose." }),
      ).toThrow("injected body temp write failure")
      assertUnchanged(store, origYaml, origBody, origPriorYaml)
    } finally {
      spy.mockRestore()
    }
  })

  test("transition and update restore original body.md when item.yaml rename fails after prose replacement", () => {
    const { wf, store } = makeProseStore()
    const origYaml = readFileSync(store.itemPath("target-1"), "utf8")
    const origBody = readFileSync(store.bodyPath("target-1"), "utf8")
    const origPriorYaml = readFileSync(store.itemPath("prior-1"), "utf8")

    const origRename = fs.renameSync
    const spy = spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (String(to).endsWith("item.yaml")) {
        throw new Error("EIO: injected item.yaml rename failure")
      }
      return origRename(from, to)
    })

    try {
      expect(() =>
        store.transition("target-1", wf.states.done, { title: "After" }, { body: "Replacement prose." }),
      ).toThrow("injected item.yaml rename failure")
      assertUnchanged(store, origYaml, origBody, origPriorYaml)

      expect(() =>
        store.update("target-1", { title: "Updated" }, { body: "Replacement prose." }),
      ).toThrow("injected item.yaml rename failure")
      assertUnchanged(store, origYaml, origBody, origPriorYaml)
    } finally {
      spy.mockRestore()
    }
  })

  test("transition and update preserve YAML, history, and body when prose removal fails on unlink or item.yaml rename", () => {
    const { wf, store } = makeProseStore()
    const origYaml = readFileSync(store.itemPath("target-1"), "utf8")
    const origBody = readFileSync(store.bodyPath("target-1"), "utf8")
    const origPriorYaml = readFileSync(store.itemPath("prior-1"), "utf8")

    // 1. unlinkSync fails on body.md before item.yaml is touched.
    const origUnlink = fs.unlinkSync
    const unlinkSpy = spyOn(fs, "unlinkSync").mockImplementation((target) => {
      if (String(target).endsWith("body.md")) {
        throw new Error("EPERM: injected body.md unlink failure")
      }
      return origUnlink(target)
    })
    try {
      expect(() =>
        store.transition("target-1", wf.states.done, { title: "After" }, { body: "" }),
      ).toThrow("injected body.md unlink failure")
      assertUnchanged(store, origYaml, origBody, origPriorYaml)

      expect(() => store.update("target-1", { title: "Updated" }, { body: "" })).toThrow(
        "injected body.md unlink failure",
      )
      assertUnchanged(store, origYaml, origBody, origPriorYaml)
    } finally {
      unlinkSpy.mockRestore()
    }

    // 2. body.md is unlinked, then item.yaml rename fails -> body.md is restored!
    const origRename = fs.renameSync
    const renameSpy = spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (String(to).endsWith("item.yaml")) {
        throw new Error("EIO: injected item.yaml rename failure after unlink")
      }
      return origRename(from, to)
    })
    try {
      expect(() =>
        store.transition("target-1", wf.states.done, { title: "After" }, { body: "" }),
      ).toThrow("injected item.yaml rename failure after unlink")
      assertUnchanged(store, origYaml, origBody, origPriorYaml)

      expect(() => store.update("target-1", { title: "Updated" }, { body: "" })).toThrow(
        "injected item.yaml rename failure after unlink",
      )
      assertUnchanged(store, origYaml, origBody, origPriorYaml)
    } finally {
      renameSpy.mockRestore()
    }
  })

  test("adding prose to a bodyless item removes newly published body.md if item.yaml rename fails", () => {
    const { wf, store } = makeProseStore()
    store.create("task", { id: "nobody-1", data: { title: "No body yet" } })
    const origYaml = readFileSync(store.itemPath("nobody-1"), "utf8")
    expect(existsSync(store.bodyPath("nobody-1"))).toBe(false)

    const origRename = fs.renameSync
    const renameSpy = spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (String(to).endsWith("item.yaml")) {
        throw new Error("EIO: injected item.yaml rename failure on new body")
      }
      return origRename(from, to)
    })
    try {
      expect(() =>
        store.transition("nobody-1", wf.states.done, { title: "After" }, { body: "Brand new prose." }),
      ).toThrow("injected item.yaml rename failure on new body")
    } finally {
      renameSpy.mockRestore()
    }

    expect(readFileSync(store.itemPath("nobody-1"), "utf8")).toBe(origYaml)
    expect(existsSync(store.bodyPath("nobody-1"))).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Finding 3: Ancestor directory symlink checks on open, read, and write
// ---------------------------------------------------------------------------

describe("Finding 3: ancestor directory symlinks above workDir are rejected on open, read, and write", () => {
  const simpleModel = defineModel({
    id: "task",
    description: "Path safety workflow.",
    schema: S.Struct({ title: NonBlankString }),
    states: { open: { description: "Open." } },
  })
  const simpleWf = simpleModel.workflow({ initial: simpleModel.states.open, transitions: [] })

  test("rejects intermediate symlink .atelier even when work/ does not exist yet", () => {
    const root = makeTempDir("atelier-wf-f3-root-")
    const external = makeTempDir("atelier-wf-f3-ext-")
    symlinkSync(external, join(root, ".atelier"))

    expect(() => openProject({ root, workflows: { task: simpleWf }, actor: "dev:a" })).toThrow(
      /symbolic link/i,
    )
    expect(readdirSync(external)).toEqual([])
  })

  test("rejects nested intermediate symlink and broken symlink ancestors", () => {
    const root = makeTempDir("atelier-wf-f3-nested-")
    const external = makeTempDir("atelier-wf-f3-nested-ext-")
    symlinkSync(external, join(root, "a"))

    expect(() =>
      openProject({ root, workDir: "a/b/c", workflows: { task: simpleWf }, actor: "dev:a" }),
    ).toThrow(/symbolic link/i)

    const brokenRoot = makeTempDir("atelier-wf-f3-broken-")
    symlinkSync(join(external, "does-not-exist"), join(brokenRoot, ".atelier"))
    expect(() =>
      openProject({ root: brokenRoot, workflows: { task: simpleWf }, actor: "dev:a" }),
    ).toThrow(/symbolic link/i)
  })

  test("rejects ancestor or workDir symlinks introduced after openProject on reads and writes", () => {
    const root = makeTempDir("atelier-wf-f3-late-")
    const external = makeTempDir("atelier-wf-f3-late-ext-")

    // Populate external with a real item so reads would succeed if the check were bypassed.
    const extStore = openProject({
      root: external,
      workDir: "work",
      workflows: { task: simpleWf },
      actor: "dev:ext",
    })
    extStore.create("task", { id: "escaped-1", data: { title: "Outside root" } })

    // Open store while .atelier does not exist yet.
    const store = openProject({ root, workflows: { task: simpleWf }, actor: "dev:a" })

    // Now plant .atelier -> external symlink before any read or write.
    symlinkSync(external, join(root, ".atelier"))

    expect(() => store.list()).toThrow(/symbolic link/i)
    expect(() => store.view()).toThrow(/symbolic link/i)
    expectRefusal(() => store.get("escaped-1"))
    expectRefusal(() => store.inspect("escaped-1"))
    expectRefusal(() => store.create("task", { id: "escaped-2", data: { title: "Nope" } }))
    expectRefusal(() => store.create("task", { data: { title: "Auto ID nope" } }))
    expect(() => store.itemDir("escaped-1")).toThrow(/symbolic link/i)
    expect(() => store.resolveFile("escaped-1", "notes.md")).toThrow(/symbolic link/i)
    expect(existsSync(join(external, "work", "escaped-2"))).toBe(false)
  })

  test("rejects final workDir symlink and item-level symlinks", () => {
    const root = makeTempDir("atelier-wf-f3-final-")
    const external = makeTempDir("atelier-wf-f3-final-ext-")
    mkdirSync(join(root, ".atelier"), { recursive: true })
    symlinkSync(external, join(root, ".atelier", "work"))

    expect(() => openProject({ root, workflows: { task: simpleWf }, actor: "dev:a" })).toThrow(
      /symbolic link/i,
    )

    // Item-level file symlink (body.md)
    const cleanRoot = makeTempDir("atelier-wf-f3-item-")
    const store = openProject({ root: cleanRoot, workflows: { task: simpleWf }, actor: "dev:a" })
    store.create("task", { id: "ok-1", data: { title: "Clean" } })
    const secret = join(external, "secret.txt")
    writeFileSync(secret, "secret\n")
    symlinkSync(secret, store.bodyPath("ok-1"))

    expect(() => store.get("ok-1")).toThrow(/symbolic link/i)
    expect(() => store.update("ok-1", { title: "Changed" }, { body: "Overwrite" })).toThrow(
      /symbolic link/i,
    )
    expect(readFileSync(secret, "utf8")).toBe("secret\n")
  })
})

// ---------------------------------------------------------------------------
// Finding 4: Own-key lookups for workflows and states (constructor, toString)
// ---------------------------------------------------------------------------

describe("Finding 4: removing occupied inherited-property states and unknown inherited workflow names", () => {
  test("removing an occupied constructor state stays diagnosable, keeps healthy items accessible, and recovers after repair", () => {
    const root = makeTempDir("atelier-wf-f4-")

    const v1Model = defineModel({
      id: "task",
      description: "V1 with a legal constructor state.",
      schema: S.Struct({ title: NonBlankString }),
      states: {
        open: { description: "Open." },
        constructor: { description: "State literally named constructor." },
      },
    })
    const v1Wf = v1Model.workflow({
      initial: v1Model.states.open,
      transitions: [{ from: v1Model.states.open, to: v1Model.states.constructor }],
    })

    const v1Store = openProject({ root, workflows: { task: v1Wf }, actor: "dev:a" })
    v1Store.create("task", {
      id: "item-ctor",
      status: v1Wf.states.constructor,
      data: { title: "In constructor state" },
      body: "Original constructor prose.",
    })
    v1Store.create("task", {
      id: "item-open",
      data: { title: "Healthy open item" },
    })

    // V2 removes the `constructor` state.
    const v2Model = defineModel({
      id: "task",
      description: "V2 without constructor state.",
      schema: S.Struct({ title: NonBlankString }),
      states: { open: { description: "Open." } },
    })
    const v2Wf = v2Model.workflow({ initial: v2Model.states.open, transitions: [] })
    const v2Store = openProject({ root, workflows: { task: v2Wf }, actor: "dev:a" })

    // Diagnosis of obsolete item reports unknown_state with preserved raw data (no TypeError).
    const ctorInspect = v2Store.inspect("item-ctor")
    expect(ctorInspect?.valid).toBe(false)
    if (ctorInspect && !ctorInspect.valid) {
      expect(ctorInspect.problems[0]?.kind).toBe("unknown_state")
      expect(ctorInspect.problems[0]?.occupiedState).toBe("constructor")
      expect(ctorInspect.problems[0]?.knownStates).toEqual(["open"])
      expect(ctorInspect.raw.status).toBe("constructor")
      expect(ctorInspect.raw.data).toEqual({ title: "In constructor state" })
      expect(ctorInspect.raw.body).toBe("Original constructor prose.\n")
    }

    // Unrelated valid open item stays readable, inspectable, and writable!
    const v2Tasks = v2Store.for(v2Wf)
    expect(v2Store.read(v2Wf, "item-open")?.data.title).toBe("Healthy open item")
    expect(v2Store.list(v2Wf).map((i) => i.id)).toEqual(["item-open"])
    expect(v2Tasks.update("item-open", { title: "Still works" }).data.title).toBe("Still works")

    // Unknown workflow named `constructor` or `toString` is also diagnosed cleanly.
    const badWfDir = join(v2Store.workDir, "item-badwf")
    mkdirSync(badWfDir, { recursive: true })
    writeFileSync(
      join(badWfDir, "item.yaml"),
      [
        "schema: atelier.work",
        "schema_version: 1",
        "id: item-badwf",
        "type: constructor",
        "status: open",
        "created_at: 2026-12-14T00:00:00.000Z",
        "updated_at: 2026-12-14T00:00:00.000Z",
        "created_by: dev:a",
        "updated_by: dev:a",
        "data:",
        "  title: Bad workflow",
        "history:",
        "  - at: 2026-12-14T00:00:00.000Z",
        "    by: dev:a",
        "    action: create",
        "    to: open",
        "",
      ].join("\n"),
    )
    const badWfInspect = v2Store.inspect("item-badwf")
    expect(badWfInspect?.valid).toBe(false)
    if (badWfInspect && !badWfInspect.valid) {
      expect(badWfInspect.problems[0]?.kind).toBe("unknown_workflow")
    }
    expect(v2Store.read(v2Wf, "item-open")?.data.title).toBe("Still works")

    // Direct lookup of inherited workflow names is refused cleanly.
    expectRefusal(() =>
      v2Store.create("constructor" as unknown as "task", { data: { title: "Nope" } }),
    )
    expect(() => v2Store.collection("toString" as unknown as "task")).toThrow(/Unknown workflow type/)

    // Manual recovery of item-ctor restores normal reads and writes.
    const fixedYaml = readFileSync(v2Store.itemPath("item-ctor"), "utf8").replace(
      "status: constructor",
      "status: open",
    )
    writeFileSync(v2Store.itemPath("item-ctor"), fixedYaml)
    const recovered = v2Store.inspect("item-ctor")
    expect(recovered?.valid).toBe(true)
    expect(v2Tasks.update("item-ctor", { title: "Recovered" }).data.title).toBe("Recovered")
  })
})

// ---------------------------------------------------------------------------
// Finding 5: Extended state invariants preserve base State reference validity
// ---------------------------------------------------------------------------

describe("Finding 5: extending state invariants keeps base state references valid while enforcing extension policy", () => {
  test("base state references work for transition, explicit create status, and store.for(base) while enforcing extended invariants and rejecting foreign states", () => {
    const root = makeTempDir("atelier-wf-f5-")
    const Data = S.Struct({
      title: NonBlankString,
      approved: S.Boolean,
    })

    const baseModel = defineModel({
      id: "task",
      description: "Base task workflow.",
      schema: Data,
      states: {
        open: { description: "Open." },
        done: { description: "Done.", complete: true },
      },
    })
    const base = baseModel.workflow({
      initial: baseModel.states.open,
      transitions: [{ from: baseModel.states.open, to: baseModel.states.done }],
    })

    const extended = extendWorkflow(base, {
      states: [
        {
          state: base.states.done,
          appendInvariants: ({ item }) => item.data.approved === true,
        },
      ],
    })

    // Foreign workflow with the exact same id ("task") and state id ("done") but different ownerToken.
    const foreignModel = defineModel({
      id: "task",
      description: "Foreign workflow sharing the same string IDs.",
      schema: Data,
      states: {
        open: { description: "Foreign open." },
        done: { description: "Foreign done.", complete: true },
      },
    })
    const foreign = foreignModel.workflow({
      initial: foreignModel.states.open,
      transitions: [{ from: foreignModel.states.open, to: foreignModel.states.done }],
    })

    const store = openProject({ root, workflows: { task: extended }, actor: "dev:a" })

    // 1. Transition using original base.states.done enforces the EXTENDED invariant!
    store.create("task", { id: "t-1", data: { title: "Needs approval", approved: false } })
    const deniedTransition = expectRefusal(() => store.transition("t-1", base.states.done))
    expect(deniedTransition.failedConditions[0]?.kind).toBe("invariant")

    const moved = store.transition("t-1", base.states.done, { approved: true })
    expect(moved.status).toBe("done")

    // 2. Explicit create status using original base.states.done enforces the EXTENDED invariant!
    const deniedCreate = expectRefusal(() =>
      store.create("task", {
        id: "t-2",
        status: base.states.done,
        data: { title: "Unapproved done", approved: false },
      }),
    )
    expect(deniedCreate.failedConditions[0]?.kind).toBe("invariant")
    expect(existsSync(store.itemDir("t-2"))).toBe(false)

    const createdDone = store.create("task", {
      id: "t-2",
      status: base.states.done,
      data: { title: "Approved done", approved: true },
    })
    expect(createdDone.status).toBe("done")

    // 3. Reusable helper scoped with store.for(base) also enforces extended policy.
    const baseCollection = store.for(base)
    baseCollection.create({ id: "t-3", data: { title: "Via base collection", approved: false } })
    expectRefusal(() => baseCollection.transition("t-3", base.states.done))
    expect(baseCollection.transition("t-3", base.states.done, { approved: true }).status).toBe("done")

    // 4. Genuinely foreign state (different ownerToken, even same string IDs) is still rejected!
    store.create("task", { id: "t-4", data: { title: "Foreign target test", approved: true } })
    const foreignTransErr = expectRefusal(() =>
      store.transition("t-4", foreign.states.done as unknown as typeof extended.states.done),
    )
    expect(foreignTransErr.failedConditions[0]?.kind).toBe("foreign_state")

    const foreignCreateErr = expectRefusal(() =>
      store.create("task", {
        id: "t-5",
        status: foreign.states.done as unknown as typeof extended.states.done,
        data: { title: "Foreign create test", approved: true },
      }),
    )
    expect(foreignCreateErr.failedConditions[0]?.kind).toBe("foreign_state")
  })
})

// ---------------------------------------------------------------------------
// Finding 6: Consistent invalid related-record semantics (bounded, no cycles)
// ---------------------------------------------------------------------------

describe("Finding 6: consistent related-item validity semantics across inspection, view, and mutations", () => {
  test("invalidating a peer causes dependent inspection, view, get, and update to agree", () => {
    const root = makeTempDir("atelier-wf-f6-peer-")
    const Data = S.Struct({
      title: NonBlankString,
      approved: S.Boolean,
      peerId: S.NullOr(NonBlankString),
    })

    const model = defineModel({
      id: "task",
      description: "Peer-dependent done invariant.",
      schema: Data,
      states: {
        open: { description: "Open." },
        done: {
          description: "Done.",
          complete: true,
          invariants: [
            ({ item, work }) =>
              item.data.peerId === null
                ? item.data.approved === true
                : work.get(item.data.peerId)?.status === "done",
          ],
        },
      },
    })
    const wf = model.workflow({
      initial: model.states.open,
      transitions: [{ from: model.states.open, to: model.states.done }],
    })

    const store = openProject({ root, workflows: { task: wf }, actor: "dev:a" })
    store.create("task", {
      id: "peer",
      status: wf.states.done,
      data: { title: "Peer", approved: true, peerId: null },
    })
    store.create("task", {
      id: "dependent",
      status: wf.states.done,
      data: { title: "Dependent", approved: true, peerId: "peer" },
    })
    store.create("task", {
      id: "grandchild",
      status: wf.states.done,
      data: { title: "Grandchild", approved: true, peerId: "dependent" },
    })

    expect(store.inspect("peer")?.valid).toBe(true)
    expect(store.inspect("dependent")?.valid).toBe(true)
    expect(store.inspect("grandchild")?.valid).toBe(true)

    // Invalidate peer on disk by flipping approved to false.
    const peerYaml = readFileSync(store.itemPath("peer"), "utf8").replace(
      "approved: true",
      "approved: false",
    )
    writeFileSync(store.itemPath("peer"), peerYaml)

    // View, inspect, get, and update all agree that peer, dependent, and grandchild are invalid!
    const view = store.view()
    expect(view.get("peer")).toBeUndefined()
    expect(view.get("dependent")).toBeUndefined()
    expect(view.get("grandchild")).toBeUndefined()

    const depInspect = store.inspect("dependent")
    expect(depInspect?.valid).toBe(false)
    if (depInspect && !depInspect.valid) {
      expect(depInspect.problems[0]?.kind).toBe("invariant_failed")
      expect(depInspect.problems[0]?.condition?.evidence.workGets).toEqual([
        { op: "get", id: "peer", found: false },
      ])
    }

    const grandInspect = store.inspect("grandchild")
    expect(grandInspect?.valid).toBe(false)
    if (grandInspect && !grandInspect.valid) {
      expect(grandInspect.problems[0]?.kind).toBe("invariant_failed")
      expect(grandInspect.problems[0]?.condition?.evidence.workGets).toEqual([
        { op: "get", id: "dependent", found: false },
      ])
    }

    expect(store.problems().map((p) => p.id)).toEqual(["dependent", "grandchild", "peer"])
    expectRefusal(() => store.get("dependent"))
    expectRefusal(() => store.update("dependent", {}))

    // Restoring peer on disk makes the whole chain valid again.
    writeFileSync(store.itemPath("peer"), peerYaml.replace("approved: false", "approved: true"))
    expect(store.inspect("peer")?.valid).toBe(true)
    expect(store.inspect("dependent")?.valid).toBe(true)
    expect(store.inspect("grandchild")?.valid).toBe(true)
    expect(store.update("dependent", {}).status).toBe("done")
  })

  test("mutual dependency cycles and non-monotonic predicates terminate deterministically without infinite loops", () => {
    const root = makeTempDir("atelier-wf-f6-cycles-")
    const CycleData = S.Struct({
      ok: S.Boolean,
      peerId: NonBlankString,
      invert: S.Boolean,
    })

    const model = defineModel({
      id: "node",
      description: "Cyclic invariant test.",
      schema: CycleData,
      states: {
        active: {
          description: "Active.",
          invariants: [
            ({ item, work }) => {
              if (!item.data.ok) return false
              const peerPresent = work.get(item.data.peerId) !== undefined
              return item.data.invert ? !peerPresent : peerPresent
            },
          ],
        },
      },
    })
    const wf = model.workflow({ initial: model.states.active, transitions: [] })
    const store = openProject({ root, workflows: { node: wf }, actor: "dev:a" })

    // Write two mutually-referencing healthy items directly to disk (positive cycle).
    const writeRaw = (id: string, ok: boolean, peerId: string, invert: boolean) => {
      const dir = join(store.workDir, id)
      mkdirSync(dir, { recursive: true })
      writeFileSync(
        join(dir, "item.yaml"),
        [
          "schema: atelier.work",
          "schema_version: 1",
          `id: ${id}`,
          "type: node",
          "status: active",
          "created_at: 2026-12-14T00:00:00.000Z",
          "updated_at: 2026-12-14T00:00:00.000Z",
          "created_by: dev:a",
          "updated_by: dev:a",
          "data:",
          `  ok: ${ok}`,
          `  peerId: ${peerId}`,
          `  invert: ${invert}`,
          "history:",
          "  - at: 2026-12-14T00:00:00.000Z",
          "    by: dev:a",
          "    action: create",
          "    to: active",
          "",
        ].join("\n"),
      )
    }

    // 1. Healthy positive cycle: both remain valid.
    writeRaw("cyc-a", true, "cyc-b", false)
    writeRaw("cyc-b", true, "cyc-a", false)
    expect(store.list().map((i) => i.id)).toEqual(["cyc-a", "cyc-b"])
    expect(store.inspect("cyc-a")?.valid).toBe(true)
    expect(store.inspect("cyc-b")?.valid).toBe(true)

    // 2. Break cyc-a locally -> both become invalid in bounded passes.
    writeRaw("cyc-a", false, "cyc-b", false)
    expect(store.list()).toEqual([])
    expect(store.inspect("cyc-a")?.valid).toBe(false)
    expect(store.inspect("cyc-b")?.valid).toBe(false)

    // 3. Antagonistic non-monotonic cycle (A requires !B, B requires !A) terminates deterministically.
    writeRaw("cyc-a", true, "cyc-b", true)
    writeRaw("cyc-b", true, "cyc-a", true)
    expect(store.list()).toEqual([])
    expect(store.problems().map((p) => p.id)).toEqual(["cyc-a", "cyc-b"])
  })
})

// ---------------------------------------------------------------------------
// Finding 7: Named Effect schemas (identifier annotation / $ref definitions)
// ---------------------------------------------------------------------------

describe("Finding 7: named Effect schemas preserve fields, required flags, and descriptions in inspection", () => {
  test("inspectWorkflow resolves named base, refined state, and nested field schemas", () => {
    const CheckSub = S.Struct({
      name: NonBlankString.annotate({ description: "Check name." }),
      passed: S.Boolean.annotate({ description: "Check outcome." }),
    }).annotate({ identifier: "CheckSub", description: "Recorded verification check." })

    const TaskData = S.Struct({
      title: NonBlankString.annotate({ description: "Short task title." }),
      summary: S.NullOr(NonBlankString).annotate({ description: "Optional summary." }),
      check: CheckSub,
      optionalCheck: S.NullOr(CheckSub),
    }).annotate({ identifier: "TaskData" })

    const DoneTaskData = S.Struct({
      ...TaskData.fields,
      summary: NonBlankString.annotate({ description: "Required completion summary." }),
    }).annotate({ identifier: "DoneTaskData" })

    const model = defineModel({
      id: "named",
      description: "Workflow with named schemas.",
      schema: TaskData,
      states: {
        open: { description: "Open." },
        done: { description: "Done.", complete: true, schema: DoneTaskData },
      },
    })
    const wf = model.workflow({
      initial: model.states.open,
      transitions: [{ from: model.states.open, to: model.states.done }],
    })

    const info = inspectWorkflow(wf)
    expect(info.schemaFields.map((f) => f.name)).toEqual([
      "title",
      "summary",
      "check",
      "optionalCheck",
    ])
    const titleField = info.schemaFields.find((f) => f.name === "title")
    expect(titleField?.required).toBe(true)
    expect(titleField?.description).toBe("Short task title.")

    const checkField = info.schemaFields.find((f) => f.name === "check")
    expect(checkField?.required).toBe(true)
    expect(checkField?.description).toBe("Recorded verification check.")
    expect(checkField?.schema.type).toBe("object")

    const optCheckField = info.schemaFields.find((f) => f.name === "optionalCheck")
    expect(optCheckField?.description).toBe("Recorded verification check.")

    const doneState = info.states.find((s) => s.id === "done")
    expect(doneState?.hasRefinedSchema).toBe(true)
    expect(doneState?.refinedSchemaFields?.map((f) => f.name)).toEqual([
      "title",
      "summary",
      "check",
      "optionalCheck",
    ])
    expect(doneState?.refinedSchemaFields?.find((f) => f.name === "summary")?.description).toBe(
      "Required completion summary.",
    )
  })
})
