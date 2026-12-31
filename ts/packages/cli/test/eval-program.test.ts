// End-to-end CLI test for the opt-in `program` workflow exported from
// `@atelier/workflows`, driven through the real `atelier eval` command in an
// isolated Git repository using `ts/examples/program/atelier.ts`.
import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Fixture, projectText } from "../../core/test/fixture.ts"

const cliEntry = join(import.meta.dir, "../src/main.ts")
const programExamplePath = join(import.meta.dir, "../../../examples/program/atelier.ts")

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

function spawnCli(
  dir: string,
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>> = { T3CODE_THREAD_ID: "session:alpha" },
) {
  const r = Bun.spawnSync([process.execPath, cliEntry, ...args, "--repo", dir], {
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  })
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() }
}

function makeProgramFixture(): Fixture {
  const f = new Fixture()
  fixtures.push(f)
  // The example declares workflows alone; the default export makes the same file the project the other commands read.
  writeFileSync(join(f.dir, "atelier.ts"), `${projectText()}\n${readFileSync(programExamplePath, "utf8")}`, "utf8")
  f.git("add", "atelier.ts")
  f.git("commit", "-m", "Add opt-in program workflow atelier.ts")
  f.git("update-ref", "refs/remotes/origin/master", "HEAD")
  const trusted = spawnCli(f.dir, ["trust"])
  expect(trusted.code).toBe(0)
  return f
}

describe("atelier eval with exported @atelier/workflows program workflow", () => {
  test("creates, links inquiry items, pauses, resumes across sessions, refuses invalid transitions, and leaves v3 untouched", () => {
    const f = makeProgramFixture()

    // Session 1: create program with charter, evolving understanding, and cross-repo mission ref.
    const createRes = spawnCli(
      f.dir,
      [
        "eval",
        `store.create("program", {
          id: "prog-search",
          data: newProgram("Cross-repo search indexing", {
            direction: "Explore incremental symbol indexing across repositories",
            currentFocus: "Measure cold-start latency on two repositories",
            missions: [{ repo: "org/index-service", id: "idx-104", note: "Related storage spike" }]
          }),
          body: formatProgramBody({
            charter: "Understand indexing latency and memory bounds without authorizing implementation work.",
            understanding: "Initial assumption: per-repo incremental updates stay under 2s."
          })
        })`,
        "--json",
      ],
      { T3CODE_THREAD_ID: "session:one" },
    )
    expect(createRes.code).toBe(0)
    const createdJson = JSON.parse(createRes.out)
    expect(createdJson.ok).toBe(true)
    expect(createdJson.result.id).toBe("prog-search")
    expect(createdJson.result.status).toBe("active")
    expect(createdJson.result.data.missions).toEqual([
      { repo: "org/index-service", id: "idx-104", note: "Related storage spike" },
    ])

    // Verify files exist in `.atelier/work/` and NOT in v3 `.atelier/missions/`.
    expect(existsSync(join(f.dir, ".atelier/work/prog-search/item.yaml"))).toBe(true)
    expect(existsSync(join(f.dir, ".atelier/work/prog-search/body.md"))).toBe(true)
    expect(existsSync(join(f.dir, ".atelier/missions/prog-search"))).toBe(false)

    // Record linked question, experiment, and decision, then pause.
    const linkAndPause = spawnCli(
      f.dir,
      [
        "eval",
        `
          const q = store.create("question", {
            id: "q-latency",
            data: newProgramQuestion("prog-search", "Does cold-start indexing stay under 2s?")
          });
          const e = store.create("experiment", {
            id: "exp-bench",
            data: newProgramExperiment(
              "prog-search",
              "Benchmark incremental parser",
              "Incremental parser stays under 2s median",
              { questionId: q.id }
            )
          });
          startProgramExperiment(store, e.id);
          completeProgramExperiment(store, e.id, "Median 1.4s across sample repos", ["bench: p50=1.4s"]);
          answerProgramQuestion(store, q.id, "Yes — 1.4s median", { evidence: [e.id] });
          const d = store.create("decision", {
            id: "dec-parser",
            data: newProgramDecision("prog-search", "Adopt incremental parser cache", {
              questionId: q.id,
              experimentIds: [e.id]
            })
          });
          recordProgramDecision(store, d.id, "Use incremental parser cache in future mission scoping");
          pauseProgram(store, "prog-search", "Waiting on memory profile from large repo")
        `,
        "--json",
      ],
      { T3CODE_THREAD_ID: "session:one" },
    )
    expect(linkAndPause.code).toBe(0)
    expect(JSON.parse(linkAndPause.out).result.status).toBe("paused")

    // Session 2: read persisted snapshot and resume in a fresh process.
    const snapRes = spawnCli(
      f.dir,
      ["eval", "prog-search", "programSnapshot(store, itemId)", "--json"],
      { T3CODE_THREAD_ID: "session:two" },
    )
    expect(snapRes.code).toBe(0)
    const snap = JSON.parse(snapRes.out).result
    expect(snap.program.status).toBe("paused")
    expect(snap.program.data.rationale).toBe("Waiting on memory profile from large repo")
    expect(snap.questions.map((q: any) => `${q.id}:${q.status}`)).toEqual(["q-latency:answered"])
    expect(snap.experiments.map((e: any) => `${e.id}:${e.status}`)).toEqual(["exp-bench:completed"])
    expect(snap.decisions.map((d: any) => `${d.id}:${d.status}`)).toEqual(["dec-parser:decided"])

    const resumeRes = spawnCli(
      f.dir,
      [
        "eval",
        "prog-search",
        `resumeProgram(store, itemId, {
          rationale: "Memory profile arrived",
          currentFocus: "Check cross-repo cache invalidation",
          body: formatProgramBody({
            charter: "Understand indexing latency and memory bounds without authorizing implementation work.",
            understanding: "Cold-start latency is 1.4s median; cross-repo invalidation is the remaining open question."
          })
        })`,
        "--json",
      ],
      { T3CODE_THREAD_ID: "session:two" },
    )
    expect(resumeRes.code).toBe(0)
    const resumed = JSON.parse(resumeRes.out).result
    expect(resumed.status).toBe("active")
    expect(resumed.data.currentFocus).toBe("Check cross-repo cache invalidation")
    expect(resumed.body).toContain("cross-repo invalidation")

    // Invalid transition: concluding without an outcome exits 1 and preserves disk state.
    const yamlBeforeRefusal = readFileSync(
      join(f.dir, ".atelier/work/prog-search/item.yaml"),
      "utf8",
    )
    const badConclude = spawnCli(
      f.dir,
      ["eval", "prog-search", "store.transition(itemId, program.states.concluded)", "--json"],
      { T3CODE_THREAD_ID: "session:two" },
    )
    expect(badConclude.code).toBe(1)
    const badConcludeJson = JSON.parse(badConclude.out)
    expect(badConcludeJson.ok).toBe(false)
    expect(badConcludeJson.kind).toBe("refusal")
    expect(
      badConcludeJson.refusal.failedConditions.some((c: any) => c.kind === "state_schema"),
    ).toBe(true)
    expect(
      readFileSync(join(f.dir, ".atelier/work/prog-search/item.yaml"), "utf8"),
    ).toBe(yamlBeforeRefusal)

    // Conclude with a required outcome.
    const concludeRes = spawnCli(
      f.dir,
      [
        "eval",
        "prog-search",
        `concludeProgram(store, itemId, "Ready to plan an implementation mission in org/index-service", {
          rationale: "Latency and invalidation questions resolved"
        })`,
        "--json",
      ],
      { T3CODE_THREAD_ID: "session:two" },
    )
    expect(concludeRes.code).toBe(0)
    expect(JSON.parse(concludeRes.out).result.status).toBe("concluded")

    // Invalid transition: resuming a terminal concluded program exits 1.
    const badResume = spawnCli(
      f.dir,
      ["eval", "prog-search", 'resumeProgram(store, itemId, { rationale: "Reopen" })', "--json"],
      { T3CODE_THREAD_ID: "session:three" },
    )
    expect(badResume.code).toBe(1)
    const badResumeJson = JSON.parse(badResume.out)
    expect(badResumeJson.kind).toBe("refusal")
    expect(
      badResumeJson.refusal.failedConditions.some((c: any) => c.kind === "no_matching_transition"),
    ).toBe(true)

    // A new session must see a broken experiment instead of a plausible empty list.
    const path = join(f.dir, ".atelier/work/exp-bench/item.yaml")
    writeFileSync(path, readFileSync(path, "utf8").replace(/^  outcome: .+$/m, "  outcome: null"))
    const invalid = spawnCli(f.dir, ["eval", "prog-search", "programSnapshot(store, itemId)", "--json"])
    expect(invalid.code).toBe(1)
    expect(JSON.parse(invalid.out).refusal.itemId).toBe("exp-bench")

    // The commands that track work read the same file, and stay unaffected by `.atelier/work/` and its workflows.
    const statusRes = spawnCli(f.dir, ["status", "--json"])
    expect(statusRes.code).toBe(0)
    const statusJson = JSON.parse(statusRes.out)
    expect(statusJson.open ?? []).toEqual([])
    const checkRes = spawnCli(f.dir, ["check"])
    expect(checkRes.code).toBe(0)
  })

  test("works with a minimal two-line atelier.ts exporting only { program } via api helpers", () => {
    const f = new Fixture()
    fixtures.push(f)
    writeFileSync(
      join(f.dir, "atelier.ts"),
      `import { program } from "@atelier/workflows"\nexport const workflows = { program }\n`,
      "utf8",
    )
    f.git("add", "atelier.ts")
    f.git("commit", "-m", "Minimal program-only atelier.ts")
    f.git("update-ref", "refs/remotes/origin/master", "HEAD")
    expect(spawnCli(f.dir, ["trust"]).code).toBe(0)

    const createRes = spawnCli(f.dir, [
      "eval",
      `store.create("program", {
        id: "prog-min",
        data: api.newProgram("Minimal opt-in program", { direction: "Explore standalone program usage" })
      })`,
      "--json",
    ])
    expect(createRes.code).toBe(0)
    expect(JSON.parse(createRes.out).result.status).toBe("active")

    const pauseRes = spawnCli(f.dir, [
      "eval",
      "prog-min",
      'api.pauseProgram(store, itemId, "Pausing until next session")',
      "--json",
    ])
    expect(pauseRes.code).toBe(0)
    expect(JSON.parse(pauseRes.out).result.status).toBe("paused")

    const resumeRes = spawnCli(f.dir, [
      "eval",
      "prog-min",
      'api.resumeProgram(store, itemId, { rationale: "Back for session 2", currentFocus: "Next step" })',
      "--json",
    ])
    expect(resumeRes.code).toBe(0)
    const resumed = JSON.parse(resumeRes.out).result
    expect(resumed.status).toBe("active")
    expect(resumed.data.currentFocus).toBe("Next step")
  })
})
