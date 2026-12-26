// The runner of negative controls, as packages/server/test/controls.ts runs
// its own: it removes each guard in turn, runs the test files that guard
// names with --bail, and puts the guard back. Every guard must make one of
// its files fail when removed; the run exits non-zero naming any that does
// not.
//
// Each guard runs only the files that cover it, so a run costs about one
// file per guard. This cannot pass falsely: a guard that names the wrong
// file fails, since no test fails when it is removed. Before any guard is
// removed, every file named must be an existing `*.test.ts`, and each
// distinct set of files and filter a guard names must pass when run exactly
// as the guard runs it. A guard counts as caught only when its run exits 1
// and Bun's JUnit report records at least one named test failing
// (`failedTests` in packages/server/test/failures.ts, whose own controls test
// it), so a runner error, a module that does not load, a hook that throws or
// a signal is never a catch. Each guard's text must be in its file exactly
// once. Guards run one at a time, since each edits the shared source tree.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { failedTests } from "../../server/test/failures.ts"

/** A guard: its name, its file, the text that guards, that text with the guard removed, the test files that fail without it, and a `-t` filter of their tests. */
export interface Guard {
  readonly name: string
  readonly file: string
  readonly guarded: string
  readonly removed: string
  readonly tests: readonly string[]
  readonly filter?: string
}

/** Runs the controls of `guards`, whose files and tests are relative to `here`; with `textsOnly`, only checks each guard's text is in its file once. Exits non-zero on any miss. */
export function runControls(here: string, guards: readonly Guard[], textsOnly = process.argv.includes("--texts")): void {
  const missed: string[] = []
  const reports = mkdtempSync(join(tmpdir(), "controls-"))
  process.on("exit", () => rmSync(reports, { recursive: true, force: true }))

  /** Runs `tests` as a guard does: exit status, and how many named tests Bun's JUnit report records as failed. */
  const runTests = (tests: readonly string[], filter: string | undefined) => {
    const report = join(reports, "report.xml")
    rmSync(report, { force: true })
    const p = Bun.spawnSync(["bun", "test", "--bail", "--reporter=junit", `--reporter-outfile=${report}`, ...(filter ? ["-t", filter] : []), ...tests], { cwd: here, stdout: "ignore", stderr: "ignore" })
    // No report, as when a module does not load, records no test failing.
    return { code: p.exitCode, failed: existsSync(report) ? failedTests(readFileSync(report, "utf8")).length : 0 }
  }
  const key = (g: Guard) => JSON.stringify([g.tests, g.filter ?? null])

  for (const g of guards) {
    const count = readFileSync(join(here, g.file), "utf8").split(g.guarded).length - 1
    if (count !== 1) missed.push(`${g.name}: its text is in ${g.file} ${count} times, not once`)
    if (!g.tests.length) missed.push(`${g.name}: it names no test file`)
  }
  for (const t of new Set(guards.flatMap((g) => g.tests)))
    if (!t.endsWith(".test.ts") || !existsSync(join(here, t))) missed.push(`${t} is named by a guard and is not an existing *.test.ts file`)
  if (!missed.length && !textsOnly)
    for (const k of new Set(guards.map(key))) {
      const [tests, filter] = JSON.parse(k) as [string[], string | null]
      const r = runTests(tests, filter ?? undefined)
      if (r.code !== 0 || r.failed !== 0) missed.push(`${tests.join(", ")}${filter ? ` -t ${filter}` : ""} do not pass with every guard in place (exit ${r.code}, ${r.failed} failed), so they would catch anything`)
    }
  if (missed.length || textsOnly) {
    if (missed.length) {
      console.error(missed.join("\n"))
      process.exit(1)
    }
    console.log(`Every one of the ${guards.length} guards' texts is in its file once.`)
    return
  }

  const started = Date.now()
  for (const g of guards) {
    const file = join(here, g.file)
    const text = readFileSync(file, "utf8")
    writeFileSync(file, text.replace(g.guarded, g.removed))
    let caught: boolean
    try {
      const r = runTests(g.tests, g.filter)
      caught = r.code === 1 && r.failed > 0
    } finally {
      writeFileSync(file, text)
    }
    console.log(`${caught ? "caught" : "MISSED"}: ${g.name}`)
    if (!caught) missed.push(`${g.name}: no test in ${g.tests.join(", ")}${g.filter ? ` -t ${g.filter}` : ""} fails without it`)
  }
  if (missed.length) {
    console.error(`\n${missed.length} guard(s) not covered:\n${missed.map((m) => `- ${m}`).join("\n")}`)
    process.exit(1)
  }
  console.log(`\nEvery one of the ${guards.length} guards is caught by a test, in ${Math.round((Date.now() - started) / 1000)}s.`)
}
