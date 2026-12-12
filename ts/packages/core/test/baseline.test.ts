// The reader against the Rust `atelier` on one synthetic repository that holds
// every case the reader distinguishes. The Rust tool is no longer built here
// (atelier-zsqd), so by default the comparison reads its answers on this
// fixture as CI recorded them from the last tree that built it
// (ts/parity/fixture-baseline.json, through scripts/rust-baseline.ts). Set
// ATELIER_BASELINE to a Rust `atelier` binary to compare with it live
// instead. ts/parity/README.md says how the record was made.
import { afterAll, expect, test } from "bun:test"
import { join } from "node:path"
import { contradictions, parity } from "../../../scripts/parity.ts"
import { Effect } from "effect"
import { type Entry, Work, openRepository } from "../src/index.ts"
import { Fixture, itemText } from "./fixture.ts"

const baseline = process.env.ATELIER_BASELINE ?? join(import.meta.dir, "../../../scripts/rust-baseline.ts")
const IMPL = "impl-thread"
const LEAD = "lead-thread"
const ticked = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\nIt works.\n"
const fix = "## Finding 1: Needs a test\n\nRecommendation: fix now\n\nAdd one.\n"

let f: Fixture | undefined
afterAll(() => f?.dispose())

test("the reader agrees with the baseline binary, or its record, on every fixture case", async () => {
  f = Fixture.withOrigin()
  f.mission("t-stopped", { status: "dropped" })
    .mission("t-old", { status: "draft" })
    .mission("t-led", { lead: LEAD })
    .item("t-open", { priority: "high" })
    .item("t-blocked", { blocked_by: ["t-open"] })
    .item("t-orphan", { blocked_by: ["t-gone"] })
    .item("t-human", { labels: ["needs-human"] })
    .item("t-inactive", { mission: "t-stopped" })
    .item("t-drafty", { mission: "t-old" })
    .item("t-nomission", { mission: "t-none" })
    .item("t-legacy", { status: "ready", body: "## Goal\n\nOld.\n\n## Done when\n\n- [ ] old line\n" })
    .item("t-landed", { status: "approved", implementers: [IMPL] })
    .item("t-gone2", { status: "dropped" })
    .item("t-building")
    .item("t-review", { mission: "t-led" })
    .item("t-cond", { mission: "t-led" })
    .item("t-remote")
    .item("t-nocheck")
  f.commit("Records")
  f.git("push", "-q", "origin", "master")

  f.onBranch("t-building", (x) => x.item("t-building", { status: "building", implementers: [IMPL] }))
  f.onBranch("t-gone2", (x) => x.item("t-gone2", { status: "building", implementers: [IMPL] }))
  f.onBranch("t-review", (x) => x.item("t-review", { mission: "t-led", status: "in_review", implementers: [IMPL], body: ticked }))
  f.onBranch("t-cond", (x) =>
    x
      .item("t-cond", { mission: "t-led", status: "approved", implementers: [IMPL], body: ticked + "\n### Responses\n\n- 1-abcd.1: not built: too large\n" })
      .review("t-cond", "1-abcd", { round: 1, reviewer: "rev", verdict: "conditional", body: fix }),
  )
  f.onBranch("backlog/ideas", (x) => x.item("t-new", { blocked_by: ["t-open"] }))
  // Next actions' negative cases (atelier-vl73): a building item with a Report and no checklist line,
  // and t-old's plan open on its branch while the base still has it a draft (atelier-uct9).
  f.onBranch("t-nocheck", (x) => x.item("t-nocheck", { status: "building", implementers: [IMPL], body: "## Goal\n\nDo it.\n\n## Ready for review\n\n## Report\n\nDone.\n" }))
  f.onBranch("t-old", (x) => x.mission("t-old", { status: "open" }))
  f.onBranch("t-plan", (x) => x.mission("t-plan").item("t-planned", { mission: "t-plan" }))
  // A plan dropped on its branch proposes none of its items (review 1-pw2x.6).
  f.onBranch("t-stopplan", (x) => x.mission("t-stopplan", { status: "dropped" }).item("t-phantom", { mission: "t-stopplan" }))
  // An item with no mission key is in no mission (review 1-pw2x.5).
  f.write(".atelier/items/t-nokey/item.md", itemText("t-nokey").replace("mission: null\n", "")).commit("No mission key")
  f.git("push", "-q", "origin", "master")
  f.onBranch("t-remote", (x) => x.item("t-remote", { status: "building", implementers: ["other-clone"] }))
  f.git("push", "-q", "origin", "t-remote")
  f.git("branch", "-q", "-D", "t-remote")
  f.git("fetch", "-q", "origin")

  const report = await parity(f.dir, baseline)
  console.log(
    JSON.stringify({ baseline: report.baseline, items: report.items, statuses: report.statusesCompared, blockers: report.blockersCompared, waits: report.waitsCompared }),
  )
  expect(report.differences).toEqual([])
  // Rust lists t-drafty as startable although its start refuses it: the one intended difference.
  expect(report.intended.map((x) => x.id)).toEqual(["t-drafty"])
  expect(report.nextChecked).toBeGreaterThan(report.items)
  expect(report.items).toBe(18)
  expect(report.statusesCompared).toBeGreaterThanOrEqual(3)
  // t-blocked's and t-new's open blocker and t-orphan's missing one.
  expect(report.blockersCompared).toBe(3)
  expect(report.waitsCompared).toBeGreaterThan(report.open)
})

// A control: the comparison must be able to fail. A stand-in baseline that
// lists an open item as done, a held item with another holder, a blocker
// the reader does not have, a needs-human item as startable and a label the
// reader does not read is caught.
test("the comparison reports a baseline that disagrees", async () => {
  const g = new Fixture()
  try {
    g.item("t-a").item("t-b").item("t-h", { labels: ["needs-human"] }).commit()
    g.onBranch("t-b", (x) => x.item("t-b", { status: "building", implementers: ["me"] }))
    const fake = `${g.dir}-fake-atelier`
    await Bun.write(
      fake,
      `#!/bin/sh
case "$1 $2" in
  "--version "*) echo "fake 0" ;;
  "list ") printf '  Labelled needs-human:\\n    t-b (building, medium, held by someone-else): B\\n  No label:\\n    t-h (open, medium, blocked by t-zz, which is not found, and t-a, which is in review, can start now): H\\n' ;;
  "list --done") printf '  t-a (done, medium): A\\n' ;;
  "status "*) printf 'You hold:\\n' ;;
esac
`,
    )
    Bun.spawnSync(["chmod", "+x", fake])
    const report = await parity(g.dir, fake)
    expect(report.differences).toEqual([
      't-a status: next "open", baseline "done"',
      't-a readiness: next "startable", baseline ", medium"',
      't-b holder: next "me", baseline "someone-else"',
      't-b waits on a human (label): next false, baseline true',
      't-b labels: next [], baseline ["needs-human"]',
      't-h readiness: next "needs human", baseline ", medium, blocked by t-zz, which is not found, and t-a, which is in review, can start now"',
      't-h blockers: next [], baseline ["t-a in_review","t-zz not found"]',
      't-h waits on a human: next true, baseline false',
      't-h labels: next ["needs-human"], baseline []',
      't-a next: next "start", baseline ", medium"',
      't-h next: next null, baseline ", medium, blocked by t-zz, which is not found, and t-a, which is in review, can start now"',
      'status for me: holds ["t-b"], baseline []',
    ])
  } finally {
    g.dispose()
    Bun.spawnSync(["rm", "-f", `${g.dir}-fake-atelier`])
  }
})

// A control for the comparison's own check of next actions: a model that
// recommends each negative case with nothing unmet is reported, case by case.
test("the comparison reports a recommendation the operation refuses", async () => {
  const g = new Fixture()
  try {
    g.mission("t-old", { status: "draft" }).item("t-human", { labels: ["needs-human"] }).item("t-drafty", { mission: "t-old" }).item("t-nocheck").commit()
    g.onBranch("backlog/ideas", (x) => x.item("t-new"))
    g.onBranch("t-nocheck", (x) => x.item("t-nocheck", { status: "building", implementers: [IMPL], body: "## Goal\n\nDo it.\n\n## Ready for review\n\n## Report\n\nDone.\n" }))
    const work = new Work(await Effect.runPromise(openRepository(g.dir)))
    // The sound model contradicts nothing.
    for (const i of work.items) expect(contradictions(work, i.dir.item.id, work.entry(i.dir.item.id, "reader")!).found).toEqual([])
    // A broken one that recommends every next action with nothing unmet.
    class Careless extends Work {
      override entry(id: string, caller: string): Entry | undefined {
        const e = super.entry(id, caller)
        if (!e) return e
        const action = e.status === "open" ? "start" : e.holds ? "submit" : null
        return action ? { ...e, next: { action, command: `atelier ${action} ${id}`, unmet: [] } } : e
      }
    }
    const careless = new Careless(work.view)
    const found = careless.items.flatMap((i) => contradictions(careless, i.dir.item.id, careless.entry(i.dir.item.id, "reader")!).found)
    expect(found.map((x) => x.replace(/ next .*but /, ": "))).toEqual([
      "t-drafty: its mission t-old is not agreed and open",
      "t-human: it waits on a person's decision (needs-human)",
      "t-new: it is proposed on backlog/ideas",
      "t-nocheck: its checklist has no line",
    ])
  } finally {
    g.dispose()
  }
})
