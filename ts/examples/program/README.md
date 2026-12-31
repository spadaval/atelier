# Opt-In Program Workflow Example (`@atelier/workflows` + `atelier eval`)

A minimal consumer `atelier.ts` opting into `@atelier/workflows`'s reusable
`program` workflow (`active`, `paused`, `concluded`) and its linked `question`,
`experiment`, and `decision` workflows.

A program spans sessions and repositories to explore uncertain goals without
authorizing work. Records persist in `.atelier/work/<id>/item.yaml` + `body.md`
and leave v3 `.atelier/items/` and `.atelier/missions/` untouched.

## Opt-In `atelier.ts`

Place [`atelier.ts`](atelier.ts) at a repository's root on its accepted base
branch and run `atelier trust`.

Its default export is the repository's policy, so set `slug` and `base` to the
repository's own, or add `workflows` to the `atelier.ts` it already has. If it
only needs `program` without linked inquiry records, write
`workflows: { program }` instead of `workflows: { ...programWorkflows }`.

## Create, Pause, Resume, and Conclude via `atelier eval`

### 1. Create a program with charter and initial understanding

```sh
atelier eval 'store.create("program", {
  id: "prog-search",
  data: newProgram("Cross-repo search indexing", {
    direction: "Explore whether incremental symbol indexing scales across repositories",
    currentFocus: "Measure cold-start indexing time on two sample repositories",
    missions: [{ repo: "org/index-service", id: "idx-104", note: "Related storage spike" }]
  }),
  body: formatProgramBody({
    charter: "Understand indexing latency and memory bounds before committing to a mission.",
    understanding: "Initial assumption: per-repo incremental updates stay under 2s."
  })
})' --json
```

### 2. Record a linked question, experiment, and decision

```sh
atelier eval '
  const q = store.create("question", {
    id: "q-cold-start",
    data: newProgramQuestion("prog-search", "Does cold-start indexing finish under 2s per repo?")
  });
  const e = store.create("experiment", {
    id: "exp-bench",
    data: newProgramExperiment(
      "prog-search",
      "Benchmark incremental parser",
      "Incremental parsing cuts cold-start time below 2s on medium repos",
      { questionId: q.id }
    )
  });
  startProgramExperiment(store, e.id);
  completeProgramExperiment(store, e.id, "Median cold-start measured at 1.4s", ["bench-log: p50=1.4s p95=1.9s"]);
  answerProgramQuestion(store, q.id, "Yes — median 1.4s, p95 1.9s on target repos", { evidence: [e.id] });
  const d = store.create("decision", {
    id: "dec-parser",
    data: newProgramDecision("prog-search", "Use incremental parser cache", {
      questionId: q.id,
      experimentIds: [e.id]
    })
  });
  recordProgramDecision(store, d.id, "Adopt incremental parser cache for follow-up mission planning");
' --json
```

### 3. Pause between sessions

```sh
atelier eval prog-search 'pauseProgram(store, itemId, "Waiting on memory profile from large monorepo fixture")' --json
```

### 4. Resume in a later session

Read the program together with all linked questions, experiments, and decisions,
then resume with an updated focus and understanding:

```sh
atelier eval prog-search 'programSnapshot(store, itemId)' --json

atelier eval prog-search 'resumeProgram(store, itemId, {
  rationale: "Memory profile landed; verifying cross-repo cache invalidation next",
  currentFocus: "Check cache invalidation across dependent repositories",
  body: formatProgramBody({
    charter: "Understand indexing latency and memory bounds before committing to a mission.",
    understanding: "Cold-start latency fits budget (1.4s median); cache invalidation across repos is the remaining unknown."
  })
})' --json
```

### 5. Conclude with a required outcome

```sh
atelier eval prog-search 'concludeProgram(
  store,
  itemId,
  "Ready to plan an implementation mission in org/index-service",
  { rationale: "Latency, memory, and invalidation questions are resolved with evidence" }
)' --json
```

Once `concluded`, further transitions (`concluded -> active` or
`concluded -> paused`) are refused, and concluding without a non-blank `outcome`
is refused before any file is written.
