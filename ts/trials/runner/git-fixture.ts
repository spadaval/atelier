// Disposable multi-checkout Git fixture shared across trials.
// Creates a real bare remote (`origin.git`) plus independent clones so
// multi-agent handoffs, competing claims, diffs, and squash recovery use real
// Git history without touching the repository's live records or remote.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { type GitResult, git, gitText } from "../runtime/git.ts"
import { TRIAL_CONFIG_PATH, serializeYaml } from "../runtime/records.ts"

export class TrialCheckout {
  constructor(
    readonly name: string,
    readonly dir: string,
  ) {}

  git(...args: string[]): GitResult {
    return git(this.dir, args)
  }

  gitText(...args: string[]): string {
    return gitText(this.dir, args)
  }

  writeFile(relPath: string, content: string): void {
    const abs = join(this.dir, relPath)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, content, "utf8")
  }

  commit(files: Readonly<Record<string, string>>, message: string): string {
    const paths = Object.keys(files)
    for (const rel of paths) this.writeFile(rel, files[rel]!)
    this.gitText("add", "--", ...paths)
    this.gitText("commit", "-q", "-m", message)
    return this.gitText("rev-parse", "HEAD")
  }

  push(refspec: string): GitResult {
    return this.git("push", "-q", "origin", refspec)
  }

  fetch(): void {
    this.gitText("fetch", "-q", "origin", "--prune")
  }

  head(): string {
    return this.gitText("rev-parse", "HEAD")
  }

  diff(from: string, to: string, paths: readonly string[] = []): string {
    const args = ["diff", "--no-color", `${from}..${to}`]
    if (paths.length) args.push("--", ...paths)
    return this.gitText(...args)
  }

  squashMerge(branch: string, message: string): string {
    this.gitText("checkout", "-q", "master")
    this.gitText("merge", "--squash", "-q", branch)
    this.gitText("commit", "-q", "-m", message)
    return this.gitText("rev-parse", "HEAD")
  }
}

export class TrialRepo {
  readonly root: string
  readonly originDir: string
  readonly slug: string

  private constructor(root: string, originDir: string, slug: string) {
    this.root = root
    this.originDir = originDir
    this.slug = slug
  }

  static create(
    slug: string,
    initialFiles: Readonly<Record<string, string>> = {},
    prefix = "atelier-trial-repo-",
  ): TrialRepo {
    const root = mkdtempSync(join(tmpdir(), prefix))
    const originDir = join(root, "origin.git")
    mkdirSync(originDir, { recursive: true })
    gitText(originDir, ["init", "--bare", "-q"])
    gitText(originDir, ["symbolic-ref", "HEAD", "refs/heads/master"])

    const seedDir = join(root, "seed")
    gitText(root, ["clone", "-q", originDir, seedDir])
    gitText(seedDir, ["config", "user.name", "Atelier Trial"])
    gitText(seedDir, ["config", "user.email", "trial@atelier.invalid"])
    gitText(seedDir, ["checkout", "-q", "-b", "master"])

    const files: Record<string, string> = {
      [TRIAL_CONFIG_PATH]: serializeYaml({ slug }),
      ...initialFiles,
    }
    const seed = new TrialCheckout("seed", seedDir)
    seed.commit(files, "Initial trial repository")
    gitText(seedDir, ["push", "-q", "-u", "origin", "master"])
    rmSync(seedDir, { recursive: true, force: true })

    return new TrialRepo(root, originDir, slug)
  }

  clone(name: string): TrialCheckout {
    const dir = join(this.root, name)
    gitText(this.root, ["clone", "-q", this.originDir, dir])
    gitText(dir, ["config", "user.name", `Atelier ${name}`])
    gitText(dir, ["config", "user.email", `${name}@atelier.invalid`])
    // Explicitly anchor origin/HEAD -> origin/master just like a cloned forge remote.
    gitText(dir, ["remote", "set-head", "origin", "master"])
    return new TrialCheckout(name, dir)
  }

  dispose(): void {
    rmSync(this.root, { recursive: true, force: true })
  }
}
