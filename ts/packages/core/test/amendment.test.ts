// Amendments to an agreed plan and the plan standing every client reads,
// run as separate threads would run them in disposable repositories. Each
// refusal is asserted by its reason, so removing its guard makes the test
// fail. Every branch written is read by the Rust `atelier check` where
// ATELIER_BASELINE names one.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { authorizePlan, claim, file, openReview, openSession, plan, planGate, recordGoAhead, respond, verdict } from "../src/index.ts"
import { Fixture, reviewText } from "./fixture.ts"
import { commitOn, detached, ok, refused, rustCheck, withBody, work, writeFile } from "./harness.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

const PLANNER = "planner"
const LEAD = "lead-thread"
const REV = "reviewer-thread"
const REV2 = "reviewer-two"
const OTHER = "other-thread"
const HUMAN = "human"
const M = "t-m1"
const MPATH = `.atelier/missions/${M}/mission.md`

const PLAN = "## Why\n\nAsked for.\n\n## Outcome\n\nIt works.\n\n## Success criteria\n\n- Tested.\n\n## Scope\n\nThis.\n\n## Authority\n\nThe lead.\n\n## Result\n"
const summary = "## Summary\n\nI read the change against the agreed plan.\n"

/** A base with mission t-m1 agreed under the earlier rule (round 1 reviewed, no go-ahead), led by LEAD, with its open item t-a. */
function setup() {
  const f = new Fixture()
  fixtures.push(f)
  f.mission(M, { lead: LEAD, planners: [PLANNER], body: PLAN })
  f.planReview(M, "1-aaaa", { round: 1, reviewer: "old-reviewer", verdict: "approve" })
  f.planReview(M, "1-bbbb", { round: 1, reviewer: "old-reviewer-2", verdict: "approve" })
  f.item("t-a", { mission: M })
  f.commit("Plan")
  return f
}

/** A backlog branch from the base with `files` committed on it, as an amender writes it by hand. */
function amend(f: Fixture, branch: string, files: Record<string, string>): string {
  f.git("branch", branch, "master")
  return commitOn(f, branch, files, "Amend the plan")
}

const missionWith = (f: Fixture, branch: string, edit: (body: string) => string) => {
  const text = f.git("show", `${branch}:${MPATH}`) + "\n"
  const end = text.indexOf("\n---\n", 4) + 5
  return text.slice(0, end) + edit(text.slice(end))
}

const reasons = (cs: readonly { kind: string; reason?: string }[]) => cs.map((c) => (c.kind === "refused" ? c.reason! : c.kind))
const gate = async (f: Fixture, branch: string) => ok(f.dir, LEAD, (s) => planGate(s, branch))
/** The review file a `review` just committed. */
const reviewPath = (f: Fixture, commit: string) => f.git("show", "--name-only", "--format=", commit).split("\n").find((p) => p.includes("/reviews/"))!
const branches = (f: Fixture) => f.git("branch", "--format=%(refname:short)").split("\n").filter(Boolean)

describe("an amendment of an agreed plan", () => {
  test("needs one independent verdict, an answer to each fix-now finding, and the human's go-ahead for a changed Scope", async () => {
    const f = setup()
    const B = "backlog/amend-scope"
    amend(f, B, { [MPATH]: missionWith(f, "master", (b) => b.replace("This.", "This and that.")) })

    let g = await gate(f, B)
    expect([g.ok, reasons(g.conditions)]).toEqual([false, ["too few plan reviews", "no go-ahead"]])
    expect(g.amendments.map((a) => [a.mission, a.diff.sections, a.standing.kind, a.standing.round, a.standing.goAhead.state])).toEqual([[M, ["Scope"], "amendment", 2, "missing"]])
    // The plan as agreed keeps the earlier rule's exemption while the amendment is open.
    const agreed = await ok(f.dir, LEAD, (s) => authorizePlan(s, M))
    expect([agreed.authorized, agreed.source, agreed.standing?.goAhead.state]).toEqual([true, "merged under the earlier rule", "earlier rule"])

    // Anyone who may amend the plan does not review an amendment of it.
    for (const who of [PLANNER, LEAD, HUMAN]) expect(await refused(f.dir, who, (s) => openReview(s, M, B))).toEqual(["refused:planner reviews"])
    // Only a backlog branch that holds an amendment.
    expect(await refused(f.dir, REV, (s) => openReview(s, M, "backlog/none"))).toEqual(["refused:branch"])
    amend(f, "backlog/notes-only", { [`.atelier/missions/${M}/notes.md`]: "# Notes\n\nA note.\n" })
    expect(await refused(f.dir, REV, (s) => openReview(s, M, "backlog/notes-only"))).toEqual(["refused:no amendment"])
    await ok(f.dir, "impl", (s) => claim(s, "t-a"))
    expect(await refused(f.dir, REV, (s) => openReview(s, M, "t-a"))).toEqual(["refused:branch"])

    // The reviewer reviews blind, in a detached checkout of the branch.
    const wt = detached(f, B)
    const opened = await ok(wt, REV, (s) => openReview(s, M, B))
    expect(opened.written!.branch).toBe(B)
    expect(opened.said).toContain("It changes its Scope.")
    const path = reviewPath(f, opened.written!.commit)
    expect(path).toMatch(/reviews\/2-[a-z0-9]+\.md$/)
    const finding = "\n## Finding 1: Say what that is\nRecommendation: fix now\n\nName it.\n"
    writeFile(wt, path, withBody(f, B, path, "## Summary\n\n<!-- nothing yet -->\n" + finding))
    expect(await refused(wt, REV, (s) => verdict(s, M, "changes", undefined, B))).toEqual(["refused:no writeup"])
    writeFile(wt, path, withBody(f, B, path, summary + finding).replace("round: 2", "round: 3"))
    expect(await refused(wt, REV, (s) => verdict(s, M, "changes", undefined, B))).toContain("refused:invalid review")
    writeFile(wt, path, withBody(f, B, path, summary + finding))
    expect(await refused(wt, REV, (s) => verdict(s, M, "conditional", undefined, B))).toEqual(["refused:invalid input"])
    expect(await refused(wt, REV, (s) => verdict(s, M, "approve", undefined, B))).toEqual(["open finding"])
    expect(await refused(wt, OTHER, (s) => verdict(s, M, "changes", undefined, B))).toEqual(["refused:not holder"])
    await ok(wt, REV, (s) => verdict(s, M, "changes", "model-a", B))

    g = await gate(f, B)
    expect(reasons(g.conditions)).toEqual(["plan finding unanswered", "no go-ahead"])
    expect([g.amendments[0]!.standing.independent, g.amendments[0]!.standing.required]).toEqual([1, 1])

    // A planner or the lead answers, with a commit of the branch.
    const fix = commitOn(f, B, { [MPATH]: missionWith(f, B, (b) => b.replace("This and that.", "This and that, the report page.")) }, "Say what that is")
    const name = path.replace(/^.*\/reviews\//, "").replace(/\.md$/, "") + ".1"
    expect(await refused(f.dir, OTHER, (s) => respond(s, name, { kind: "fixed", commit: fix }, M, B))).toEqual(["refused:not holder"])
    expect(await refused(f.dir, PLANNER, (s) => respond(s, name, { kind: "rebutted", fact: "no" }, M, B))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, PLANNER, (s) => respond(s, name, { kind: "fixed", commit: f.git("rev-parse", "master") }, M, B))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, PLANNER, (s) => respond(s, "2-zzzz.1", { kind: "fixed", commit: fix }, M, B))).toEqual(["refused:invalid input"])
    await ok(f.dir, PLANNER, (s) => respond(s, name, { kind: "fixed", commit: fix }, M, B))
    g = await gate(f, B)
    expect(reasons(g.conditions)).toEqual(["no go-ahead"])

    // The go-ahead: never by the amendment's reviewer, nor a thread naming itself.
    expect(await refused(f.dir, REV, (s) => recordGoAhead(s, { mission: M, from: HUMAN, direction: "Go.", branch: B }))).toEqual(["refused:self review"])
    expect(await refused(f.dir, LEAD, (s) => recordGoAhead(s, { mission: M, from: LEAD, direction: "Go.", branch: B }))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, LEAD, (s) => recordGoAhead(s, { mission: M, from: HUMAN, direction: "Go\nnow.", branch: B }))).toEqual(["refused:invalid input"])
    await ok(f.dir, LEAD, (s) => recordGoAhead(s, { mission: M, from: HUMAN, direction: "Add the report page.", branch: B }))
    g = await gate(f, B)
    expect([g.ok, g.amendments[0]!.standing.goAhead.state, g.amendments[0]!.standing.ready]).toEqual([true, "covered", true])

    // A later edit to a covered section leaves the go-ahead open again: stale.
    commitOn(f, B, { [MPATH]: missionWith(f, B, (b) => b.replace("Asked for.", "Asked for twice.")) }, "Reword the Why")
    g = await gate(f, B)
    expect([g.ok, reasons(g.conditions), g.amendments[0]!.standing.goAhead.state]).toEqual([false, ["stale go-ahead"], "stale"])
    // An edit elsewhere does not.
    commitOn(f, B, { [MPATH]: missionWith(f, B, (b) => b.replace("Asked for twice.", "Asked for.").replace("## Result\n", "## Result\n\nSome result so far.\n")) }, "Put the Why back; note a result")
    g = await gate(f, B)
    expect([g.ok, g.amendments[0]!.standing.goAhead.state]).toEqual([true, "covered"])

    await rustCheck(f, branches(f))
  })

  test("the amender's own verdict never counts, and a counted review covers the amendment", async () => {
    const f = setup()
    const B = "backlog/amend-outcome"
    const tip = amend(f, B, { [MPATH]: missionWith(f, "master", (b) => b.replace("It works.", "It works fast.")) })
    const reviews = `.atelier/missions/${M}/reviews`
    // A review by the lead, approved by hand: it is not independent.
    commitOn(f, B, { [`${reviews}/2-lead.md`]: reviewText({ round: 2, reviewer: LEAD, verdict: "changes", body: summary + "\n## Finding 1: Mine\nRecommendation: fix now\n\nOnly mine.\n" }).replace("a".repeat(40), tip) }, "Lead's own review")
    let g = await gate(f, B)
    expect(reasons(g.conditions)).toEqual(["too few plan reviews", "no go-ahead"])
    expect(g.amendments[0]!.standing.reviews.map((r) => [r.review, r.notCounted])).toEqual([["2-lead", `is by ${LEAD}, who is not independent of the plan`]])
    // A review that does not count asks for no answers.
    expect(g.amendments[0]!.standing.findings).toEqual([])

    // An open review held by the lead: `verdict` refuses it.
    commitOn(f, B, { [`${reviews}/2-lead.md`]: reviewText({ round: 2, reviewer: LEAD, verdict: null, body: summary }).replace("a".repeat(40), tip) }, "Lead holds a review")
    expect(await refused(f.dir, LEAD, (s) => verdict(s, M, "approve", undefined, B))).toEqual(["refused:self review"])

    // Reviews of a commit before the amendment, or outside the branch's history, do not count.
    const base = f.git("rev-parse", "master")
    f.git("branch", "elsewhere", "master")
    const outside = commitOn(f, "elsewhere", { "x.txt": "x\n" })
    commitOn(f, B, {
      [`${reviews}/2-lead.md`]: reviewText({ round: 2, reviewer: LEAD, verdict: "approve" }).replace("a".repeat(40), tip),
      [`${reviews}/2-base.md`]: reviewText({ round: 2, reviewer: REV, verdict: "approve" }).replace("a".repeat(40), base),
      [`${reviews}/2-gone.md`]: reviewText({ round: 2, reviewer: REV2, verdict: "approve" }).replace("a".repeat(40), outside),
      [`${reviews}/2-miss.md`]: reviewText({ round: 2, reviewer: "missing", verdict: "approve" }).replace("a".repeat(40), "f".repeat(40)),
      [`${reviews}/2-cond.md`]: reviewText({ round: 2, reviewer: "conditional", verdict: "conditional" }).replace("a".repeat(40), tip),
    }, "Reviews that do not count")
    g = await gate(f, B)
    expect(reasons(g.conditions)).toEqual(["too few plan reviews", "no go-ahead"])
    expect(g.amendments[0]!.standing.reviews.map((r) => [r.review, r.notCounted])).toEqual([
      ["2-base", `reviewed ${base.slice(0, 12)}, which does not hold the amendment`],
      ["2-cond", "is conditional, which a plan review cannot be"],
      ["2-gone", `reviewed ${outside.slice(0, 12)}, which is not in the branch's history`],
      ["2-lead", `is by ${LEAD}, who is not independent of the plan`],
      ["2-miss", `reviewed ${"f".repeat(12)}, which this clone does not have`],
    ])

    // An independent reviewer's verdict on the branch's tip counts, in the
    // same round: the files that do not count cannot hold the amendment back.
    const wt = detached(f, B)
    const opened = await ok(wt, REV2, (s) => openReview(s, M, B))
    const path = reviewPath(f, opened.written!.commit)
    expect(path).toMatch(/reviews\/2-/)
    writeFile(wt, path, withBody(f, B, path, summary))
    await ok(wt, REV2, (s) => verdict(s, M, "approve", undefined, B))
    g = await gate(f, B)
    expect(reasons(g.conditions)).toEqual(["no go-ahead"])
    expect([g.amendments[0]!.standing.round, g.amendments[0]!.standing.independent]).toEqual([2, 1])
    // A second verdict by the same reviewer is not a second independent one.
    commitOn(f, B, { [`${reviews}/2-zdup.md`]: reviewText({ round: 2, reviewer: REV2, verdict: "approve" }).replace("a".repeat(40), tip) }, "Again")
    g = await gate(f, B)
    expect(g.amendments[0]!.standing.reviews.find((r) => r.review === "2-zdup")!.notCounted).toBe(`is by ${REV2}, whose verdict already counts`)
  })

  test("an edit to a plan file needs a review but no go-ahead, and an edit to notes or the Result is no amendment", async () => {
    const f = setup()
    amend(f, "backlog/notes", {
      [`.atelier/missions/${M}/notes.md`]: "# Notes\n\nA note.\n",
      [`.atelier/missions/${M}/architecture.md`]: "# Architecture\n",
      [MPATH]: missionWith(f, "master", (b) => b + "\nHalf done.\n").replace("labels: []", "labels:\n- core"),
    })
    let g = await gate(f, "backlog/notes")
    expect([g.ok, g.amendments.length]).toEqual([true, 0])

    const B = "backlog/detail"
    amend(f, B, { [`.atelier/missions/${M}/detail.md`]: "# Detail\n\nHow it works.\n" })
    g = await gate(f, B)
    expect([reasons(g.conditions), g.amendments[0]!.diff.files, g.amendments[0]!.standing.goAhead.state]).toEqual([["too few plan reviews"], [`.atelier/missions/${M}/detail.md`], "not needed"])
    expect(await refused(f.dir, LEAD, (s) => recordGoAhead(s, { mission: M, from: HUMAN, direction: "Go.", branch: B }))).toEqual(["refused:invalid input"])
    // With one backlog branch changing the mission, a blind reviewer need not name it; with two, it must.
    const wt = detached(f, B)
    expect(await refused(wt, REV, (s) => openReview(s, M))).toEqual(["refused:branch"])
    f.git("branch", "-D", "backlog/notes")
    const opened = await ok(wt, REV, (s) => openReview(s, M))
    expect(opened.written!.branch).toBe(B)
    const path = reviewPath(f, opened.written!.commit)
    writeFile(wt, path, withBody(f, B, path, summary + "\n## Finding 1: Link it from the mission\nRecommendation: fix now\n\nSay where it is read.\n"))
    await ok(wt, REV, (s) => verdict(s, M, "changes"))
    expect(reasons((await gate(f, B)).conditions)).toEqual(["plan finding unanswered"])
    const name = path.replace(/^.*\/reviews\//, "").replace(/\.md$/, "") + ".1"
    await ok(f.dir, LEAD, (s) => respond(s, name, { kind: "declined", reason: "The directory is the link" }, M, B))
    g = await gate(f, B)
    expect([g.ok, g.amendments[0]!.standing.findings]).toEqual([true, [{ finding: name, title: "Link it from the mission", answer: "declined: The directory is the link" }]])
    await rustCheck(f, branches(f))
  })

  test("an item's branch does not amend an agreed plan, and a finished mission is not amended", async () => {
    const f = setup()
    await ok(f.dir, "impl", (s) => claim(s, "t-a"))
    expect((await gate(f, "t-a")).ok).toBe(true)
    commitOn(f, "t-a", { [MPATH]: missionWith(f, "t-a", (b) => b.replace("This.", "This, from the item.")) })
    const g = await gate(f, "t-a")
    expect([g.ok, reasons(g.conditions)]).toEqual([false, ["branch"]])
    expect(g.conditions[0]!.message).toContain("goes on a backlog branch")

    f.mission("t-mdone", { status: "done", planners: [PLANNER], body: PLAN.replace("## Result\n", "## Result\n\nDone.\n") }).commit("A done mission")
    amend(f, "backlog/late", { [".atelier/missions/t-mdone/mission.md"]: f.git("show", "master:.atelier/missions/t-mdone/mission.md").replace("This.", "More.") + "\n" })
    expect(await refused(f.dir, REV, (s) => openReview(s, "t-mdone", "backlog/late"))).toEqual(["refused:wrong status"])
  })
})

describe("plan standing", () => {
  test("a fully reviewed proposal with no go-ahead, then a stale one, reads the same in authorizePlan and the orientation", async () => {
    const f = new Fixture()
    fixtures.push(f)
    f.commit("Base")
    const P = (await ok(f.dir, PLANNER, (s) => plan(s, "Proposed"))).id
    const path = `.atelier/missions/${P}/mission.md`
    commitOn(f, P, { [path]: withBody(f, P, path, PLAN) }, "Write the plan")
    await ok(f.dir, PLANNER, (s) => file(s, { title: "Do it", mission: P, branch: P }))
    for (const who of [REV, REV2]) {
      const wt = detached(f, P)
      await ok(wt, who, (s) => openReview(s, P))
      const file1 = f.git("log", "-1", "--format=", "--name-only", "--diff-filter=A", P, "--", `.atelier/missions/${P}/reviews/`)
      writeFile(wt, file1, withBody(f, P, file1, summary))
      await ok(wt, who, (s) => verdict(s, P, "approve"))
    }
    const both = async () => {
      const a = await ok(f.dir, PLANNER, (s) => authorizePlan(s, P))
      const session = await Effect.runPromise(openSession(f.dir, PLANNER))
      const planned = session.work.orient(PLANNER).planning.find((x) => x.mission.id === P)!
      return { a, planned }
    }
    let { a, planned } = await both()
    expect([a.authorized, reasons(a.conditions), a.standing!.independent, a.standing!.goAhead.state]).toEqual([false, ["no go-ahead"], 2, "missing"])
    expect(planned.standing).toEqual(a.standing!)
    expect(planned.next.message).toContain("waiting on the human")
    // Read without Git, the orientation does not claim the go-ahead either way.
    const unchecked = (await work(f.dir)).orient(PLANNER).planning.find((x) => x.mission.id === P)!
    expect([unchecked.standing.goAhead.state, unchecked.standing.ready, unchecked.next.command]).toEqual(["unchecked", false, `atelier-next authorize ${P}`])

    await ok(f.dir, PLANNER, (s) => recordGoAhead(s, { mission: P, from: HUMAN, direction: "Go." }))
    ;({ a, planned } = await both())
    expect([a.authorized, a.standing!.goAhead.state, planned.standing.ready]).toEqual([true, "covered", true])
    commitOn(f, P, { [path]: (f.git("show", `${P}:${path}`) + "\n").replace("It works.", "It works well.") }, "Change the Outcome")
    ;({ a, planned } = await both())
    expect([a.authorized, reasons(a.conditions), a.standing!.goAhead.state]).toEqual([false, ["stale go-ahead"], "stale"])
    expect(planned.standing).toEqual(a.standing!)
    await rustCheck(f, branches(f))
  })
})
