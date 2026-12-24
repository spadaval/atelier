// `answer` (`answerQuestion`): the human's answer to an item labelled
// needs-human, written as a Decisions entry with the label removed in the
// same commit. Each refusal is asserted by its reason and checked to change
// no ref, so removing its guard makes the test fail. Every branch written is
// read by the Rust `atelier check` where ATELIER_BASELINE names one.
import { afterEach, describe, expect, test } from "bun:test"
import { answerQuestion, claim, parseDecisions, parseItem, set, waitsOnHuman } from "../src/index.ts"
import { Fixture } from "./fixture.ts"
import { checkAndDispose, ok, refused, run, work } from "./harness.ts"

const fixtures: Fixture[] = []
afterEach(() => checkAndDispose(fixtures))

const HUMAN = "human"
const RELAY = "relay-thread"
const IMPL = "impl-thread"
const AT = "2026-12-12T10:00:00.000Z"
const LEGACY = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [ ] It works.\n\n## Decisions\n\n### 2026-11-01: Which way?\n\nAnswer by human: That way.\n"

/** A base with t-q waiting on the human, t-plain not, t-done finished, and t-old with an earlier Decisions entry. */
function setup() {
  const f = new Fixture()
  fixtures.push(f)
  f.item("t-q", { title: "Decide the thing", labels: ["needs-human", "keep-me"] })
  f.item("t-plain")
  f.item("t-done", { status: "done", labels: ["needs-human"] })
  f.item("t-old", { labels: ["needs-human"], body: LEGACY })
  f.commit("Plan")
  return f
}

const path = (id: string) => `.atelier/items/${id}/item.md`
const textOn = (f: Fixture, branch: string, id: string) => f.git("show", `${branch}:${path(id)}`) + "\n"
const itemOn = (f: Fixture, branch: string, id: string) => parseItem(path(id), textOn(f, branch, id))
const decisionsOn = (f: Fixture, branch: string, id: string) => parseDecisions(path(id), itemOn(f, branch, id).body)
const options = { now: () => AT }

describe("answer", () => {
  test("records the human's answer and removes the label in one commit on a backlog branch", async () => {
    const f = setup()
    const done = await ok(f.dir, HUMAN, (s) => answerQuestion(s, "t-q", "  Do it the simple way.  ", { from: "ada" }), options)
    expect(done.written!.branch).toBe("backlog/answer-t-q")
    const item = itemOn(f, "backlog/answer-t-q", "t-q")
    expect(item.labels).toEqual(["keep-me"])
    expect(item.status).toBe("open")
    expect(decisionsOn(f, "backlog/answer-t-q", "t-q")).toEqual([{ question: "2026-12-12: Decide the thing", finding: null, answer: { by: "ada", text: "Do it the simple way." }, outcome: null }])
    expect(textOn(f, "backlog/answer-t-q", "t-q")).toContain("## Decisions\n\n### 2026-12-12: Decide the thing\n\nAnswer by ada: Do it the simple way.\n")
    // One commit, on the base's tip, changing only the item's record.
    expect(f.git("rev-parse", "backlog/answer-t-q~1")).toBe(f.git("rev-parse", "master"))
    expect(f.git("diff", "--name-only", "master", "backlog/answer-t-q")).toBe(path("t-q"))
    expect(done.said).toBe("Recorded ada's answer to t-q, and removed its needs-human label, on backlog/answer-t-q. It counts once that branch lands.")
    // The base is untouched until the branch lands, and once it lands the item no longer waits on the human.
    expect(itemOn(f, "master", "t-q").labels).toEqual(["needs-human", "keep-me"])
    expect(waitsOnHuman((await work(f.dir)).item("t-q")!.dir.item)).toBe(true)
    f.git("merge", "-q", "--ff-only", "backlog/answer-t-q")
    expect(waitsOnHuman((await work(f.dir)).item("t-q")!.dir.item)).toBe(false)
  })

  test("names the human as `human` when no name is given, and keeps an earlier Decisions entry", async () => {
    const f = setup()
    await ok(f.dir, HUMAN, (s) => answerQuestion(s, "t-old", "Yes."), options)
    expect(decisionsOn(f, "backlog/answer-t-old", "t-old").map((d) => [d.question, d.answer])).toEqual([
      ["2026-11-01: Which way?", { by: "human", text: "That way." }],
      ["2026-12-12: Item t-old", { by: "human", text: "Yes." }],
    ])
  })

  test("a thread relays the human's words under their name, or settles an easily undone question under its own", async () => {
    const f = setup()
    const g = setup()
    const own = await ok(g.dir, RELAY, (s) => answerQuestion(s, "t-q", "The simple way: it reverts."), options)
    expect(decisionsOn(g, "backlog/answer-t-q", "t-q")[0]!.answer).toEqual({ by: RELAY, text: "The simple way: it reverts." })
    expect([own.said.includes("relayed"), textOn(g, "backlog/answer-t-q", "t-q").includes("Relayed by")]).toEqual([false, false])
    const done = await ok(f.dir, RELAY, (s) => answerQuestion(s, "t-q", "Yes.", { from: "ada" }), options)
    expect(textOn(f, "backlog/answer-t-q", "t-q")).toContain("Answer by ada: Yes.\nRelayed by relay-thread\n")
    expect(decisionsOn(f, "backlog/answer-t-q", "t-q")[0]!.answer).toEqual({ by: "ada", text: "Yes." })
    expect(done.said).toContain("relayed by relay-thread")
  })

  test("refuses, writing nothing, what is not an answer to a waiting question", async () => {
    const f = setup()
    const before = f.git("for-each-ref")
    expect(await refused(f.dir, HUMAN, (s) => answerQuestion(s, "t-q", "   "))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, HUMAN, (s) => answerQuestion(s, "t-q", "one\ntwo"))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, HUMAN, (s) => answerQuestion(s, "t-q", "Yes.", { from: "ada: bob" }))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, HUMAN, (s) => answerQuestion(s, "t-q", "Yes.", { from: "ada\nbob" }))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, HUMAN, (s) => answerQuestion(s, "t-nope", "Yes."))).toEqual(["refused:not found"])
    // Each says why, as the item reads: not asked, or finished.
    const messages = async (id: string) => {
      const r = await run(f.dir, HUMAN, (s) => answerQuestion(s, id, "Yes."))
      return !r.ok && r.error.conditions!.map((c) => `${c.kind === "refused" ? c.reason : c.kind}: ${c.message}`)
    }
    expect(await messages("t-plain")).toEqual(["wrong status: t-plain is not labelled needs-human, so no question of it waits on the human"])
    expect(await messages("t-done")).toEqual(["wrong status: t-done is done, and a finished item waits on nobody"])
    expect(await refused(f.dir, HUMAN, (s) => answerQuestion(s, "t-q", "Yes.", { onto: "master" }))).toEqual(["refused:branch"])
    expect(f.git("for-each-ref")).toBe(before)
  })

  test("refuses a second answer on a branch where the question is answered already", async () => {
    const f = setup()
    await ok(f.dir, HUMAN, (s) => answerQuestion(s, "t-q", "Yes."))
    const before = f.git("for-each-ref")
    const r = await run(f.dir, HUMAN, (s) => answerQuestion(s, "t-q", "No.", { onto: "backlog/answer-t-q" }))
    expect(!r.ok && r.error.conditions!.map((c) => c.message)).toEqual(["t-q is not labelled needs-human on backlog/answer-t-q: its question is answered there already"])
    expect(f.git("for-each-ref")).toBe(before)
  })

  test("a started item is answered on its own branch, whose copy is the one that lands", async () => {
    const f = setup()
    await ok(f.dir, IMPL, (s) => claim(s, "t-q"))
    const done = await ok(f.dir, HUMAN, (s) => answerQuestion(s, "t-q", "Yes."))
    expect(done.written!.branch).toBe("t-q")
    expect(itemOn(f, "t-q", "t-q").labels).toEqual(["keep-me"])
    expect(itemOn(f, "t-q", "t-q").status).toBe("building")
    expect(decisionsOn(f, "t-q", "t-q").map((d) => d.answer)).toEqual([{ by: "human", text: "Yes." }])
    // Named on purpose, a backlog branch still changes the base copy, and says so.
    const g = setup()
    await ok(g.dir, IMPL, (s) => claim(s, "t-q"))
    const carried = await ok(g.dir, HUMAN, (s) => answerQuestion(s, "t-q", "Yes.", { onto: "backlog/answer-t-q" }))
    expect(carried.said).toContain("t-q is building on t-q: this changes its base copy")
  })

  test("a question raised on a started item's branch, not on the base, is answered there and stops waiting", async () => {
    const f = setup()
    await ok(f.dir, IMPL, (s) => claim(s, "t-plain"))
    f.git("checkout", "-q", "t-plain")
    await ok(f.dir, IMPL, (s) => set(s, "t-plain", { labels: ["needs-human"] }))
    f.git("checkout", "-q", "master")
    expect(itemOn(f, "master", "t-plain").labels).toEqual([])
    expect(waitsOnHuman((await work(f.dir)).item("t-plain")!.dir.item)).toBe(true)
    // A backlog branch has only the base's unlabelled copy: refused, naming where the question is.
    const before = f.git("for-each-ref")
    const r = await run(f.dir, HUMAN, (s) => answerQuestion(s, "t-plain", "Yes.", { onto: "backlog/answer-t-plain" }))
    expect(!r.ok && r.error.conditions!.map((c) => c.message)).toEqual(["t-plain is not labelled needs-human on backlog/answer-t-plain: its question is on its own branch t-plain, so answer it there"])
    expect(f.git("for-each-ref")).toBe(before)
    const done = await ok(f.dir, HUMAN, (s) => answerQuestion(s, "t-plain", "Use Loom.", { from: "ada" }), options)
    expect(done.written!.branch).toBe("t-plain")
    expect(decisionsOn(f, "t-plain", "t-plain")).toEqual([{ question: "2026-12-12: Item t-plain", finding: null, answer: { by: "ada", text: "Use Loom." }, outcome: null }])
    expect(waitsOnHuman((await work(f.dir)).item("t-plain")!.dir.item)).toBe(false)
    // Answered there, a second answer is refused.
    expect(await refused(f.dir, HUMAN, (s) => answerQuestion(s, "t-plain", "No."))).toEqual(["refused:wrong status"])
  })
})
