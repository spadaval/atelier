// The negative controls count only a named test failing (failures.ts). Each
// fixture under fixtures/hooks/ runs in Bun itself, so these follow Bun's own
// output: a throwing hook, top-level or nested, fails the run and names no test.
import { describe, expect, test } from "bun:test"
import { join } from "node:path"
import { failedTests } from "./failures.ts"

function run(fixture: string): { code: number | null; out: string } {
  const p = Bun.spawnSync(["bun", "test", `./test/fixtures/hooks/${fixture}`], { cwd: join(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe" })
  return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() }
}

describe("a failed test, as the negative controls count it", () => {
  for (const hook of ["before", "after"])
    for (const where of ["top", "nested"])
      test(`a throwing ${hook}All hook, ${where === "top" ? "at the top level" : "inside suites"}, is no named test failing`, () => {
        const r = run(`${hook}-${where}.fixture.ts`)
        // Bun fails the run and reports the hook as a test, so a count of failures alone would call it caught.
        expect(r.code).toBe(1)
        expect(r.out).toMatch(/^\(fail\) (.* > )?\(unnamed\)/m)
        expect(failedTests(r.out)).toEqual([])
      })

  test("a named test failing counts, at the top level and inside suites", () => {
    const r = run("named.fixture.ts")
    expect(r.code).toBe(1)
    expect(failedTests(r.out).sort()).toEqual(["outer > inner > nested fails", "top fails"])
  })
})
