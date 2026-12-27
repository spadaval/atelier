// Every command the Agent Factory skill's entry point, both workflows'
// guidance and this repository's AGENTS.md name is one this build runs
// (atelier-zmho, atelier-9lf6). Each form is run against a scratch repository, with the
// checkout on the kind of branch its reader would be on, since the same words
// can be right for one reader and refused for another: `atelier submit` sends
// an item to review and refuses a mission.
//
// A refusal for the state of the scratch records passes: only a form the
// build does not have, or cannot parse, is a fault of the text.
import { afterAll, expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { WORKFLOWS, type WorkflowName, documents } from "@atelier/workflow"
import { Fixture } from "../../core/test/fixture.ts"
import { COMMANDS, UsageError, run } from "../src/main.ts"

const ROOT = join(import.meta.dir, "../../../..")
const SKILL = "skills/agent-factory/SKILL.md"

/** The branch a text's reader has out when it runs the commands. */
type Seat = "item" | "mission" | "backlog"
const BRANCH: Readonly<Record<Seat, string>> = { item: "t-a", mission: "t-m", backlog: "backlog/pass" }

const f = new Fixture()
afterAll(() => f.dispose())
f.item("t-b").commit("File t-b")
f.onBranch("t-a", (x) => x.item("t-a", { status: "building", implementers: ["me"] }))
f.onBranch("t-m", (x) => x.mission("t-m", { planners: ["me"] }))
f.onBranch("backlog/pass", (x) => x.item("t-c"))
const REFS = f.git("for-each-ref", "--format=%(refname) %(objectname)", "refs/heads").split("\n").map((l) => l.split(" ") as [string, string])

/** Puts every branch back where the fixture made it and checks out `seat`'s, so that no form sees what an earlier one did. */
function restore(seat: Seat) {
  f.git("checkout", "-q", "-f", "--detach")
  for (const ref of f.git("for-each-ref", "--format=%(refname)", "refs/heads").split("\n")) if (!REFS.some(([name]) => name === ref)) f.git("update-ref", "-d", ref)
  for (const [ref, commit] of REFS) f.git("update-ref", ref, commit)
  f.git("checkout", "-q", "-f", BRANCH[seat])
}

/** The code spans of `text` that name a command, whole, with line breaks joined and an `ATELIER_SKIP="..."` in front dropped. */
function forms(text: string): string[] {
  const prose = text.replace(/^```[\s\S]*?^```/gm, "")
  const spans = [...prose.matchAll(/`([^`]+)`/g)].map((m) => m[1]!.replace(/\s+/g, " ").trim().replace(/^ATELIER_SKIP=("[^"]*"|\S+) /, ""))
  // Short for a command: `start --backlog <slug>`, `merge --trivial`.
  const short = (s: string) => COMMANDS.includes(s.split(" ")[0]!) && s.includes(" --")
  return [...new Set(spans.filter((s) => s === "atelier" || s.startsWith("atelier ") || short(s)))]
}

const PLACEHOLDERS: Readonly<Record<string, string>> = {
  id: "t-a",
  item: "t-a",
  "item or commit": "t-a",
  mission: "t-m",
  finding: "1-zzzz.1",
  slug: "a-slug",
  name: "planner",
  address: "role/planner",
  "YYYY-MM-DD": "2026-12-26",
}

/** The argument lists a form stands for: placeholders filled in, quotes read, and `a|b` run as each. */
function argvs(form: string): string[][] {
  const filled = form.replace(/^atelier ?/, "").replace(/<([^<>]+)>/g, (_, p: string) => PLACEHOLDERS[p] ?? "text")
  const words = [...filled.matchAll(/(?:[^\s"']|"[^"]*"|'[^']*')+/g)].map((m) => m[0].replace(/["']/g, ""))
  return words.reduce<string[][]>((all, w) => (/^[a-z]+(\|[a-z]+)+$/.test(w) ? all.flatMap((a) => w.split("|").map((x) => [...a, x])) : all.map((a) => [...a, w])), [[]])
}

const refusal = async (argv: readonly string[]) => {
  const r = await Effect.runPromise(Effect.result(run([...argv, "--repo", f.dir], { T3CODE_THREAD_ID: "me" })))
  return r._tag === "Failure" && r.failure instanceof UsageError ? r.failure.message.split("\n")[0]! : undefined
}

/** A usage error about what the caller holds, not about the form. */
const STATE = /you hold no open review/

/** Why this build does not run `form` in a project on `workflow`, or undefined. */
async function fault(form: string, seat: Seat, workflow: WorkflowName): Promise<string | undefined> {
  for (const filled of argvs(form)) {
    const argv = filled[0] === "guide" ? [...filled, "--workflow", workflow] : filled
    // `setup` would write the hooks of the installed atelier into the fixture.
    if (argv[0] === "setup") continue
    restore(seat)
    const whole = form.startsWith("atelier ") && filled.length > 1
    let said = await refusal(argv)
    // `merge --trivial` leaves out the flag's value: give it one, to hear about the flag.
    if (!whole && said && /argument (missing|is ambiguous)/.test(said)) said = await refusal([...argv, "text"])
    if (said === undefined || STATE.test(said)) continue
    // A command named alone, or short for itself, leaves out its arguments, so only a form that is never right is a fault.
    if (whole || /a form of the installed Rust tool|is not an atelier command|Unknown option/.test(said)) return `\`${form}\` on ${BRANCH[seat]}: ${said}`
  }
  return undefined
}

async function faults(text: string, seat: Seat, workflow: WorkflowName = "default"): Promise<string[]> {
  const out: string[] = []
  for (const form of forms(text)) {
    const said = await fault(form, seat, workflow)
    if (said) out.push(said)
  }
  return out
}

const read = (path: string) => readFileSync(join(ROOT, path), "utf8")
const command = (form: string) => form.replace(/^atelier /, "").split(" ")[0]!

test("the check catches the forms this guidance named before", async () => {
  // The planner's old steps, right for an item and refused for the mission they were about.
  const submit = "Write the finished plan and its items on the mission's branch,\n   commit, and run `atelier submit`."
  expect(await faults(submit, "mission")).toEqual([expect.stringContaining("t-m is a mission")])
  expect(await faults(submit, "item")).toEqual([])
  expect(await faults("Run `atelier submit` there.", "backlog")).toEqual([expect.stringContaining("atelier publish")])
  for (const old of ["`atelier submit <mission>`", "`atelier merge --trivial`", "`merge --trivial`", "`atelier log <mission> --summary`", "`atelier log --summary [--since <start>] --until\n<end>`", "`atelier new --in <mission>`", "`atelier guide role/nobody`", "`atelier land`"])
    expect([old, (await faults(old, "item")).length]).toEqual([old, 1])
}, 60_000)

test("every command the skill's entry point and the guidance of either workflow name runs on this build", async () => {
  const seats: Readonly<Record<string, Seat>> = { "procedure/planning": "mission", "procedure/backlog": "backlog" }
  const texts = [{ at: SKILL, text: read(SKILL), seat: "item" as Seat, workflow: "default" as WorkflowName }]
  for (const workflow of WORKFLOWS)
    for (const d of documents(workflow)) if (!texts.some((x) => x.at === d.file)) texts.push({ at: d.file, text: d.text, seat: seats[`${d.kind}/${d.name}`] ?? "item", workflow })
  const wrong: string[] = []
  for (const t of texts) wrong.push(...(await faults(t.text, t.seat, t.workflow)).map((x) => `${t.at}: ${x}`))
  expect(wrong).toEqual([])
  // Planning, submission, review and disagreement are each named, so an empty scan cannot pass.
  const named = new Set(texts.flatMap((t) => forms(t.text)).map(command))
  for (const c of ["status", "guide", "plan", "start", "submit", "review", "verdict", "respond", "rule", "merge", "publish"]) expect([c, named.has(c)]).toEqual([c, true])
}, 120_000)

/** A document without its first heading and with its line breaks joined. */
const body = (text: string) => text.replace(/^# .*\n/, "").replace(/\s+/g, " ").trim()

test("the skill's copy of each default procedure says what the served one says, until the skill is retired", () => {
  // A 0.13.0 build that still points at the skill's files sends its reader to these copies (SKILL.md), and atelier-z3ka deletes them.
  const COPIES = { "roles/planner": "planning", "roles/lead": "lead", "roles/implementer": "implementation", "roles/reviewer": "review", "procedures/garden": "garden", "procedures/checkpoint": "checkpoint", "procedures/backlog": "backlog", "procedures/readiness": "readiness" }
  const served = new Map(documents("default").map((d) => [`${d.kind}/${d.name}`, d]))
  for (const [copy, name] of Object.entries(COPIES)) {
    const d = served.get(`procedure/${name}`)!
    expect(d.file).toBe(`ts/packages/workflow/guidance/default/procedures/${name}.md`)
    // The one pointer that moved: the planner's steps are a procedure here.
    expect(body(read(`skills/agent-factory/${copy}.md`)).replace("(`atelier guide role/planner`)", "(`atelier guide procedure/planning`)")).toBe(body(d.text))
  }
  for (const [, path] of read(SKILL).matchAll(/\]\(([^)]+)\)/g)) expect(read(join("skills/agent-factory", path!)).length).toBeGreaterThan(0)
  expect(read(SKILL)).toContain("](roles/lead.md)")
})

test("closing a mission as the lead's procedure and AGENTS.md say needs its Result committed first", async () => {
  for (const [at, text] of [...WORKFLOWS.map((w) => [w, documents(w).find((d) => d.kind === "procedure" && d.name === "lead")!.text]), ["AGENTS.md", read("AGENTS.md")]] as [string, string][]) {
    const flat = text.replace(/\s+/g, " ")
    const close = flat.indexOf("`atelier close <mission> --branch backlog/<slug>`")
    expect([at, close > 0, flat.slice(Math.max(0, close - 250), close)]).toEqual([at, true, expect.stringMatching(/\bcommit\b/i)])
  }
  f.onBranch("backlog/close", (x) => x.mission("t-z", { planners: ["me"] }))
  f.merge("backlog/close")
  f.git("checkout", "-q", "-f", "-B", "backlog/close", "master")
  const path = ".atelier/missions/t-z/mission.md"
  const text = f.git("show", `HEAD:${path}`)
  const close = () => Effect.runPromise(run(["close", "t-z", "--branch", "backlog/close", "--repo", f.dir], { T3CODE_THREAD_ID: "me" }))
  f.write(path, text.replace(/\n## Result\n[\s\S]*$/, "").trimEnd() + "\n\n## Result\n\nIt works.\n")
  const early = await close()
  expect([early.code, early.out]).toEqual([1, expect.stringContaining("## Result is not written on backlog/close")])
  f.commit("Write the Result")
  expect((await close()).code).toBe(0)
})

test("every command AGENTS.md names runs on this build", async () => {
  // One bullet or paragraph at a time: the one on planning speaks to a planner, on the mission's branch.
  const blocks = read("AGENTS.md").split(/\n(?=- |\n)/)
  const planning = blocks.filter((b) => b.startsWith("- A mission is planned"))
  expect(planning.length).toBe(1)
  expect(forms(planning[0]!).map(command)).toEqual(expect.arrayContaining(["plan", "review", "verdict", "respond", "merge"]))
  const wrong: string[] = []
  for (const b of blocks) wrong.push(...(await faults(b, b === planning[0] ? "mission" : "item")))
  expect(wrong).toEqual([])
}, 120_000)

test("the default guidance writes `Ready for review`, and names `Done when` only as an older item's heading", () => {
  const texts = new Map(documents("default").map((d) => [`${d.kind}/${d.name}`, d.text.replace(/\s+/g, " ")]))
  for (const at of ["planning", "implementation", "review", "lead", "garden", "backlog"].map((n) => `procedure/${n}`)) expect([at, texts.get(at)!.includes("Ready for review")]).toEqual([at, true])
  for (const [at, text] of texts) for (const m of text.matchAll(/Done when/g)) expect([at, text.slice(Math.max(0, m.index - 50), m.index + 50)]).toEqual([at, expect.stringMatching(/\bolder item/)])
})

test("the entry point stands aside for the three answers `status` gives where no project is tracked, and not for a broken one", async () => {
  const skill = read(SKILL).replace(/\s+/g, " ")
  expect(skill).toContain("`status` says that this is not a Git repository, has no commit, or has no `.atelier/config.toml`, the project is not tracked with Atelier.")
  const UNTRACKED = /not a git repository|has no commit|has no \.atelier\/config\.toml/
  const dir = mkdtempSync(join(tmpdir(), "atelier-untracked-"))
  const git = (...args: string[]) => {
    const p = Bun.spawnSync(["git", "-C", dir, "-c", "user.name=t", "-c", "user.email=t@t.invalid", ...args], { stderr: "pipe" })
    if (!p.success) throw new Error(p.stderr.toString())
  }
  const status = async () => {
    const r = await Effect.runPromise(Effect.result(run(["status", "--repo", dir], { T3CODE_THREAD_ID: "me" })))
    if (r._tag === "Success") throw new Error(`status read ${dir}: ${r.success.out}`)
    return String((r.failure as Error).message)
  }
  try {
    expect(await status()).toMatch(UNTRACKED)
    git("init", "-q", "-b", "master")
    expect(await status()).toMatch(UNTRACKED)
    git("commit", "-q", "--allow-empty", "-m", "Begin")
    expect(await status()).toMatch(UNTRACKED)
    await Bun.write(join(dir, ".atelier/config.toml"), 'schema_version = "x"\n')
    git("add", "-A")
    git("commit", "-q", "-m", "Break the configuration")
    expect(await status()).not.toMatch(UNTRACKED)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
