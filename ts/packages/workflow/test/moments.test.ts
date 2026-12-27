// The moments the latest workflow's guidance is for, run through the CLI in a
// disposable repository: a planning fork with a spike, a design-first review
// of a plan and of an item, a mid-mission checkpoint, and a gardening
// investigation that ends in an item someone starts. Each shows which
// command points at which document, and where that document comes from.
// None adds a tracker stage: the records change only through the ordinary
// operations. These tests show what the commands deliver, not that an agent
// judges better for reading it.
import { afterAll, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { Fixture } from "../../core/test/fixture.ts"
import { COMMANDS, run } from "../../cli/src/main.ts"
import { PROCEDURES, SEATS, WORKFLOWS, documents, guides, type Policy } from "../src/index.ts"

const fixtures: Fixture[] = []
afterAll(() => {
  for (const f of fixtures) f.dispose()
})

const PLANNER = "thread:planner"
const R1 = "thread:plan-reviewer-1"
const R2 = "thread:plan-reviewer-2"
const LEAD = "thread:lead"
const ARCHITECT = "thread:architect"
const GARDENER = "thread:gardener"
const IMPL = "thread:impl"
const REV = "thread:rev"

/** A repository whose base selects `workflow`, with the clone naming its base. */
function repo(workflow: "default" | "latest" = "latest") {
  const f = new Fixture()
  fixtures.push(f)
  f.git("config", "--local", "atelier.base", "master")
  if (workflow === "latest") f.write(".atelier/workflow.toml", 'workflow = "latest"\n')
  f.commit("Select the workflow")
  const sh = async (thread: string, ...args: string[]) => {
    const r = await Effect.runPromise(Effect.result(run([...args, "--repo", f.dir], { T3CODE_THREAD_ID: thread })))
    return r._tag === "Success" ? r.success : { out: String((r.failure as Error).message), code: 2 }
  }
  const ok = async (thread: string, ...args: string[]) => {
    const r = await sh(thread, ...args)
    if (r.code !== 0) throw new Error(`${args.join(" ")} exited ${r.code}:\n${r.out}`)
    return r.out
  }
  /** Commits `files` on an existing branch, as an agent working in its checkout would. */
  const onExisting = (branch: string, files: Record<string, string>) => {
    f.git("checkout", "-q", branch)
    for (const [p, t] of Object.entries(files)) f.write(p, t)
    f.commit(`Work on ${branch}`)
    f.git("checkout", "-q", "master")
  }
  return { f, sh, ok, onExisting }
}

/** The commands printed under `  <who>:` in a Guidance block, one per line. */
function seat(out: string, who: string): string[] {
  const lines = out.split("\n")
  const at = lines.indexOf(`  ${who}:`)
  if (at < 0) throw new Error(`no "${who}:" in:\n${out}`)
  const cmds: string[] = []
  for (const l of lines.slice(at + 1)) {
    if (!l.startsWith("    ")) break
    cmds.push(l.trim())
  }
  return cmds
}

/** Runs each printed command as printed, and checks it succeeds and serves what it names. */
async function follow(sh: (thread: string, ...args: string[]) => Promise<{ out: string; code: number }>, thread: string, cmds: readonly string[]) {
  for (const c of cmds) {
    const [bin, ...args] = c.split(" ")
    expect(bin).toBe("atelier")
    const r = await sh(thread, ...args)
    expect(`${c} exit ${r.code}`).toBe(`${c} exit 0`)
    if (args[0] === "guide") expect(r.out).toContain(`<!-- ${args[1]}: from the `)
    else expect(r.out).toContain(`Brief for ${args[1]}:`)
  }
}

/** The text of one document, as `guide` prints it, with the comment naming its source. */
const source = (address: string, workflow: string, file: string) => `<!-- ${address}: from the bundled ${workflow} workflow (${file}) -->`

const PLAN_BODY = `## Why

Renters repeat the same searches every morning, as support requests show.

## Outcome

Renters learn of new listings without searching again.

## Success criteria

- Replaying a month of listings, a renter hears of each new match within a day.

## Scope

The notification path only.

## Authority

The human decides on any paid delivery service.
`

describe("a planning fork with a spike", () => {
  test("a thread with no record asks for planning guidance, spikes without a record, and plan points it at the planner's documents", async () => {
    const r = repo()
    // With nothing held, status names the roles a thread can ask for.
    const idle = await r.ok(PLANNER, "status")
    expect(idle).toContain("You hold nothing.")
    expect(idle).toContain("Guidance, from the latest workflow (.atelier/workflow.toml at")
    const roles = seat(idle, "To take a role with no record yet (atelier guide lists every one)")
    expect(roles).toEqual(["role/planner", "procedure/planning", "role/product-manager", "role/gardener", "procedure/garden"].map((a) => `atelier guide ${a}`))
    await follow(r.sh, PLANNER, roles)

    const planning = await r.ok(PLANNER, "guide", "procedure/planning")
    expect(planning).toContain(source("procedure/planning", "latest", "ts/packages/workflow/guidance/latest/procedures/planning.md"))
    for (const step of ["## 1. Map the problem", "## 2. Develop competing designs", "solution tree", "## 3. Spike what could change the decision", "`spike/<slug>`", "## 4. Present a fork to the human"])
      expect(planning).toContain(step)

    // The spike is a branch that never merges, and the tracker does not see it.
    const before = { status: await r.ok(PLANNER, "status"), list: await r.ok(PLANNER, "list") }
    r.f.onBranch("spike/digest", (g) => g.write("spike/replay.ts", "// replay a month of listings\n"))
    expect(await r.ok(PLANNER, "status")).toBe(before.status)
    expect(await r.ok(PLANNER, "list")).toBe(before.list)
    expect((await r.sh(PLANNER, "check")).code).toBe(0)

    // Choosing to plan a mission is the ordinary `plan`, which points at the planner's documents.
    const planned = await r.ok(PLANNER, "plan", "Tell renters about new listings")
    const mission = /Planned mission (\S+) /.exec(planned)![1]!
    const planner = seat(planned, `As planner of ${mission}`)
    expect(planner).toEqual(["atelier guide role/planner", "atelier guide procedure/planning", "atelier guide standard/plan"])
    await follow(r.sh, PLANNER, planner)
    expect(seat(await r.ok(PLANNER, "status"), `As planner of ${mission}`)).toEqual(planner)

    const role = await r.ok(PLANNER, "guide", "role/planner")
    expect(role).toContain(source("role/planner", "latest", "ts/packages/workflow/guidance/default/roles/planner.md"))
    // Planning is a conversation with the human, and nothing records or waits for a sign-off.
    expect(planning).toContain("## 6. Get a mission agreed")
    expect(planning).toContain("No step waits for a sign-off")
    // Under the default workflow the same command points at that workflow's own procedure.
    const other = repo("default")
    const plain = await other.ok(PLANNER, "plan", "Tell renters about new listings")
    expect(seat(plain, `As planner of ${/Planned mission (\S+) /.exec(plain)![1]!}`)).toEqual(["atelier guide role/planner", "atelier guide procedure/planning"])
    expect(plain).not.toContain("standard/plan")
    expect(await other.ok(PLANNER, "guide", "procedure/planning")).toContain(source("procedure/planning", "default", "ts/packages/workflow/guidance/default/procedures/planning.md"))
  })
})

describe("a design-first review", () => {
  test("of a plan: each round-1 reviewer is told the other's review is on the branch, and reads the outcome before the proposal", async () => {
    const r = repo()
    const mission = /Planned mission (\S+) /.exec(await r.ok(PLANNER, "plan", "Tell renters about new listings"))![1]!
    // The planner writes the plan on its branch.
    const file = `.atelier/missions/${mission}/mission.md`
    const text = r.f.git("show", `${mission}:${file}`)
    r.onExisting(mission, { [file]: text.replace(/\n---\n[\s\S]*$/, `\n---\n\n${PLAN_BODY}`) })

    const first = await r.ok(R1, "review", mission)
    expect(first).toContain("From the bundled latest workflow:")
    expect(first).toContain("Renters learn of new listings without searching again.")
    expect(first).toContain("write down what would have to be true for this outcome")
    expect(first).toContain("The other round-1 reviewer's file will be on this branch too. Write your own assessment before you open it")
    expect(first).toContain("Check that the plan is easy to undo")
    // The criteria and items wait until the reviewer has a view.
    expect(first).not.toContain("Replaying a month of listings")
    expect(first).toContain("--details")
    const reviewer = seat(first, `As reviewer of ${mission}`)
    expect(reviewer).toEqual([`atelier brief ${mission}`, "atelier guide procedure/review", "atelier guide procedure/design-first-review"])
    await follow(r.sh, R1, reviewer)

    const second = await r.ok(R2, "review", mission)
    expect(second).toMatch(new RegExp(`The other round-1 review is on this branch: \\.atelier/missions/${mission}/reviews/1-\\w+\\.md \\(no verdict yet\\)`))
    expect(seat(await r.ok(R2, "status"), `As reviewer of ${mission}`)[0]).toBe(`atelier brief ${mission}`)

    const procedure = await r.ok(R2, "guide", "procedure/design-first-review")
    expect(procedure).toContain("## A plan")
    expect(procedure.replace(/\s+/g, " ")).toContain("say in your Summary whether you read it before your verdict")
  })

  test("of an item: latest gives the goal and holds back the checklist and report; default gives them at once", async () => {
    for (const workflow of ["latest", "default"] as const) {
      const r = repo(workflow)
      r.f.item("t-a1", { title: "Send a daily digest" })
      r.f.commit("File the item")
      r.f.onBranch("t-a1", (g) => {
        g.write("src/digest.ts", "export {}\n")
        g.item("t-a1", { status: "in_review", implementers: [IMPL], body: "## Goal\n\nSend renters one digest a day.\n\n## Ready for review\n\n- [x] A replay sends one digest per day.\n\n## Report\n\nReplayed a month.\n" })
      })
      const out = await r.ok(REV, "review", "t-a1")
      expect(out).toContain("Send renters one digest a day.")
      expect(out).toContain(`From the bundled ${workflow} workflow:`)
      if (workflow === "latest") {
        expect(out).toContain("describe the simplest system that would meet the goal")
        expect(out).not.toContain("A replay sends one digest per day.")
        expect(out).not.toContain("Replayed a month.")
        expect(out).toContain("(3 more after you have formed your view: --details)")
        expect(seat(out, "As reviewer of t-a1")).toEqual(["atelier brief t-a1", "atelier guide procedure/review", "atelier guide procedure/design-first-review"])
      } else {
        expect(out).toContain("- [x] A replay sends one digest per day.")
        expect(out).toContain("Replayed a month.")
        expect(seat(out, "As reviewer of t-a1")).toEqual(["atelier brief t-a1", "atelier guide procedure/review"])
        expect(out).not.toContain("design-first")
      }
    }
  })
})

describe("a mid-mission checkpoint", () => {
  test("the lead is pointed at the checkpoint, a fresh architect reads intent first, and its assessment adds no stage", async () => {
    const r = repo()
    r.f.mission("m-1", { body: PLAN_BODY })
    // The legacy checklist heading, so any installed Rust tracker can check this repository too.
    r.f.item("t-b1", { title: "Replay listings", mission: "m-1", body: "## Goal\n\nReplay a month of listings.\n\n## Done when\n\n- [ ] A replay runs.\n" })
    r.f.commit("An agreed mission")

    const led = await r.ok(LEAD, "lead", "m-1")
    const lead = seat(led, "As lead of m-1")
    expect(lead).toEqual(["atelier guide role/lead", "atelier guide procedure/lead"])
    await follow(r.sh, LEAD, lead)
    r.f.merge("backlog/lead-m-1")
    expect(seat(await r.ok(LEAD, "status"), "As lead of m-1")).toEqual(lead)

    // The lead's procedure says when a checkpoint is worth taking and names its guide.
    const leading = await r.ok(LEAD, "guide", "procedure/lead")
    expect(leading).toContain("## Take stock with a checkpoint")
    expect(leading).toContain("`atelier guide procedure/checkpoint`")
    expect(leading).toContain("fix the cause once")

    // The architect holds nothing and asks for the procedure by name.
    const procedure = await r.ok(ARCHITECT, "guide", "procedure/checkpoint")
    expect(procedure).toContain(source("procedure/checkpoint", "latest", "ts/packages/workflow/guidance/latest/procedures/checkpoint.md"))
    const at = (s: string) => procedure.indexOf(s)
    expect(at("1. **Intent.**")).toBeGreaterThan(-1)
    expect(at("1. **Intent.**")).toBeLessThan(at("2. **The system.**"))
    expect(at("2. **The system.**")).toBeLessThan(at("3. **The history.**"))

    // A project's own addition is printed after the bundled text, with its source.
    r.f.write(".atelier/guidance/procedures/checkpoint.md", "Run `make e2e` against the base before reading any Report.\n")
    r.f.commit("Project checkpoint guidance")
    const both = await r.ok(ARCHITECT, "guide", "procedure/checkpoint")
    expect(both.indexOf("## Form your view")).toBeLessThan(both.indexOf("make e2e"))
    expect(both).toMatch(/<!-- procedure\/checkpoint: from the this project, \.atelier\/guidance\/procedures\/checkpoint\.md at [0-9a-f]{12}/)

    // The assessment is a file beside the mission, landed like any record change.
    const states = (await r.ok(LEAD, "show", "m-1")).replace(/at [0-9a-f]{12}/g, "")
    r.f.onBranch("backlog/checkpoint-m-1", (g) => g.write(".atelier/missions/m-1/checkpoints/2026-12-12.md", "# Checkpoint\n\nVerdict: on track.\n"))
    r.f.merge("backlog/checkpoint-m-1")
    expect((await r.sh(LEAD, "check")).code).toBe(0)
    expect((await r.ok(LEAD, "show", "m-1")).replace(/at [0-9a-f]{12}/g, "")).toBe(states)
    const baseline = process.env.ATELIER_BASELINE
    if (baseline) {
      const p = Bun.spawnSync([baseline, "check"], { cwd: r.f.dir, stdout: "pipe", stderr: "pipe" })
      expect(p.stdout.toString() + p.stderr.toString() + ` exit ${p.exitCode}`).toEndWith(" exit 0")
    }
  })
})

describe("a gardening investigation", () => {
  test("a thread with no record asks for the gardener's guidance and ends with an item another thread starts", async () => {
    const r = repo()
    expect(await r.ok(GARDENER, "status")).toContain("    atelier guide role/gardener\n    atelier guide procedure/garden")
    const role = await r.ok(GARDENER, "guide", "role/gardener")
    expect(role).toContain("atelier guide procedure/garden")
    const procedure = await r.ok(GARDENER, "guide", "procedure/garden")
    expect(procedure).toContain(source("procedure/garden", "latest", "ts/packages/workflow/guidance/latest/procedures/garden.md"))
    for (const step of ["## 3. Test competing explanations", "## 5. File the work", "## 6. Check that it helped", "atelier new"]) expect(procedure).toContain(step)

    // The investigation's result is an ordinary item, filed on a backlog branch.
    const filed = await r.ok(GARDENER, "new", "Define listing availability once", "--branch", "backlog/garden-availability")
    const id = /Filed (\S+) on/.exec(filed)![1]!
    r.f.merge("backlog/garden-availability")
    expect(await r.ok(IMPL, "status")).toContain(`${id} (open, medium, can start now): Define listing availability once`)
    const started = await r.ok(IMPL, "start", id)
    expect(seat(started, `As implementer of ${id}`)).toEqual(["atelier guide role/implementer", "atelier guide procedure/implementation"])

    // Its implementer finishes and submits; submit hands over the reviewer's task and names its brief.
    const file = `.atelier/items/${id}/item.md`
    const record = r.f.git("show", `${id}:${file}`).replace(/\n---\n[\s\S]*$/, "\n---\n\n## Goal\n\nDefine availability in one place.\n\n## Ready for review\n\n- [x] Search and digest agree on one listing.\n\n## Report\n\nBoth paths read one rule.\n")
    r.onExisting(id, { [file]: record, "src/availability.ts": "export {}\n" })
    const submitted = await r.ok(IMPL, "submit", id)
    expect(submitted).toContain(`Task: In ${r.f.dir}, run atelier review ${id} and follow what it prints.`)
    expect(submitted).toContain(`Its reviewer's brief: atelier brief ${id}`)
  })
})

describe("round 1 review of atelier-7wah", () => {
  test("2: a workflow chosen with --workflow is kept in every command printed for following up", async () => {
    // The project's policy is default; the caller asks for latest.
    const r = repo("default")
    const roles = seat(await r.ok(GARDENER, "status", "--workflow", "latest"), "To take a role with no record yet (atelier guide lists every one)")
    expect(roles).toEqual(["role/planner", "procedure/planning", "role/product-manager", "role/gardener", "procedure/garden"].map((a) => `atelier guide ${a} --workflow latest`))
    await follow(r.sh, GARDENER, roles)
    // Followed as printed, procedure/planning is latest's, not the default's.
    expect(await r.ok(GARDENER, ...roles[1]!.split(" ").slice(1))).toContain(source("procedure/planning", "latest", "ts/packages/workflow/guidance/latest/procedures/planning.md"))
    // With no flag, the policy governs and nothing is appended.
    expect(seat(await r.ok(GARDENER, "status"), "To take a role with no record yet (atelier guide lists every one)").every((c) => !c.includes("--workflow"))).toBe(true)

    r.f.item("t-a1", { title: "Send a daily digest" })
    r.f.commit("File the item")
    r.f.onBranch("t-a1", (g) => {
      g.write("src/digest.ts", "export {}\n")
      g.item("t-a1", { status: "in_review", implementers: [IMPL], body: "## Goal\n\nSend one digest a day.\n\n## Ready for review\n\n- [x] One a day.\n\n## Report\n\nReplayed a month.\n" })
    })
    const reviewed = await r.ok(REV, "review", "t-a1", "--workflow", "latest")
    expect(reviewed).not.toContain("Replayed a month.")
    const cmds = seat(reviewed, "As reviewer of t-a1")
    expect(cmds[0]).toBe("atelier brief t-a1 --workflow latest")
    const brief = await r.ok(REV, ...cmds[0]!.split(" ").slice(1))
    expect(brief).not.toContain("Replayed a month.")
    expect(brief).toContain("--details")
  })

  test("3: an unknown --workflow is refused before any command writes", async () => {
    const r = repo()
    r.f.item("t-a1")
    r.f.commit("File the item")
    r.f.onBranch("t-a1", (g) => g.item("t-a1", { status: "in_review", implementers: [IMPL], body: "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] Done.\n\n## Report\n\nDone.\n" }))
    const state = () => [r.f.git("rev-parse", "t-a1"), r.f.git("ls-tree", "-r", "--name-only", "t-a1", ".atelier/items/t-a1/"), r.f.git("status", "--porcelain")].join("\n")
    const before = state()
    for (const json of [[], ["--json"]]) {
      const out = await r.sh(REV, "review", "t-a1", "--workflow", "latset", ...json)
      expect(out.code).toBe(2)
      expect(out.out).toContain("--workflow is default or latest")
      expect(state()).toBe(before)
    }
  })
})

describe("the guidance is consistent with the tool", () => {
  const empty: Policy = { workflow: "default", declared: false, extension: null, commit: "0".repeat(40), documents: [], ignored: [] } as unknown as Policy

  test("every document a seat points at exists in its workflow", () => {
    for (const w of WORKFLOWS) {
      const have = new Set(guides(empty, w).map((g) => g.address))
      for (const [seat, addresses] of Object.entries(SEATS[w])) for (const a of addresses) expect(`${w} ${seat} ${a} ${have.has(a)}`).toBe(`${w} ${seat} ${a} true`)
    }
  })

  test("each role is one text in both workflows, and its procedure is the workflow's own", () => {
    const at = (w: (typeof WORKFLOWS)[number], address: string) => guides(null, w).find((g) => g.address === address)!.parts.map((p) => p.file)
    expect(Object.keys(PROCEDURES).sort()).toEqual(["role/gardener", "role/implementer", "role/lead", "role/planner", "role/reviewer"])
    for (const w of WORKFLOWS)
      for (const [role, procedure] of Object.entries(PROCEDURES)) {
        expect(at(w, role)).toEqual([`ts/packages/workflow/guidance/default/roles/${role.slice("role/".length)}.md`])
        expect(at(w, procedure)).toEqual([`ts/packages/workflow/guidance/${w}/procedures/${procedure.slice("procedure/".length)}.md`])
      }
  })

  test("each seat is sent to its own procedure, and to no other role", () => {
    for (const w of WORKFLOWS)
      for (const seat of ["planner", "lead", "implementer", "reviewer"] as const) {
        expect([w, seat, SEATS[w][seat]]).toEqual([w, seat, expect.arrayContaining([PROCEDURES[`role/${seat}`]!])])
        expect(SEATS[w][seat].filter((a) => a.startsWith("role/") && a !== `role/${seat}`)).toEqual([])
      }
  })

  test("latest's documents name only commands atelier has, and only addresses it serves", () => {
    const have = new Set(guides(empty, "latest").map((g) => g.address))
    const own = documents("latest").filter((d) => d.file.startsWith("ts/packages/workflow/guidance/latest/"))
    // Every file under guidance/ is served, at the address its path gives.
    for (const w of WORKFLOWS)
      expect(documents(w).filter((d) => d.file.startsWith(`ts/packages/workflow/guidance/${w}/`)).map((d) => d.file).sort()).toEqual(
        readdirSync(join(import.meta.dir, `../guidance/${w}`), { recursive: true })
          .map(String)
          .filter((p) => p.endsWith(".md"))
          .map((p) => `ts/packages/workflow/guidance/${w}/${p}`)
          .sort(),
      )
    for (const d of own) {
      for (const [, cmd] of d.text.matchAll(/atelier ([a-z-]+)/g)) expect(`${d.file}: ${cmd} ${COMMANDS.includes(cmd!)}`).toBe(`${d.file}: ${cmd} true`)
      for (const [a] of d.text.matchAll(/\b(?:role|procedure|standard)\/[a-z-]+/g)) expect(`${d.file}: ${a} ${have.has(a)}`).toBe(`${d.file}: ${a} true`)
    }
  })

  // The plan go-ahead was removed once and came back because the words did
  // (docs/design.md, "Nothing waits for a person to approve it").
  test("no served document, in either workflow, asks for a person's approval (atelier-6bt0)", () => {
    const asks = /go-ahead|authoriz|standing\s+authority|human\s+(?:approves|must\s+(?:approve|confirm|agree))|approv(?:ed|al)\s+(?:by|from)\s+(?:the|a)\s+human/gi
    for (const w of WORKFLOWS)
      for (const d of documents(w)) expect({ file: d.file, asks: [...d.text.matchAll(asks)].map(([m]) => m) }).toEqual({ file: d.file, asks: [] })
  })
})

describe("JSON guidance says whether the base is anchored (atelier-egxc)", () => {
  test("guide, guide <address> and brief distinguish a base only the checkout named from one the clone names", async () => {
    const f = new Fixture()
    fixtures.push(f)
    f.write(".atelier/guidance/standards/errors.md", "Every error names the command that fixes it.\n")
    f.item("t-a1")
    f.commit("Guidance and an item")
    const sh = async (...args: string[]) => {
      const r = await Effect.runPromise(Effect.result(run([...args, "--repo", f.dir, "--json"], { T3CODE_THREAD_ID: REV })))
      if (r._tag !== "Success") throw r.failure
      expect(r.success.code).toBe(0)
      return JSON.parse(r.success.out)
    }
    const read = async () => [await sh("guide"), await sh("guide", "standard/errors"), await sh("brief", "t-a1")]
    for (const j of await read()) {
      expect(j.base.branch).toBe("master")
      expect(j.base.anchored).toBe(false)
      expect(j.base.reason).toBeString()
    }
    expect((await sh("guide", "standard/errors")).guide.parts[0].text).toContain("Every error names")
    f.git("config", "--local", "atelier.base", "master")
    for (const j of await read()) {
      expect(j.base.anchored).toBe(true)
      expect(j.base.reason).toBeUndefined()
    }
  })
})
