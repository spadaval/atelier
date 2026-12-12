// The negative controls count only a named test failing (failures.ts), read
// from Bun's JUnit report. Each fixture under fixtures/hooks/ runs in Bun
// itself, so these follow Bun's own output: a throwing hook, top-level or
// nested, fails the run and names no test, and neither does an exception
// message that reads like a report of failed tests.
import { afterAll, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { failedTests } from "./failures.ts"

const reports = mkdtempSync(join(tmpdir(), "desk-failures-"))
afterAll(() => rmSync(reports, { recursive: true, force: true }))

function run(fixture: string): { code: number | null; console: string; failed: string[] } {
  const report = join(reports, `${fixture}.xml`)
  const p = Bun.spawnSync(["bun", "test", "--bail", "--reporter=junit", `--reporter-outfile=${report}`, `./test/fixtures/hooks/${fixture}`], { cwd: join(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe" })
  return { code: p.exitCode, console: p.stdout.toString() + p.stderr.toString(), failed: existsSync(report) ? failedTests(readFileSync(report, "utf8")) : [] }
}

describe("a failed test, as the negative controls count it", () => {
  for (const hook of ["before", "after"])
    for (const where of ["top", "nested"])
      test(`a throwing ${hook}All hook, ${where === "top" ? "at the top level" : "inside suites"}, is no named test failing`, () => {
        const r = run(`${hook}-${where}.fixture.ts`)
        // Bun fails the run and reports the hook as a test, so a count of failures alone would call it caught.
        expect(r.code).toBe(1)
        expect(r.console).toMatch(/^\(fail\) (.* > )?\(unnamed\)/m)
        expect(r.failed).toEqual([])
      })

  test("an exception message that reads like failed tests is no named test failing", () => {
    const r = run("diagnostic.fixture.ts")
    expect(r.code).toBe(1)
    // The console shows the message's line as a failed test; the report does not.
    expect(r.console).toMatch(/^\(fail\) fixture preparation$/m)
    expect(r.failed).toEqual([])
  })

  test("a named test failing counts, at the top level and inside suites", () => {
    // Without --bail the run reaches both.
    const report = join(reports, "named-all.xml")
    const p = Bun.spawnSync(["bun", "test", "--reporter=junit", `--reporter-outfile=${report}`, "./test/fixtures/hooks/named.fixture.ts"], { cwd: join(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe" })
    expect(p.exitCode).toBe(1)
    expect(failedTests(readFileSync(report, "utf8")).sort()).toEqual(["nested fails", "top fails"])
    expect(run("named.fixture.ts").failed).toEqual(["top fails"])
  })

  test("a report's escaped name is read as the test's name", () => {
    expect(failedTests('<testcase name="a &amp; b &lt;c&gt; &#10;d"><failure message="x"/></testcase><testcase name="ok"></testcase><testcase name="e"><error/></testcase>')).toEqual(["a & b <c> \nd", "e"])
  })
})
