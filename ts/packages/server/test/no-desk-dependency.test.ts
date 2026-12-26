// The server must build and run with no file under desk/, so that the web app
// can be deleted without touching it (mission atelier-5t88). The app reads
// the server's response types from ts/; this holds the other direction shut:
// no file under ts/ imports from desk/, and no manifest or tsconfig names it.
import { expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"

const TS = resolve(import.meta.dir, "../../..")
const DESK = resolve(TS, "../desk")

/** Every source, manifest and tsconfig under `dir`, without what installs and builds write. */
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return e.name === "node_modules" || e.name === "dist" ? [] : files(join(dir, e.name))
    return /\.([cm]?[jt]sx?)$|^(package|tsconfig.*)\.json$/.test(e.name) ? [join(dir, e.name)] : []
  })
}

/**
 * The paths `text` names that lie in desk/. In a source, those are the
 * specifiers of imports, re-exports, `import()`, `require` and reference
 * paths, read from the text because Bun's own scanner leaves out `import
 * type`; in a manifest or tsconfig, every quoted string.
 */
function intoDesk(file: string, text: string): string[] {
  const specifiers = file.endsWith(".json")
    ? /"(?:file:|link:|portal:)?([^"\n]+)"/g
    : /(?:\bfrom|\bimport|\brequire|\bimport\s*\(|\brequire\s*\(|<reference\s+path\s*=)\s*["'`]([^"'`\n]+)["'`]/g
  return [...text.matchAll(specifiers)]
    .map((m) => m[1]!)
    .filter((s) => /^\.{0,2}\//.test(s))
    .filter((s) => {
      const path = resolve(dirname(file), s)
      return path === DESK || path.startsWith(`${DESK}/`)
    })
}

test("no file under ts/ imports from desk/", () => {
  const read = files(TS)
  // The scan reaches the server, its types, the scripts and the root manifests.
  for (const p of ["packages/server/src/main.ts", "packages/server/src/api/ItemRow.ts", "scripts/build.ts", "package.json", "tsconfig.json"]) expect(read).toContain(join(TS, p))
  expect(read.flatMap((f) => intoDesk(f, readFileSync(f, "utf8")).map((s) => `${relative(TS, f)}: ${s}`))).toEqual([])
})

test("the scan sees each way a file can reach desk/", () => {
  const source = join(TS, "packages/server/src/x.ts")
  const up = "../../../../desk"
  const reach = [
    `import type { A } from "${up}/src/api/A.ts"`,
    `import {\n  a,\n} from '${up}/a.ts'`,
    `export type { A } from "${up}/src/api/A.ts"`,
    `import "${up}/a.ts"`,
    `const a = await import("${up}/a.ts")`,
    `const a = require("${up}/a.ts")`,
    `/// <reference path="${up}/a.d.ts" />`,
  ]
  for (const text of reach) expect([text, intoDesk(source, text).length]).toEqual([text, 1])
  expect(intoDesk(join(TS, "tsconfig.json"), `{ "include": ["packages/*/src", "../desk/src"] }`)).toEqual(["../desk/src"])
  expect(intoDesk(join(TS, "package.json"), `{ "a": "file:../desk" }`)).toEqual(["../desk"])
  // A sibling whose name only starts the same, or a directory of that name inside ts/, is not desk/.
  expect(intoDesk(source, `import a from "../../desk/a.ts"\nimport b from "../../../../desk-other/b.ts"`)).toEqual([])
})
