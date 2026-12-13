// External fixture typechecker: stages a fixture in a fresh temp directory
// completely outside the Atelier source tree, maps ONLY the public SDK imports
// (`@atelier/workflow`, `@atelier/engineering`, `@atelier/fixed`), and runs
// strict `tsc --noEmit`.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { TypecheckOutcome } from "./contract.ts"

const TS_ROOT = join(import.meta.dir, "../..")
const PUBLIC_DIR = join(import.meta.dir, "../public")
const TSC_BIN = join(TS_ROOT, "node_modules/.bin/tsc")

export function typecheckExternalFixture(spec: {
  readonly name: string
  readonly files: Readonly<Record<string, string>>
}): TypecheckOutcome {
  if (!existsSync(TSC_BIN)) {
    return {
      fixtureName: spec.name,
      ok: false,
      diagnostics: `Missing locked TypeScript compiler at ${TSC_BIN}. From a clean checkout, install locked dependencies first: (cd ts && bun install --frozen-lockfile)`,
    }
  }
  const dir = mkdtempSync(join(tmpdir(), "atelier-ext-typecheck-"))
  try {
    for (const [rel, content] of Object.entries(spec.files)) {
      const abs = join(dir, rel)
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, content, "utf8")
    }
    const tsconfig = {
      compilerOptions: {
        strict: true,
        noUncheckedIndexedAccess: true,
        target: "ESNext",
        module: "Preserve",
        moduleResolution: "bundler",
        allowImportingTsExtensions: true,
        verbatimModuleSyntax: true,
        noEmit: true,
        paths: {
          "@atelier/workflow": [join(PUBLIC_DIR, "workflow.ts")],
          "@atelier/engineering": [join(PUBLIC_DIR, "engineering.ts")],
          "@atelier/fixed": [join(PUBLIC_DIR, "fixed.ts")],
          "@atelier/github": [join(PUBLIC_DIR, "github.ts")],
        },
      },
      include: ["./**/*.ts"],
    }
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(tsconfig, null, 2), "utf8")

    const proc = Bun.spawnSync([TSC_BIN, "--noEmit", "-p", join(dir, "tsconfig.json")], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    })
    const diagnostics = [proc.stdout.toString().trim(), proc.stderr.toString().trim()].filter(Boolean).join("\n")
    return {
      fixtureName: spec.name,
      ok: proc.exitCode === 0,
      diagnostics,
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
