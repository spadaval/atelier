// Clean-checkout runner for the six supported editable `@atelier/workflows` projects.
// Drives the real TypeScript `atelier` CLI (or a compiled binary via `--bin` / `ATELIER_BIN`)
// in isolated temporary Git repositories outside the source tree.
//
// Usage (from repo root):
//   (cd ts && bun install --frozen-lockfile && bun examples/run.ts)
// Options:
//   --json               Print structured JSON summary instead of human text
//   --project <name>     Run one section (atelier|kiln|journal|construction|localization|film|rule-change|git-and-repair|v3-compat)
//   --bin <path>         Path to a compiled `atelier` executable (default: `bun packages/cli/src/main.ts`)
//   --keep               Keep temporary isolated repositories on disk and print their path
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { parseRecordText } from "@atelier/workflows"

export const ALL_SECTIONS = [
  "atelier",
  "kiln",
  "journal",
  "construction",
  "localization",
  "film",
  "rule-change",
  "git-and-repair",
  "v3-compat",
] as const

export type SectionName = (typeof ALL_SECTIONS)[number]

export interface StepRecord {
  readonly label: string
  readonly command: readonly string[]
  readonly exitCode: number
  readonly expectedExit: number
  readonly ok: boolean
  readonly summary: string
  readonly refusalKind?: string
  readonly failedConditions?: readonly unknown[]
  readonly completedWrites?: readonly unknown[]
  readonly outputExcerpt?: string
}

export interface SectionResult {
  readonly section: SectionName
  readonly ok: boolean
  readonly repoDir: string
  readonly steps: readonly StepRecord[]
  readonly error?: string
}

export interface RunSummary {
  readonly ok: boolean
  readonly cli: readonly string[]
  readonly workRoot: string
  readonly kept: boolean
  readonly sections: readonly SectionResult[]
}

const EXAMPLES_DIR = realpathSync(import.meta.dir)
const TS_DIR = realpathSync(join(EXAMPLES_DIR, ".."))
const CLI_ENTRY = join(TS_DIR, "packages/cli/src/main.ts")
const BATCH_SCRIPT = join(EXAMPLES_DIR, "scripts/complete-batch.ts")

interface CliResult {
  readonly code: number
  readonly out: string
  readonly err: string
}

class Harness {
  readonly cliCmd: readonly string[]
  readonly baseEnv: Record<string, string>

  constructor(binPath?: string) {
    this.cliCmd = binPath ? [resolve(binPath)] : [process.execPath, CLI_ENTRY]
    const gitBin = Bun.which("git") ?? "/usr/bin/git"
    const pathEntries = [
      dirname(process.execPath),
      dirname(gitBin),
      "/usr/local/bin",
      "/usr/bin",
      "/bin",
    ]
    this.baseEnv = {
      PATH: [...new Set(pathEntries)].join(":"),
      LC_ALL: "C",
      NO_COLOR: "1",
    }
  }

  spawn(
    command: readonly string[],
    cwd: string,
    extraEnv: Record<string, string> = {},
  ): CliResult {
    const r = Bun.spawnSync([...command], {
      cwd,
      env: { ...this.baseEnv, HOME: extraEnv.HOME ?? cwd, ...extraEnv },
      stdout: "pipe",
      stderr: "pipe",
    })
    return {
      code: r.exitCode,
      out: r.stdout.toString(),
      err: r.stderr.toString(),
    }
  }

  git(cwd: string, ...args: string[]): string {
    const r = this.spawn(["git", ...args], cwd)
    if (r.code !== 0) {
      throw new Error(`git ${args.join(" ")} failed (exit ${r.code}): ${r.err}${r.out}`)
    }
    return r.out.trim()
  }

  atelier(
    cwd: string,
    args: readonly string[],
    extraEnv: Record<string, string> = {},
  ): CliResult {
    return this.spawn([...this.cliCmd, ...args], cwd, extraEnv)
  }

  initRepo(
    repoDir: string,
    options: { readonly anchor?: boolean; readonly trust?: boolean } = {},
  ): void {
    mkdirSync(repoDir, { recursive: true })
    this.git(repoDir, "init", "-q", "-b", "master")
    this.git(repoDir, "config", "user.name", "Atelier Examples")
    this.git(repoDir, "config", "user.email", "examples@atelier.invalid")
    this.git(repoDir, "config", "commit.gpgsign", "false")
    if (options.anchor !== false) {
      this.git(repoDir, "config", "--local", "atelier.base", "master")
    }
  }

  stageProject(
    workRoot: string,
    project: "atelier" | "kiln" | "journal" | "construction" | "localization" | "film",
    options: {
      readonly dirName?: string
      readonly anchor?: boolean
      readonly trust?: boolean
    } = {},
  ): string {
    const repoDir = join(workRoot, options.dirName ?? project)
    this.initRepo(repoDir, { anchor: options.anchor })

    if (project === "atelier" || project === "kiln") {
      mkdirSync(join(repoDir, "shared"), { recursive: true })
      cpSync(join(EXAMPLES_DIR, "shared/engineering.ts"), join(repoDir, "shared/engineering.ts"))
      cpSync(join(EXAMPLES_DIR, project), join(repoDir, project), { recursive: true })
      writeRel(repoDir, "atelier.ts", `export * from "./${project}/atelier.ts"\nexport { default } from "./${project}/atelier.ts"\n`)
    } else {
      cpSync(join(EXAMPLES_DIR, project, "atelier.ts"), join(repoDir, "atelier.ts"))
    }

    this.git(repoDir, "add", ".")
    this.git(repoDir, "commit", "-q", "-m", `Initial ${project} project`)

    if (options.trust !== false && options.anchor !== false) {
      const trusted = this.atelier(repoDir, ["trust"])
      if (trusted.code !== 0) {
        throw new Error(`atelier trust failed for ${project}: ${trusted.err}${trusted.out}`)
      }
    }
    return repoDir
  }
}

function writeRel(root: string, rel: string, content: string): void {
  const abs = join(root, rel)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, content, "utf8")
}

function assertCondition(cond: boolean, message: string): void {
  if (!cond) throw new Error(message)
}

function recordEval(
  steps: StepRecord[],
  harness: Harness,
  repoDir: string,
  label: string,
  args: readonly string[],
  expectedExit: number,
  check: (res: CliResult, json?: any) => string,
  extraEnv: Record<string, string> = {},
): { readonly res: CliResult; readonly json?: any } {
  const res = harness.atelier(repoDir, args, extraEnv)
  const isJson = args.includes("--json")
  let json: any
  if (isJson && res.out.trim().startsWith("{")) {
    try {
      json = JSON.parse(res.out)
    } catch {
      // Let check/error report malformed JSON cleanly.
    }
  }
  const exitMatches = res.code === expectedExit
  let summary = ""
  let checkError: string | undefined
  if (exitMatches) {
    try {
      summary = check(res, json)
    } catch (e) {
      checkError = e instanceof Error ? e.message : String(e)
      summary = `ASSERTION FAILED: ${checkError}`
    }
  } else {
    let detail: string
    if (json?.kind === "refusal" && Array.isArray(json.refusal?.failedConditions)) {
      const conds = json.refusal.failedConditions
        .map((c: any) => {
          const name = c.predicate?.name ?? c.kind ?? "condition"
          const args = c.predicate?.boundArgs ? `(${JSON.stringify(c.predicate.boundArgs)})` : ""
          return `${name}${args}`
        })
        .join(", ")
      detail = `${json.message}${conds ? ` [${conds}]` : ""}`
    } else if (res.code === 0 && json?.ok === true) {
      detail =
        json.result && typeof json.result === "object" && "status" in json.result
          ? `succeeded with status=${JSON.stringify(json.result.status)}`
          : `succeeded with result=${JSON.stringify(json.result).slice(0, 220)}`
    } else {
      detail =
        typeof json?.message === "string"
          ? json.message
          : (res.out.trim() || res.err.trim()).slice(0, 260)
    }
    summary = `expected exit ${expectedExit}, got exit ${res.code}: ${detail}`
    checkError = summary
  }

  const record: StepRecord = {
    label,
    command: ["atelier", ...args],
    exitCode: res.code,
    expectedExit,
    ok: exitMatches && checkError === undefined,
    summary,
    ...(json && typeof json.kind === "string" ? { refusalKind: json.kind } : {}),
    ...(json && Array.isArray(json.refusal?.failedConditions)
      ? { failedConditions: json.refusal.failedConditions }
      : {}),
    ...(json && Array.isArray(json.completedWrites)
      ? { completedWrites: json.completedWrites }
      : {}),
    ...(!exitMatches || checkError !== undefined
      ? { outputExcerpt: (res.out || res.err).trim().slice(0, 500) }
      : {}),
  }
  steps.push(record)
  if (checkError !== undefined) {
    throw new Error(`[${label}] ${checkError}`)
  }
  return { res, json }
}

// ---------------------------------------------------------------------------
// 1. Atelier engineering project + CLI trust/usage errors + multi-step --file
// ---------------------------------------------------------------------------

function runAtelierSection(harness: Harness, workRoot: string): SectionResult {
  const steps: StepRecord[] = []
  const repoDir = harness.stageProject(workRoot, "atelier", { anchor: false, trust: false })
  try {
    // Real CLI error boundaries: unanchored (exit 1), untrusted (exit 1), usage error (exit 2)
    recordEval(
      steps,
      harness,
      repoDir,
      "Unanchored base refuses eval (exit 1)",
      ["eval", "inspect()", "--json"],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "unanchored", `expected unanchored, got ${json?.kind}`)
        return `refused as unanchored: ${json.message}`
      },
    )

    harness.git(repoDir, "config", "--local", "atelier.base", "master")
    recordEval(
      steps,
      harness,
      repoDir,
      "Untrusted clone refuses eval before running atelier.ts (exit 1)",
      ["eval", "inspect()", "--json"],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "untrusted", `expected untrusted, got ${json?.kind}`)
        return `refused as untrusted: ${json.message}`
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Conflicting --actor and --thread flags return usage error (exit 2)",
      ["eval", "1 + 1", "--actor", "agent:a", "--thread", "agent:b"],
      2,
      (r) => {
        assertCondition(
          (r.err + r.out).includes("--actor"),
          `expected usage message mentioning --actor, got: ${r.err}${r.out}`,
        )
        return "exit 2 usage error verified"
      },
    )

    recordEval(steps, harness, repoDir, "Trust clone via atelier trust", ["trust"], 0, () => {
      return "clone trusted"
    })

    // Static workflow inspection (no writes, no .atelier/work created)
    let requiredCheckName = "ts"
    recordEval(
      steps,
      harness,
      repoDir,
      "Inspect Atelier project workflows without creating .atelier/work",
      ["eval", "inspect()", "--json"],
      0,
      (_r, json) => {
        const wf = json?.result?.workflows?.code
        assertCondition(Boolean(wf), "missing code workflow inspection")
        const doneEdge = wf.transitions.find((t: any) => t.from === "approved" && t.to === "done")
        const reqCheck = doneEdge?.requires?.find(
          (c: any) => typeof c.predicate?.boundArgs?.checkName === "string",
        )
        assertCondition(Boolean(reqCheck), "expected requireCheck with boundArgs.checkName on approved->done")
        requiredCheckName = reqCheck.predicate.boundArgs.checkName
        assertCondition(!existsSync(join(repoDir, ".atelier/work")), ".atelier/work must not exist after read-only inspect")
        return `states=${wf.states.length}, transitions=${wf.transitions.length}, requireCheck.boundArgs=${JSON.stringify(reqCheck.predicate.boundArgs)}`
      },
    )

    // Create cutover parent, required child, unrelated follow-up
    recordEval(
      steps,
      harness,
      repoDir,
      "Create cutover parent, required child, and unrelated sibling",
      [
        "eval",
        `const cutover = collections.code.create({ id: "cutover-1", data: newCodeItem("Cut over to TS CLI") });
         const child = collections.code.create({ id: "child-1", data: newCodeItem("Add workflow examples", { parentId: "cutover-1" }) });
         const followup = collections.code.create({ id: "followup-1", data: newCodeItem("Follow-up polish") });
         ({ ids: [cutover.id, child.id, followup.id] })`,
        "--actor",
        "agent:lead",
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.completedWrites?.length === 3, "expected 3 creates")
        return "created cutover-1, child-1 (parentId=cutover-1), followup-1"
      },
    )

    // Claim -> double-claim refusal -> submit -> self-review refusal -> requestChanges -> approve -> missing ts check refusal -> complete
    recordEval(
      steps,
      harness,
      repoDir,
      "Claim child-1 as agent:dev",
      ["eval", "child-1", "claim(store, itemId)", "--actor", "agent:dev", "--json"],
      0,
      (_r, json) => {
        assertCondition(json?.result?.status === "building", "expected building")
        assertCondition(json?.result?.data?.implementer === "agent:dev", "expected implementer agent:dev")
        return "child-1 -> building (implementer=agent:dev)"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Second claim on already-held item refuses (exit 1)",
      ["eval", "child-1", "claim(store, itemId)", "--actor", "agent:other", "--json"],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        return `refused duplicate claim: ${json.message}`
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Submit child-1 with only lint check",
      [
        "eval",
        "child-1",
        'submit(store, itemId, [{ name: "lint", passed: true }])',
        "--actor",
        "agent:dev",
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.status === "in_review", "expected in_review")
        return "child-1 -> in_review"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Implementer self-approval is refused (exit 1)",
      ["eval", "child-1", 'approve(store, itemId, "LGTM")', "--actor", "agent:dev", "--json"],
      1,
      (_r, json) => {
        const failed = json?.refusal?.failedConditions ?? []
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        assertCondition(
          failed.some((c: any) => c.kind === "authority" || c.kind === "requires"),
          "expected authority/requires failure",
        )
        return `self-review refused (${failed.map((c: any) => c.kind).join(", ")})`
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Independent reviewer requests changes",
      [
        "eval",
        "child-1",
        'requestChanges(store, itemId, "Run ts check too")',
        "--actor",
        "reviewer:ada",
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.status === "building", "expected building after requestChanges")
        return "child-1 -> building (reviewer:ada requested changes)"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Resubmit and obtain independent approval",
      [
        "eval",
        "child-1",
        `submit(store.as("agent:dev"), itemId, [{ name: "lint", passed: true }]);
         approve(store.as("reviewer:ada"), itemId, "Looks solid");`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.status === "approved", "expected approved")
        return "child-1 -> approved by reviewer:ada"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      `Complete refuses without required \`${requiredCheckName}\` check (exit 1)`,
      ["eval", "child-1", 'complete(store, itemId, "merged")', "--actor", "agent:dev", "--json"],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        const missingCheck = json?.refusal?.failedConditions?.find(
          (c: any) => c.predicate?.boundArgs?.checkName === requiredCheckName,
        )
        assertCondition(
          Boolean(missingCheck),
          `expected failed requireCheck('${requiredCheckName}') with boundArgs`,
        )
        return `refused missing check: boundArgs=${JSON.stringify(missingCheck.predicate.boundArgs)}`
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Approve cutover-1 and confirm unfinished child-1 blocks its completion",
      [
        "eval",
        "cutover-1",
        `claim(store.as("agent:lead"), itemId);
         submit(store.as("agent:lead"), itemId, [{ name: "ts", passed: true }]);
         approve(store.as("reviewer:ada"), itemId, "Ready once child lands");
         inspect(itemId, "agent:lead")`,
        "--json",
      ],
      0,
      (_r, json) => {
        const deps = json?.result?.dependencies?.unfinished ?? []
        assertCondition(deps.includes("child-1"), `expected child-1 in unfinished deps: ${JSON.stringify(deps)}`)
        assertCondition(!deps.includes("followup-1"), "unrelated followup-1 must not block cutover-1")
        return `cutover-1 blocked by ${JSON.stringify(deps)} (followup-1 ignored)`
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Record passing `ts` check and complete child-1, unblocking cutover-1",
      [
        "eval",
        `recordChecks(store.as("agent:dev"), "child-1", [{ name: "lint", passed: true }, { name: "ts", passed: true }]);
         const doneChild = complete(store.as("agent:dev"), "child-1", "merged");
         const doneCutover = complete(store.as("agent:lead"), "cutover-1", "cutover complete");
         ({ child: doneChild.status, cutover: doneCutover.status, followup: store.get("followup-1")?.status })`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.child === "done", "expected child done")
        assertCondition(json?.result?.cutover === "done", "expected cutover done")
        assertCondition(json?.result?.followup === "open", "expected followup still open")
        return "child-1=done, cutover-1=done, followup-1=open"
      },
    )

    // Multi-step --file script: independent sequential writes & partial failure persistence
    recordEval(
      steps,
      harness,
      repoDir,
      "Seed epic-1 with children c1, c2 (blocked by b-1), and c3",
      [
        "eval",
        `const ready = { implementer: "agent:dev", reviewer: "reviewer:ada", reviewNote: "OK", checks: [{ name: "ts", passed: true }] };
         const approvedState = workflows.code.states.approved;
         collections.code.create({ id: "b-1", status: approvedState, data: newCodeItem("Rotate secret", ready) });
         collections.code.create({ id: "epic-1", status: approvedState, data: newCodeItem("Release epic", ready) });
         collections.code.create({ id: "c1", status: approvedState, data: newCodeItem("Task 1", { ...ready, parentId: "epic-1" }) });
         collections.code.create({ id: "c2", status: approvedState, data: newCodeItem("Task 2", { ...ready, parentId: "epic-1", blockedBy: ["b-1"] }) });
         collections.code.create({ id: "c3", status: approvedState, data: newCodeItem("Task 3", { ...ready, parentId: "epic-1" }) });
         store.list().length`,
        "--actor",
        "agent:dev",
        "--json",
      ],
      0,
      (_r, json) => `seeded batch items (total=${json?.result})`,
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Multi-step --file script stops on blocked c2 while keeping c1 done (exit 1)",
      ["eval", "--file", BATCH_SCRIPT, "--actor", "agent:dev", "--json"],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        const wroteIds = (json?.completedWrites ?? []).map((w: any) => w.id)
        assertCondition(
          wroteIds.length === 1 && wroteIds[0] === "c1",
          `expected completedWrites=[c1], got ${JSON.stringify(wroteIds)}`,
        )
        return `stopped on blocked c2; persisted completedWrites=${JSON.stringify(wroteIds)}`
      },
      { ATELIER_BATCH_IDS: "c1,c2,c3,epic-1" },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Fresh CLI process observes c1 persisted as done and c2/c3/epic-1 unchanged",
      [
        "eval",
        '({ c1: store.get("c1")?.status, c2: store.get("c2")?.status, c3: store.get("c3")?.status, epic: store.get("epic-1")?.status })',
        "--json",
      ],
      0,
      (_r, json) => {
        const s = json?.result
        assertCondition(
          s?.c1 === "done" && s?.c2 === "approved" && s?.c3 === "approved" && s?.epic === "approved",
          `unexpected statuses: ${JSON.stringify(s)}`,
        )
        return "fresh process verified c1=done, c2=approved, c3=approved, epic-1=approved"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Unblock b-1 and finish remaining batch via --file script (exit 0)",
      ["eval", "--file", BATCH_SCRIPT, "--actor", "agent:dev", "--json"],
      0,
      (_r, json) => {
        const ids = (json?.result?.finished ?? []).map((f: any) => f.id)
        assertCondition(
          JSON.stringify(ids) === JSON.stringify(["b-1", "c2", "c3", "epic-1"]),
          `unexpected finished ids: ${JSON.stringify(ids)}`,
        )
        return `completed remaining batch: ${ids.join(", ")}`
      },
      { ATELIER_BATCH_IDS: "b-1,c2,c3,epic-1" },
    )

    return { section: "atelier", ok: true, repoDir, steps }
  } catch (e) {
    return {
      section: "atelier",
      ok: false,
      repoDir,
      steps,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Kiln / Drydock: linked deliveries, ship revisions & derived fitness
// ---------------------------------------------------------------------------

function runKilnSection(
  harness: Harness,
  workRoot: string,
): { readonly result: SectionResult; readonly rev1?: string; readonly rev2?: string } {
  const steps: StepRecord[] = []
  const repoDir = harness.stageProject(workRoot, "kiln")
  try {
    recordEval(
      steps,
      harness,
      repoDir,
      "Create draft ship, linked cooling question, delivery, and code item",
      [
        "eval",
        `collections.ship.create({
           id: "ship-lance",
           data: {
             name: "Lance",
             blueprintDigest: "bp-v1",
             toolDigest: "sim-v1",
             makerKitDigest: "mk-v1",
             simChecker: { passed: true, blueprintDigest: "bp-v1", toolDigest: "sim-v1", tracksMakerKit: true, makerKitDigest: "mk-v1" },
           },
         });
         collections.designQuestion.create({
           id: "dq-cooling",
           data: { title: "Lance radiator sizing", shipId: "ship-lance", part: "cooling", judgments: [] },
         });
         collections.delivery.create({
           id: "del-1",
           data: { title: "Drydock integration #1", workIds: ["k-1"], suitePassed: false, landedRevision: null },
         });
         collections.code.create({
           id: "k-1",
           data: newCodeItem("Wire cooling solver into runtime"),
         });
         store.list().length`,
        "--actor",
        "shipwright:kai",
        "--json",
      ],
      0,
      (_r, json) => `created ${json?.result} Kiln items`,
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Design question refuses decision while linked ship is still draft (exit 1)",
      [
        "eval",
        "dq-cooling",
        'decideQuestion(store, itemId, "Keep twin fins", "Matches draft")',
        "--actor",
        "design-owner:sumeet",
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        return `refused on draft ship: ${json.message}`
      },
    )

    const shipYamlPath = join(repoDir, ".atelier/work/ship-lance/item.yaml")
    const draftShipYaml = readFileSync(shipYamlPath, "utf8")

    recordEval(
      steps,
      harness,
      repoDir,
      "Non-shipwright cannot accept draft ship via acceptShipRevision (exit 1, no writes)",
      [
        "eval",
        "ship-lance",
        `acceptShipRevision(store, itemId, {
           blueprintDigest: "bp-bad",
           toolDigest: "sim-v1",
           makerKitDigest: "mk-v1",
           simChecker: { passed: true, blueprintDigest: "bp-bad", toolDigest: "sim-v1", tracksMakerKit: true, makerKitDigest: "mk-v1" },
         })`,
        "--actor",
        "agent:review",
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        assertCondition(
          (json?.completedWrites ?? []).length === 0,
          `expected 0 writes, got ${JSON.stringify(json?.completedWrites)}`,
        )
        assertCondition(
          readFileSync(shipYamlPath, "utf8") === draftShipYaml,
          "draft ship record must remain unchanged on refusal",
        )
        return "draft acceptShipRevision refused for agent:review (authority=shipwright, 0 writes)"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Non-shipwright cannot call editMakerKit before ship acceptance (exit 1, no writes)",
      [
        "eval",
        "ship-lance",
        'editMakerKit(store, itemId, { makerKitDigest: "mk-bad", tracksMakerKit: true, recordedMakerKitDigest: "mk-bad" })',
        "--actor",
        "agent:review",
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(
          String(json?.message ?? "").includes("shipwright"),
          `expected shipwright role error, got: ${JSON.stringify(json)}`,
        )
        assertCondition(
          (json?.completedWrites ?? []).length === 0,
          `expected 0 writes, got ${JSON.stringify(json?.completedWrites)}`,
        )
        assertCondition(
          readFileSync(shipYamlPath, "utf8") === draftShipYaml,
          "draft ship record must remain unchanged on editMakerKit failure",
        )
        return "draft editMakerKit refused for agent:review (shipwright helper check, 0 writes)"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Accept ship bp-v1 and record initial cooling judgment -> fresh",
      [
        "eval",
        `acceptShipRevision(store.as("shipwright:kai"), "ship-lance", {
           blueprintDigest: "bp-v1",
           toolDigest: "sim-v1",
           makerKitDigest: "mk-v1",
           simChecker: { passed: true, blueprintDigest: "bp-v1", toolDigest: "sim-v1", tracksMakerKit: true, makerKitDigest: "mk-v1" },
         });
         const q = decideQuestion(store.as("design-owner:sumeet"), "dq-cooling", "Keep twin cooling fins", "Verified against bp-v1 thermal plot");
         ({ status: q.status, fitness: assessQuestionFitness(q, store.view()) })`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.status === "decided", "expected decided")
        assertCondition(json?.result?.fitness?.state === "fresh", "expected fresh fitness")
        return "dq-cooling decided on bp-v1 -> fitness=fresh"
      },
    )

    const acceptedShipYaml = readFileSync(shipYamlPath, "utf8")

    recordEval(
      steps,
      harness,
      repoDir,
      "Non-shipwright cannot call acceptShipRevision after acceptance (exit 1, no writes)",
      [
        "eval",
        "ship-lance",
        `acceptShipRevision(store, itemId, {
           blueprintDigest: "bp-unauthorized",
           toolDigest: "sim-v1",
           makerKitDigest: "mk-v1",
           simChecker: { passed: true, blueprintDigest: "bp-unauthorized", toolDigest: "sim-v1", tracksMakerKit: true, makerKitDigest: "mk-v1" },
         })`,
        "--actor",
        "agent:review",
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(
          String(json?.message ?? "").includes("shipwright"),
          `expected shipwright role error, got: ${JSON.stringify(json)}`,
        )
        assertCondition(
          (json?.completedWrites ?? []).length === 0,
          `expected 0 writes, got ${JSON.stringify(json?.completedWrites)}`,
        )
        assertCondition(
          readFileSync(shipYamlPath, "utf8") === acceptedShipYaml,
          "accepted ship record must remain unchanged on acceptShipRevision failure",
        )
        return "accepted acceptShipRevision refused for agent:review (shipwright helper check, 0 writes)"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Non-shipwright cannot call editMakerKit after acceptance (exit 1, no writes)",
      [
        "eval",
        "ship-lance",
        'editMakerKit(store, itemId, { makerKitDigest: "mk-agent", tracksMakerKit: true, recordedMakerKitDigest: "mk-agent" })',
        "--actor",
        "agent:review",
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(
          String(json?.message ?? "").includes("shipwright"),
          `expected shipwright role error, got: ${JSON.stringify(json)}`,
        )
        assertCondition(
          (json?.completedWrites ?? []).length === 0,
          `expected 0 writes, got ${JSON.stringify(json?.completedWrites)}`,
        )
        assertCondition(
          readFileSync(shipYamlPath, "utf8") === acceptedShipYaml,
          "accepted ship record must remain unchanged on editMakerKit failure",
        )
        return "accepted editMakerKit refused for agent:review (shipwright helper check, 0 writes)"
      },
    )

    // Commit rev1 in Git so git-and-repair can later recover this exact earlier judgment!
    harness.git(repoDir, "add", ".atelier/work")
    harness.git(repoDir, "commit", "-q", "-m", "Record initial Lance cooling judgment on bp-v1")
    const rev1 = harness.git(repoDir, "rev-parse", "HEAD")

    recordEval(
      steps,
      harness,
      repoDir,
      "Advance ship to bp-v2 -> cooling judgment ages to stale without rewriting question",
      [
        "eval",
        `acceptShipRevision(store.as("shipwright:kai"), "ship-lance", {
           blueprintDigest: "bp-v2",
           toolDigest: "sim-v1",
           makerKitDigest: "mk-v1",
           simChecker: { passed: true, blueprintDigest: "bp-v2", toolDigest: "sim-v1", tracksMakerKit: true, makerKitDigest: "mk-v1" },
         });
         const q = store.read(designQuestion, "dq-cooling")!;
         ({ judgments: q.data.judgments.length, fitness: assessQuestionFitness(q, store.view()) })`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.judgments === 1, "question must not have been rewritten")
        assertCondition(json?.result?.fitness?.state === "stale", "expected stale fitness")
        return `fitness=stale (${json.result.fitness.reason})`
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Untracked maker-kit edit makes fitness unknown",
      [
        "eval",
        `editMakerKit(store.as("shipwright:kai"), "ship-lance", {
           makerKitDigest: "mk-v2",
           tracksMakerKit: false,
           recordedMakerKitDigest: null,
         });
         assessQuestionFitness(store.read(designQuestion, "dq-cooling")!, store.view())`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.state === "unknown", "expected unknown fitness")
        return `fitness=unknown (${json.result.reason})`
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Restore maker-kit tracking and re-decide cooling question -> fresh with 2 judgments",
      [
        "eval",
        `editMakerKit(store.as("shipwright:kai"), "ship-lance", {
           makerKitDigest: "mk-v2",
           tracksMakerKit: true,
           recordedMakerKitDigest: "mk-v2",
         });
         const q = decideQuestion(store.as("design-owner:sumeet"), "dq-cooling", "Add third fin for bp-v2", "Rechecked bp-v2 + mk-v2 thermal curve");
         ({ count: q.data.judgments.length, fitness: assessQuestionFitness(q, store.view()) })`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.count === 2, "expected 2 preserved judgments")
        assertCondition(json?.result?.fitness?.state === "fresh", "expected fresh")
        return "re-decided on bp-v2/mk-v2 -> fitness=fresh (2 judgments preserved)"
      },
    )

    harness.git(repoDir, "add", ".atelier/work")
    harness.git(repoDir, "commit", "-q", "-m", "Re-decide Lance cooling on bp-v2 and mk-v2")
    const rev2 = harness.git(repoDir, "rev-parse", "HEAD")

    // Delivery gating + reopen for partial progress
    recordEval(
      steps,
      harness,
      repoDir,
      "Approved code item refuses completion while linked delivery is open (exit 1)",
      [
        "eval",
        `claim(store.as("agent:dev"), "k-1");
         submit(store.as("agent:dev"), "k-1", [{ name: "unit", passed: true }]);
         approve(store.as("reviewer:ada"), "k-1", "Good");
         complete(store.as("agent:dev"), "k-1", "done")`,
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        assertCondition(json?.completedWrites?.length === 3, "claim/submit/approve should persist before refusal")
        return "k-1 stayed approved; refused completion while del-1 is open"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Delivery refuses landing with failing suite (exit 1)",
      [
        "eval",
        "del-1",
        'landDelivery(store, itemId, "int-100", false)',
        "--actor",
        "shipwright:kai",
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        return "delivery refused suitePassed=false invariant"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Land delivery with passing suite, record partial progress, then complete k-1",
      [
        "eval",
        `landDelivery(store.as("shipwright:kai"), "del-1", "int-101", true);
         const reopened = recordProgress(store.as("agent:dev"), "k-1", "compiler landed in int-101");
         claim(store.as("agent:dev"), "k-1");
         submit(store.as("agent:dev"), "k-1", [{ name: "unit", passed: true }]);
         approve(store.as("reviewer:ada"), "k-1", "Runtime wired too");
         const doneItem = complete(store.as("agent:dev"), "k-1", "fully landed");
         ({ reopenedStatus: reopened.status, finalStatus: doneItem.status })`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.reopenedStatus === "open", "expected reopen to open")
        assertCondition(json?.result?.finalStatus === "done", "expected done")
        return "del-1 landed -> k-1 recorded partial progress (open) -> completed (done)"
      },
    )

    return { result: { section: "kiln", ok: true, repoDir, steps }, rev1, rev2 }
  } catch (e) {
    return {
      result: {
        section: "kiln",
        ok: false,
        repoDir,
        steps,
        error: e instanceof Error ? e.message : String(e),
      },
    }
  }
}

// ---------------------------------------------------------------------------
// 3. Journal publishing: referee reports in-state + two acceptance paths
// ---------------------------------------------------------------------------

function runJournalSection(harness: Harness, workRoot: string): SectionResult {
  const steps: StepRecord[] = []
  const repoDir = harness.stageProject(workRoot, "journal")
  try {
    recordEval(
      steps,
      harness,
      repoDir,
      "Submit ms-101 and confirm revision request refuses with 0 reports (exit 1)",
      [
        "eval",
        `collections.manuscript.create({ id: "ms-101", data: newManuscript("Typed Workflows in Practice") });
         submitManuscript(store.as("author:ada"), "ms-101");
         requestRevision(store.as("editor:lin"), "ms-101", "Need reports first")`,
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        const failed = json?.refusal?.failedConditions?.find(
          (c: any) => typeof c.predicate?.boundArgs?.minReports === "number" && c.predicate.boundArgs.minReports >= 1,
        )
        assertCondition(Boolean(failed), "expected atLeastReports refusal with boundArgs.minReports")
        return `refused revise with 0 reports (boundArgs=${JSON.stringify(failed.predicate.boundArgs)})`
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Referee files advisory report without changing state; referee cannot accept (exit 1)",
      [
        "eval",
        "ms-101",
        `const reported = fileReport(store.as("referee:sam"), itemId, "favorable", "Strong empirical study");
         if (reported.status !== "review") throw new Error("expected review");
         acceptManuscript(store.as("referee:sam"), itemId, "Referee trying to accept")`,
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        assertCondition(json?.completedWrites?.length === 1, "report update must persist before accept refusal")
        return "report saved in review; referee accept refused by editor authority"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Path A: revise -> return r2 -> consult referees -> report on r2 -> accept from review",
      [
        "eval",
        "ms-101",
        `requestRevision(store.as("editor:lin"), itemId, "Clarify threat model");
         returnRevision(store.as("author:ada"), itemId, "r2", "Expanded section 4");
         consultReferees(store.as("editor:lin"), itemId, "Checking section 4 with referee 2");
         fileReport(store.as("referee:kim"), itemId, "favorable", "Threat model is clear");
         const done = acceptManuscript(store.as("editor:lin"), itemId, "Accepted after consultation");
         ({ status: done.status, revision: done.data.revision, reports: done.data.reports.length, decisions: done.data.decisions.map(d => d.outcome) })`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.status === "accepted", "expected accepted")
        assertCondition(json?.result?.reports === 2, "expected 2 reports")
        assertCondition(
          JSON.stringify(json?.result?.decisions) === JSON.stringify(["revise", "consult", "accept"]),
          "expected revise, consult, accept decision trail",
        )
        return "ms-101 accepted from review after consultation (2 reports, 3 decision letters)"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Path B: accept ms-102 directly from editor desk after author response",
      [
        "eval",
        `collections.manuscript.create({ id: "ms-102", data: newManuscript("Direct Desk Acceptance") });
         submitManuscript(store.as("author:ada"), "ms-102");
         fileReport(store.as("referee:sam"), "ms-102", "revise", "Minor notation fix");
         requestRevision(store.as("editor:lin"), "ms-102", "Please fix notation");
         returnRevision(store.as("author:ada"), "ms-102", "r2", "Fixed notation in Eq. 2");
         const done = acceptManuscript(store.as("editor:lin"), "ms-102", "Accepted directly from editor desk");
         ({ status: done.status, fromHistory: done.history.at(-1)?.from, decisions: done.data.decisions.length })`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.status === "accepted", "expected accepted")
        assertCondition(json?.result?.fromHistory === "editor", "expected direct editor -> accepted transition")
        return "ms-102 accepted directly from editor -> accepted"
      },
    )

    return { section: "journal", ok: true, repoDir, steps }
  } catch (e) {
    return {
      section: "journal",
      ok: false,
      repoDir,
      steps,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

// ---------------------------------------------------------------------------
// 4. Construction coordination: rostered replies, close, reopen & prior answers
// ---------------------------------------------------------------------------

function runConstructionSection(harness: Harness, workRoot: string): SectionResult {
  const steps: StepRecord[] = []
  const repoDir = harness.stageProject(workRoot, "construction")
  try {
    recordEval(
      steps,
      harness,
      repoDir,
      "Two specialists reply without moving RFI; forged discipline claim refuses (exit 1)",
      [
        "eval",
        `collections.rfi.create({ id: "rfi-01", data: newRfi("Duct clearance at beam B4", "rev-A") });
         reply(store.as("specialist:mep"), "rfi-01", "Can drop duct 50mm");
         reply(store.as("specialist:structural"), "rfi-01", "Beam B4 flange cannot be notched");
         reply(store.as("specialist:mep"), "rfi-01", "Forged structural signoff", "structural")`,
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        assertCondition(json?.completedWrites?.length === 3, "create + 2 valid replies must persist")
        return "2 valid replies persisted in open; forged structural claim refused by roster invariant"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Manager designates reply-2, closes rev-A, and reopens for rev-B preserving prior answer",
      [
        "eval",
        "rfi-01",
        `designate(store.as("manager:pat"), itemId, "reply-2", "Lower duct 50mm; do not notch B4");
         closeRfi(store.as("manager:pat"), itemId);
         const reopened = reopenRfi(store.as("manager:pat"), itemId, "rev-B");
         ({ status: reopened.status, drawing: reopened.data.drawingRevision, designation: reopened.data.designation, preservedAnswers: reopened.data.officialAnswers.length })`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.status === "open", "expected open after reopen")
        assertCondition(json?.result?.drawing === "rev-B", "expected rev-B")
        assertCondition(json?.result?.designation === null, "expected null current designation")
        assertCondition(json?.result?.preservedAnswers === 1, "expected 1 preserved official answer")
        return "closed rev-A -> reopened for rev-B (designation cleared, rev-A answer preserved)"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Closing rev-B without a structural reply on rev-B is refused (exit 1)",
      [
        "eval",
        "rfi-01",
        `reply(store.as("specialist:mep"), itemId, "Rev-B duct rerouted");
         designate(store.as("manager:pat"), itemId, "reply-3", "Approve MEP reroute");
         closeRfi(store.as("manager:pat"), itemId)`,
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        const missingStruct = json?.refusal?.failedConditions?.find(
          (c: any) => c.predicate?.boundArgs?.discipline === "structural",
        )
        assertCondition(Boolean(missingStruct), "expected hasDisciplineReply('structural') refusal")
        return "refused close on rev-B: missing required structural reply"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Structural reply arrives on rev-B and manager closes RFI with both answers preserved",
      [
        "eval",
        "rfi-01",
        `reply(store.as("specialist:structural"), itemId, "Rev-B reroute clears B4");
         const closed = closeRfi(store.as("manager:pat"), itemId);
         ({ status: closed.status, drawings: closed.data.officialAnswers.map(a => a.drawingRevision) })`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.status === "closed", "expected closed")
        assertCondition(
          JSON.stringify(json?.result?.drawings) === JSON.stringify(["rev-A", "rev-B"]),
          `expected [rev-A, rev-B], got ${JSON.stringify(json?.result?.drawings)}`,
        )
        return "closed rev-B with officialAnswers for [rev-A, rev-B]"
      },
    )

    return { section: "construction", ok: true, repoDir, steps }
  } catch (e) {
    return {
      section: "construction",
      ok: false,
      repoDir,
      steps,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

// ---------------------------------------------------------------------------
// 5. Localization: locale authority, placeholders, and derived freshness
// ---------------------------------------------------------------------------

function runLocalizationSection(harness: Harness, workRoot: string): SectionResult {
  const steps: StepRecord[] = []
  const repoDir = harness.stageProject(workRoot, "localization")
  try {
    recordEval(
      steps,
      harness,
      repoDir,
      "Create shared source + fr-FR and ja-JP translations",
      [
        "eval",
        `collections.source.create({ id: "src-welcome", data: { key: "greeting.welcome", text: "Welcome, {name}!", revision: 1 } });
         collections.translation.create({ id: "tr-fr", data: { sourceId: "src-welcome", locale: "fr-FR", text: "Bonjour, {name}!", approvals: [] } });
         collections.translation.create({ id: "tr-ja", data: { sourceId: "src-welcome", locale: "ja-JP", text: "ようこそ、{name}さん！", approvals: [] } });
         store.list().length`,
        "--actor",
        "writer:alex",
        "--json",
      ],
      0,
      (_r, json) => `created ${json?.result} localization items`,
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Wrong-locale reviewer (ja-JP approving fr-FR) is refused (exit 1)",
      [
        "eval",
        "tr-fr",
        'approveTranslation(store, itemId, "Cross-locale attempt")',
        "--actor",
        "reviewer:ja-JP",
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        return "refused wrong-locale reviewer via approvalsMatchLocaleReviewer invariant"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Missing placeholder refuses approval (exit 1)",
      [
        "eval",
        "tr-fr",
        `editTranslation(store.as("translator:fr"), itemId, "Bonjour tout le monde!");
         approveTranslation(store.as("reviewer:fr-FR"), itemId, "Missing {name}")`,
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        return "refused approval missing {name} placeholder"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Approve both locales -> edit fr-FR (only fr-FR stales) -> edit source (both stale)",
      [
        "eval",
        `editTranslation(store.as("translator:fr"), "tr-fr", "Bonjour, {name} !");
         approveTranslation(store.as("reviewer:fr-FR"), "tr-fr", "OK");
         approveTranslation(store.as("reviewer:ja-JP"), "tr-ja", "OK");
         const bothFresh = {
           fr: translationFreshness(store.read(translation, "tr-fr")!, store.view()).state,
           ja: translationFreshness(store.read(translation, "tr-ja")!, store.view()).state,
         };
         editTranslation(store.as("translator:fr"), "tr-fr", "Bienvenue, {name} !");
         const afterLocalEdit = {
           fr: translationFreshness(store.read(translation, "tr-fr")!, store.view()),
           ja: translationFreshness(store.read(translation, "tr-ja")!, store.view()),
         };
         approveTranslation(store.as("reviewer:fr-FR"), "tr-fr", "Approved Bienvenue");
         editSource(store.as("writer:alex"), "src-welcome", "Welcome back, {name}!");
         const afterSourceEdit = {
           fr: translationFreshness(store.read(translation, "tr-fr")!, store.view()),
           ja: translationFreshness(store.read(translation, "tr-ja")!, store.view()),
           frHistoryCount: store.read(translation, "tr-fr")!.data.approvals.length,
           jaHistoryCount: store.read(translation, "tr-ja")!.data.approvals.length,
         };
         ({ bothFresh, afterLocalEdit, afterSourceEdit })`,
        "--json",
      ],
      0,
      (_r, json) => {
        const res = json?.result
        assertCondition(res?.bothFresh?.fr === "fresh" && res?.bothFresh?.ja === "fresh", "expected both fresh")
        assertCondition(
          res?.afterLocalEdit?.fr?.state === "stale" &&
            res?.afterLocalEdit?.fr?.localTextChanged === true &&
            res?.afterLocalEdit?.ja?.state === "fresh",
          "local fr-FR edit should stale only fr-FR",
        )
        assertCondition(
          res?.afterSourceEdit?.fr?.state === "stale" &&
            res?.afterSourceEdit?.fr?.sourceChanged === true &&
            res?.afterSourceEdit?.ja?.state === "stale" &&
            res?.afterSourceEdit?.ja?.sourceChanged === true,
          "shared source edit should stale both locales without rewriting them",
        )
        assertCondition(
          res?.afterSourceEdit?.frHistoryCount === 2 && res?.afterSourceEdit?.jaHistoryCount === 1,
          "prior approvals must remain readable",
        )
        return "fr-FR local edit staled only fr-FR; source edit staled both while preserving approvals"
      },
    )

    return { section: "localization", ok: true, repoDir, steps }
  } catch (e) {
    return {
      section: "localization",
      ok: false,
      repoDir,
      steps,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

// ---------------------------------------------------------------------------
// 6. Film production: unique take numbers, append-by-convention helper, and exact earlier take selection
// ---------------------------------------------------------------------------

function runFilmSection(harness: Harness, workRoot: string): SectionResult {
  const steps: StepRecord[] = []
  const repoDir = harness.stageProject(workRoot, "film")
  try {
    recordEval(
      steps,
      harness,
      repoDir,
      "Submit takes 1..4; duplicate take number 3 is refused (exit 1)",
      [
        "eval",
        `collections.shot.create({ id: "sh-042", data: { shotCode: "SH042", takes: [], selection: null } });
         submitTake(store.as("artist:maya"), "sh-042", { takeNumber: 1, mediaUri: "s3://studio/sh042/t1.exr", mediaDigest: "sha256:t1", qcStatus: "passed", notes: "Initial lighting" });
         submitTake(store.as("artist:maya"), "sh-042", { takeNumber: 2, mediaUri: "s3://studio/sh042/t2.exr", mediaDigest: "sha256:t2", qcStatus: "passed", notes: "Warmer key" });
         submitTake(store.as("artist:maya"), "sh-042", { takeNumber: 3, mediaUri: "s3://studio/sh042/t3.exr", mediaDigest: "sha256:t3", qcStatus: "passed", notes: "Crisp rim light" });
         submitTake(store.as("artist:maya"), "sh-042", { takeNumber: 4, mediaUri: "s3://studio/sh042/t4.exr", mediaDigest: "sha256:t4", qcStatus: "pending", notes: "Alt camera shake" });
         submitTake(store.as("artist:maya"), "sh-042", { takeNumber: 3, mediaUri: "s3://studio/sh042/t3-dup.exr", mediaDigest: "sha256:dup", qcStatus: "passed", notes: "Duplicate" })`,
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        assertCondition(json?.completedWrites?.length === 5, "create + 4 takes must persist")
        return "takes 1..4 saved; duplicate take 3 refused by uniqueTakeNumbers invariant"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Artist cannot select take (exit 1)",
      [
        "eval",
        "sh-042",
        'selectTake(store, itemId, 3, "Artist attempt")',
        "--actor",
        "artist:maya",
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        return "artist selection refused by supervisor authority"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Supervisor cannot select nonexistent take 99 (exit 1)",
      [
        "eval",
        "sh-042",
        'selectTake(store, itemId, 99, "Does not exist")',
        "--actor",
        "supervisor:lee",
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        return "nonexistent take 99 refused by selectionMatchesExistingTake invariant"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Supervisor selects earlier take 3 while take 4 exists (exit 0)",
      [
        "eval",
        "sh-042",
        'selectTake(store, itemId, 3, "Take 3 rim light beats take 4 camera shake")',
        "--actor",
        "supervisor:lee",
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.status === "selected", "expected selected")
        assertCondition(json?.result?.data?.selection?.takeNumber === 3, "expected take 3")
        assertCondition(json?.result?.data?.takes?.length === 4, "expected all 4 takes preserved")
        return "selected take 3 (sha256:t3) while take 4 remains recorded"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Next process recovers exact take 3 pointer and rationale",
      ["eval", "sh-042", "({ selection: item.data.selection, takeCount: item.data.takes.length })", "--json"],
      0,
      (_r, json) => {
        const sel = json?.result?.selection
        assertCondition(
          sel?.takeNumber === 3 &&
            sel?.mediaDigest === "sha256:t3" &&
            sel?.selectedBy === "supervisor:lee",
          `unexpected selection: ${JSON.stringify(sel)}`,
        )
        return `recovered take ${sel.takeNumber} (${sel.mediaDigest}) with rationale`
      },
    )

    return { section: "film", ok: true, repoDir, steps }
  } catch (e) {
    return {
      section: "film",
      ok: false,
      repoDir,
      steps,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

// ---------------------------------------------------------------------------
// 7. Changed rule: edit atelier.ts -> actual refusal + evidence -> recovery
// ---------------------------------------------------------------------------

function runRuleChangeSection(harness: Harness, workRoot: string): SectionResult {
  const steps: StepRecord[] = []
  const repoDir = harness.stageProject(workRoot, "journal", { dirName: "journal-rule-change" })
  try {
    recordEval(
      steps,
      harness,
      repoDir,
      "Seed manuscript ms-rule in review with 1 referee report",
      [
        "eval",
        `collections.manuscript.create({ id: "ms-rule", data: newManuscript("Rule Change Demo") });
         submitManuscript(store.as("author:ada"), "ms-rule");
         fileReport(store.as("referee:sam"), "ms-rule", "revise", "First report on r1")`,
        "--json",
      ],
      0,
      (_r, json) => `ms-rule in review with ${json?.result?.data?.reports?.length} report`,
    )

    // Edit accepted atelier.ts on master: require 2 reports before requesting revision
    const atelierPath = join(repoDir, "atelier.ts")
    const before = readFileSync(atelierPath, "utf8")
    const after = before.replace(
      "      description: \"Request an author revision once sufficient referee reports exist.\",\n      by: editorRole,\n      requires: atLeastReports(1),",
      "      description: \"Request an author revision once sufficient referee reports exist.\",\n      by: editorRole,\n      requires: atLeastReports(2),",
    )
    assertCondition(after !== before, "expected journal/atelier.ts to contain review->revision atLeastReports(1)")
    writeFileSync(atelierPath, after, "utf8")
    harness.git(repoDir, "add", "atelier.ts")
    harness.git(repoDir, "commit", "-q", "-m", "Require 2 referee reports before revision")

    recordEval(
      steps,
      harness,
      repoDir,
      "Inspect ms-rule after rule change: review->revision is blocked with live evidence",
      ["eval", "ms-rule", "inspect()", "--actor", "editor:lin", "--json"],
      0,
      (_r, json) => {
        const edge = json?.result?.transitions?.find((t: any) => t.to === "revision")
        assertCondition(edge?.status === "blocked", `expected blocked, got ${edge?.status}`)
        const failed = edge?.failedConditions?.[0]
        assertCondition(failed?.predicate?.boundArgs?.minReports === 2, "expected boundArgs minReports=2")
        assertCondition(
          String(failed?.predicate?.text ?? "").includes("currentReports"),
          "expected runtime predicate text",
        )
        assertCondition(
          failed?.evidence?.itemFields?.reports?.length === 1,
          "expected live evidence showing 1 report",
        )
        return `inspect reports blocked: boundArgs={minReports:2}, observed reports=1`
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Attempt requestRevision with 1 report -> actual CLI refusal with evidence (exit 1)",
      [
        "eval",
        "ms-rule",
        'requestRevision(store, itemId, "Expand methods")',
        "--actor",
        "editor:lin",
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        const failed = json?.refusal?.failedConditions?.[0]
        assertCondition(failed?.predicate?.boundArgs?.minReports === 2, "expected boundArgs minReports=2")
        assertCondition(
          failed?.evidence?.itemFields?.reports?.length === 1,
          "expected live evidence showing 1 report",
        )
        return `refused (exit 1): boundArgs={minReports:2}, evidence.reports=1`
      },
    )

    // Also verify human-readable text output exits 1 and surfaces the refusal
    recordEval(
      steps,
      harness,
      repoDir,
      "Verify non-JSON text refusal exits 1 with diagnostic output",
      ["eval", "ms-rule", 'requestRevision(store, itemId, "Expand methods")', "--actor", "editor:lin"],
      1,
      (r) => {
        const combined = r.out + r.err
        assertCondition(combined.toLowerCase().includes("refused"), `expected refusal text, got: ${combined}`)
        return "text refusal output verified (exit 1)"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Recovery: second referee files report and editor requests revision (exit 0)",
      [
        "eval",
        "ms-rule",
        `fileReport(store.as("referee:kim"), itemId, "revise", "Second report on r1");
         const revised = requestRevision(store.as("editor:lin"), itemId, "Expand methods per two reports");
         ({ status: revised.status, reports: revised.data.reports.length })`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.status === "revision", "expected revision after recovery")
        assertCondition(json?.result?.reports === 2, "expected 2 reports")
        return "recovered -> revision with 2 referee reports"
      },
    )

    return { section: "rule-change", ok: true, repoDir, steps }
  } catch (e) {
    return {
      section: "rule-change",
      ok: false,
      repoDir,
      steps,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

// ---------------------------------------------------------------------------
// 8. Fresh checkout: Git recovery of earlier judgment + definition change & manual repair
// ---------------------------------------------------------------------------

function runGitAndRepairSection(
  harness: Harness,
  workRoot: string,
  kilnInfo?: { readonly repoDir: string; readonly rev1: string; readonly rev2: string },
): SectionResult {
  const steps: StepRecord[] = []
  const repairRepo = harness.stageProject(workRoot, "journal", { dirName: "fresh-repair" })
  try {
    // Part A: Fresh clone recovering an earlier judgment from Git history
    let sourceKilnDir = kilnInfo?.repoDir
    let rev1 = kilnInfo?.rev1
    if (!sourceKilnDir || !rev1) {
      const standaloneKiln = runKilnSection(harness, workRoot)
      assertCondition(standaloneKiln.result.ok && Boolean(standaloneKiln.rev1), "failed to seed Kiln history")
      sourceKilnDir = standaloneKiln.result.repoDir
      rev1 = standaloneKiln.rev1!
    }

    const freshClone = join(workRoot, "fresh-kiln-clone")
    harness.git(workRoot, "clone", "-q", sourceKilnDir, freshClone)
    harness.git(freshClone, "config", "--local", "atelier.base", "master")
    const trustClone = harness.atelier(freshClone, ["trust"])
    assertCondition(trustClone.code === 0, `atelier trust failed in fresh clone: ${trustClone.err}${trustClone.out}`)

    const historicalYaml = harness.git(freshClone, "show", `${rev1}:.atelier/work/dq-cooling/item.yaml`)
    const parsedEarlier = parseRecordText(historicalYaml)
    assertCondition(parsedEarlier.ok, `failed to parse historical YAML`)
    const earlierData = parsedEarlier.ok
      ? (parsedEarlier.record.data as { readonly judgments?: readonly any[] })
      : {}
    const earlierJudgments = earlierData.judgments ?? []
    assertCondition(
      earlierJudgments.length === 1 &&
        earlierJudgments[0]?.blueprintDigest === "bp-v1" &&
        earlierJudgments[0]?.decidedBy === "design-owner:sumeet",
      `unexpected historical judgment: ${JSON.stringify(earlierJudgments)}`,
    )
    recordEval(
      steps,
      harness,
      freshClone,
      "Fresh clone reads committed HEAD via eval and recovers earlier bp-v1 judgment from Git",
      [
        "eval",
        "dq-cooling",
        "({ headJudgments: item.data.judgments.length, latestBlueprint: item.data.judgments.at(-1)?.blueprintDigest, fitness: assessQuestionFitness(item, store.view()).state })",
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.headJudgments === 2, "expected 2 judgments at HEAD")
        assertCondition(json?.result?.latestBlueprint === "bp-v2", "expected bp-v2 at HEAD")
        assertCondition(json?.result?.fitness === "fresh", "expected fresh at HEAD")
        return `HEAD has 2 judgments (bp-v2, fresh); git show ${rev1.slice(0, 8)} recovered earlier bp-v1 judgment by ${earlierJudgments[0].decidedBy}`
      },
    )

    // Part B: Accepted definition change removes occupied `revision` state -> inspectable, writes refused -> manual repair -> resumes
    recordEval(
      steps,
      harness,
      repairRepo,
      "Move ms-repair into `revision` state before definition change",
      [
        "eval",
        `collections.manuscript.create({ id: "ms-repair", data: newManuscript("Definition Change Survival"), body: "Preserved manuscript notes." });
         submitManuscript(store.as("author:ada"), "ms-repair");
         fileReport(store.as("referee:sam"), "ms-repair", "revise", "Clarify figures");
         requestRevision(store.as("editor:lin"), "ms-repair", "Please clarify figures")`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.status === "revision", "expected revision")
        return "ms-repair occupying `revision` with body prose"
      },
    )

    // Remove the `revision` state and its two transitions from accepted master's atelier.ts
    const atelierPath = join(repairRepo, "atelier.ts")
    const orig = readFileSync(atelierPath, "utf8")
    const trimmed = orig
      .replace(
        '    revision: {\n      description: "Author is revising the manuscript after an editorial revision request.",\n    },\n',
        "",
      )
      .replace("const { draft, review, revision, editor, accepted } = manuscriptModel.states", "const { draft, review, editor, accepted } = manuscriptModel.states")
      .replace(
        `    {
      from: review,
      to: revision,
      description: "Request an author revision once sufficient referee reports exist.",
      by: editorRole,
      requires: atLeastReports(1),
    },
    {
      from: revision,
      to: editor,
      description: "Return a new manuscript revision accompanied by a response letter.",
      by: author,
    },\n`,
        "",
      )
      .replace(
        `export function requestRevision(store: ProjectStore<any>, id: string, letter: string) {
  const current = store.read(manuscript, id)
  if (!current) throw new Error(\`Manuscript "\${id}" does not exist.\`)
  return store.transition(id, revision, withDecision(current.data, store.actor, "revise", letter))
}\n\n`,
        "",
      )
    assertCondition(trimmed !== orig && !trimmed.includes("to: revision"), "failed to remove revision state from journal/atelier.ts")
    writeFileSync(atelierPath, trimmed, "utf8")
    harness.git(repairRepo, "add", "atelier.ts")
    harness.git(repairRepo, "commit", "-q", "-m", "Remove revision state from accepted workflow")

    recordEval(
      steps,
      harness,
      repairRepo,
      "Removed occupied state stays inspectable with raw data, prose, and unknown_state problem",
      ["eval", "ms-repair", "inspect()", "--json"],
      0,
      (_r, json) => {
        const res = json?.result
        assertCondition(res?.valid === false, "expected valid: false")
        assertCondition(
          res?.problems?.some((p: any) => p.kind === "unknown_state"),
          `expected unknown_state problem: ${JSON.stringify(res?.problems)}`,
        )
        assertCondition(
          res?.raw?.body?.includes("Preserved manuscript notes."),
          "expected prose body preserved",
        )
        return `inspect valid=false, problem=unknown_state, preserved title + prose`
      },
    )

    recordEval(
      steps,
      harness,
      repairRepo,
      "Writes on invalid record are refused until manually repaired (exit 1)",
      [
        "eval",
        "ms-repair",
        'store.update(itemId, { title: "Should fail before repair" })',
        "--json",
      ],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "refusal", `expected refusal, got ${json?.kind}`)
        return `write refused while invalid: ${json.message}`
      },
    )

    // Manual repair of `.atelier/work/ms-repair/item.yaml`
    const itemYamlPath = join(repairRepo, ".atelier/work/ms-repair/item.yaml")
    const brokenYaml = readFileSync(itemYamlPath, "utf8")
    assertCondition(brokenYaml.includes("status: revision"), "expected status: revision in item.yaml")
    writeFileSync(itemYamlPath, brokenYaml.replace("status: revision", "status: review"), "utf8")

    recordEval(
      steps,
      harness,
      repairRepo,
      "After manual repair to `review`, inspect is valid and workflow resumes (exit 0)",
      [
        "eval",
        "ms-repair",
        `const before = inspect();
         const acceptedItem = acceptManuscript(store.as("editor:lin"), itemId, "Accepted after manual repair");
         ({ validBefore: before.valid, finalStatus: acceptedItem.status, body: acceptedItem.body })`,
        "--json",
      ],
      0,
      (_r, json) => {
        assertCondition(json?.result?.validBefore === true, "expected valid after manual repair")
        assertCondition(json?.result?.finalStatus === "accepted", "expected accepted")
        assertCondition(
          json?.result?.body?.includes("Preserved manuscript notes."),
          "expected prose preserved after repair",
        )
        return "repaired item validated and transitioned review -> accepted with prose intact"
      },
    )

    return { section: "git-and-repair", ok: true, repoDir: repairRepo, steps }
  } catch (e) {
    return {
      section: "git-and-repair",
      ok: false,
      repoDir: repairRepo,
      steps,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

// ---------------------------------------------------------------------------
// 9. Unconverted v3 repository compatibility with ordinary CLI
// ---------------------------------------------------------------------------

function runV3CompatSection(harness: Harness, workRoot: string): SectionResult {
  const steps: StepRecord[] = []
  const repoDir = join(workRoot, "unconverted-v3")
  try {
    harness.initRepo(repoDir, { anchor: true })
    writeRel(repoDir, "atelier.ts", `import { defineProject } from "atelier"\n\nexport default defineProject({ slug: "legacy", base: "master" })\n`)
    harness.git(repoDir, "config", "--local", "atelier.trust", "true")
    writeRel(
      repoDir,
      ".atelier/items/legacy-a1b2/item.md",
      `---
schema: atelier.item
schema_version: 3
id: legacy-a1b2
title: Keep ordinary v3 repositories working
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-14T12:00:00Z
---

## Goal

Verify ordinary v3 commands keep working without converting to workflow items.

## Ready for review

- [ ] Ordinary status, list, show, check, and start work on v3 records

## Scope

Unconverted v3 repository compatibility check.
`,
    )
    harness.git(repoDir, "add", ".")
    harness.git(repoDir, "commit", "-q", "-m", "Initial unconverted v3 repository")

    recordEval(
      steps,
      harness,
      repoDir,
      "Ordinary `atelier status --json` reads unconverted v3 item",
      ["status", "--json", "--thread", "agent:v3"],
      0,
      (_r, json) => {
        const startable = (json?.startable ?? []).map((e: any) => e.id)
        assertCondition(startable.includes("legacy-a1b2"), `expected legacy-a1b2 startable, got ${JSON.stringify(startable)}`)
        return `status --json startable=${JSON.stringify(startable)}`
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Ordinary `atelier list`, `show`, and `check` pass on v3 records",
      ["check"],
      0,
      () => {
        const listRes = harness.atelier(repoDir, ["list"])
        const showRes = harness.atelier(repoDir, ["show", "legacy-a1b2"])
        assertCondition(listRes.code === 0 && listRes.out.includes("legacy-a1b2"), "atelier list failed")
        assertCondition(showRes.code === 0 && showRes.out.includes("Keep ordinary v3 repositories working"), "atelier show failed")
        return "check, list, and show exited 0"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "Ordinary `atelier start legacy-a1b2` claims v3 item without creating .atelier/work",
      ["start", "legacy-a1b2", "--thread", "agent:v3"],
      0,
      () => {
        assertCondition(!existsSync(join(repoDir, ".atelier/work")), ".atelier/work must not be created by v3 commands")
        const branchExists = harness.git(repoDir, "rev-parse", "--verify", "refs/heads/legacy-a1b2")
        assertCondition(Boolean(branchExists), "expected v3 branch legacy-a1b2")
        return "claimed legacy-a1b2 on v3 branch; .atelier/work absent"
      },
    )

    recordEval(
      steps,
      harness,
      repoDir,
      "`atelier eval` on unconverted v3 repo exits 1 (no workflows) and leaves repo untouched",
      ["eval", "store.list()", "--json"],
      1,
      (_r, json) => {
        assertCondition(json?.kind === "load_error", `expected load_error, got ${json?.kind}`)
        assertCondition(!existsSync(join(repoDir, ".atelier/work")), ".atelier/work must remain absent")
        return "eval refused, since atelier.ts has no workflows; v3 repository untouched"
      },
    )

    return { section: "v3-compat", ok: true, repoDir, steps }
  } catch (e) {
    return {
      section: "v3-compat",
      ok: false,
      repoDir,
      steps,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

// ---------------------------------------------------------------------------
// Public entry point & CLI
// ---------------------------------------------------------------------------

export function runExamples(options: {
  readonly sections?: readonly SectionName[]
  readonly bin?: string
  readonly keep?: boolean
} = {}): RunSummary {
  const harness = new Harness(options.bin ?? process.env.ATELIER_BIN)
  const workRoot = mkdtempSync(join(tmpdir(), "atelier-examples-"))
  const requested = options.sections && options.sections.length > 0 ? options.sections : ALL_SECTIONS
  const results: SectionResult[] = []
  let kilnInfo: { readonly repoDir: string; readonly rev1: string; readonly rev2: string } | undefined

  try {
    for (const section of requested) {
      switch (section) {
        case "atelier":
          results.push(runAtelierSection(harness, workRoot))
          break
        case "kiln": {
          const kiln = runKilnSection(harness, workRoot)
          results.push(kiln.result)
          if (kiln.result.ok && kiln.rev1 && kiln.rev2) {
            kilnInfo = { repoDir: kiln.result.repoDir, rev1: kiln.rev1, rev2: kiln.rev2 }
          }
          break
        }
        case "journal":
          results.push(runJournalSection(harness, workRoot))
          break
        case "construction":
          results.push(runConstructionSection(harness, workRoot))
          break
        case "localization":
          results.push(runLocalizationSection(harness, workRoot))
          break
        case "film":
          results.push(runFilmSection(harness, workRoot))
          break
        case "rule-change":
          results.push(runRuleChangeSection(harness, workRoot))
          break
        case "git-and-repair":
          results.push(runGitAndRepairSection(harness, workRoot, kilnInfo))
          break
        case "v3-compat":
          results.push(runV3CompatSection(harness, workRoot))
          break
      }
    }
  } finally {
    if (!options.keep) {
      rmSync(workRoot, { recursive: true, force: true })
    }
  }

  return {
    ok: results.every((r) => r.ok),
    cli: harness.cliCmd,
    workRoot,
    kept: Boolean(options.keep),
    sections: results,
  }
}

function parseArgs(argv: readonly string[]) {
  let json = false
  let keep = false
  let bin: string | undefined
  const sections: SectionName[] = []

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === "--json") {
      json = true
    } else if (arg === "--keep") {
      keep = true
    } else if (arg === "--bin") {
      const next = argv[++i]
      if (!next) throw new Error("--bin requires a path")
      bin = next
    } else if (arg === "--project" || arg === "--section") {
      const next = argv[++i] as SectionName | undefined
      if (!next || !ALL_SECTIONS.includes(next)) {
        throw new Error(`Unknown section "${next ?? ""}". Valid: ${ALL_SECTIONS.join(", ")}`)
      }
      sections.push(next)
    } else if (arg === "-h" || arg === "--help") {
      console.log(`Usage: bun examples/run.ts [--json] [--project <name>] [--bin <path>] [--keep]

Sections: ${ALL_SECTIONS.join(", ")}`)
      process.exit(0)
    } else {
      throw new Error(`Unknown option "${arg}". Use --help for usage.`)
    }
  }
  return { json, keep, bin, sections }
}

if (import.meta.main) {
  let parsed: ReturnType<typeof parseArgs>
  try {
    parsed = parseArgs(process.argv.slice(2))
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    process.exit(2)
  }

  const summary = runExamples(parsed)
  if (parsed.json) {
    console.log(JSON.stringify(summary, null, 2))
  } else {
    console.log(`CLI: ${summary.cli.join(" ")}`)
    for (const sec of summary.sections) {
      const mark = sec.ok ? "PASS" : "FAIL"
      console.log(`\n[${mark}] ${sec.section} (${sec.steps.length} steps)`)
      for (const step of sec.steps) {
        const sMark = step.ok ? "ok" : "FAIL"
        console.log(`  - [${sMark}] (exit ${step.exitCode}) ${step.label}: ${step.summary}`)
        if (!step.ok) {
          if (step.failedConditions && step.failedConditions.length > 0) {
            console.log(`      failedConditions: ${JSON.stringify(step.failedConditions)}`)
          } else if (step.outputExcerpt) {
            console.log(`      output: ${step.outputExcerpt}`)
          }
        }
      }
      if (sec.error) {
        console.log(`  error: ${sec.error}`)
      }
    }
    const totalSteps = summary.sections.reduce((acc, s) => acc + s.steps.length, 0)
    const passedSections = summary.sections.filter((s) => s.ok).length
    console.log(
      `\nSummary: ${passedSections}/${summary.sections.length} sections passed (${totalSteps} CLI checks).`,
    )
    if (summary.kept) {
      console.log(`Kept isolated repositories at: ${summary.workRoot}`)
    }
  }
  process.exit(summary.ok ? 0 : 1)
}
