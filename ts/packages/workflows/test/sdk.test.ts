// `registerSdk` registers for a whole process, so each order of calls gets
// one of its own, started outside the workspace, whose packages would
// otherwise answer the imports.
import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const dir = mkdtempSync(join(tmpdir(), "atelier-sdk-test-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

test.each([
  ["the project's modules, then the kinds", [false, true]],
  ["the kinds, then the project's modules", [true, false]],
  ["both at once", [[false, true]]],
])("%s: every module is supplied", (_what, calls) => {
  writeFileSync(join(dir, "uses.ts"), 'import { defineProject } from "atelier"\nimport { Effect } from "effect"\nimport * as kinds from "@atelier/workflows"\nconsole.log(typeof defineProject, typeof Effect.succeed, Object.keys(kinds).length > 0)\n')
  writeFileSync(join(dir, "run.ts"), `import { registerSdk } from ${JSON.stringify(join(import.meta.dir, "../src/sdk.ts"))}\nfor (const c of ${JSON.stringify(calls)}) await Promise.all([c].flat().map(registerSdk))\nawait import("./uses.ts")\n`)
  const p = Bun.spawnSync([process.execPath, "--no-install", "run.ts"], { cwd: dir, stdout: "pipe", stderr: "pipe" })
  expect(p.stderr.toString()).toBe("")
  expect(p.stdout.toString()).toBe("function function true\n")
})
