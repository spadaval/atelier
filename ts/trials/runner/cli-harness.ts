// Builds and invokes the standalone compiled trial CLI outside the source tree.
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DesignKind } from "../runtime/loader.ts"

const CLI_ENTRY = join(import.meta.dir, "../cli/main.ts")

export interface CliCallResult<T = unknown> {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
  readonly json?: T
}

export class CompiledTrialCli {
  readonly dir: string
  readonly binaryPath: string
  private readonly ownedDir: boolean

  private constructor(dir: string, binaryPath: string, ownedDir: boolean) {
    this.dir = dir
    this.binaryPath = binaryPath
    this.ownedDir = ownedDir
  }

  static fromBinary(binaryPath: string): CompiledTrialCli {
    return new CompiledTrialCli("", binaryPath, false)
  }

  static build(): CompiledTrialCli {
    const dir = mkdtempSync(join(tmpdir(), "atelier-trial-bin-"))
    const binaryPath = join(dir, "atelier-trial")
    const built = Bun.spawnSync(
      [
        process.execPath,
        "build",
        "--compile",
        "--no-compile-autoload-dotenv",
        "--no-compile-autoload-bunfig",
        CLI_ENTRY,
        "--outfile",
        binaryPath,
      ],
      { stdout: "pipe", stderr: "pipe" },
    )
    if (built.exitCode !== 0) {
      rmSync(dir, { recursive: true, force: true })
      throw new Error(`failed to compile atelier-trial CLI:\n${built.stderr.toString()}`)
    }
    return new CompiledTrialCli(dir, binaryPath, true)
  }

  exec<T = Record<string, unknown>>(
    checkoutDir: string,
    args: readonly string[],
    opts: {
      readonly actor?: string
      readonly engine?: DesignKind
      readonly json?: boolean
      readonly env?: Readonly<Record<string, string | undefined>>
    } = {},
  ): CliCallResult<T> {
    const fullArgs = [...args, "--repo", checkoutDir]
    if (opts.actor) fullArgs.push("--actor", opts.actor)
    if (opts.engine) fullArgs.push("--engine", opts.engine)
    if (opts.json) fullArgs.push("--json")

    const proc = Bun.spawnSync([this.binaryPath, ...fullArgs], {
      cwd: checkoutDir,
      env: { ...process.env, ...(opts.env ?? {}) },
      stdout: "pipe",
      stderr: "pipe",
    })
    const stdout = proc.stdout.toString().trim()
    const stderr = proc.stderr.toString().trim()
    let json: T | undefined
    if (opts.json && stdout) {
      try {
        json = JSON.parse(stdout) as T
      } catch {
        // Leave json undefined if output was not valid JSON.
      }
    }
    return {
      code: proc.exitCode ?? 1,
      stdout,
      stderr,
      ...(json !== undefined ? { json } : {}),
    }
  }

  dispose(): void {
    if (this.ownedDir && this.dir) {
      rmSync(this.dir, { recursive: true, force: true })
    }
  }
}
