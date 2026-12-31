// Disposable Git repositories holding Atelier records, for tests. Each is
// built from scratch in a temporary directory, so a test is reproducible
// anywhere Git runs.
import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import type { ForgeSpec, ProjectDefinition } from "../src/define.ts"

const TIME = "2026-12-01T00:00:00Z"

export interface ItemSpec {
  status?: string
  title?: string
  mission?: string | null
  labels?: string[]
  priority?: string
  blocked_by?: string[]
  implementers?: string[]
  body?: string
  extra?: string
}

const list = (xs: readonly string[]) => (xs.length ? "\n" + xs.map((x) => `- ${JSON.stringify(x)}`).join("\n") : " []")

export function itemText(id: string, s: ItemSpec = {}): string {
  return `---
schema: atelier.item
schema_version: 3
id: ${id}
title: ${JSON.stringify(s.title ?? `Item ${id}`)}
status: ${s.status ?? "open"}
mission: ${s.mission ?? "null"}
labels:${list(s.labels ?? [])}
priority: ${s.priority ?? "medium"}
blocked_by:${list(s.blocked_by ?? [])}
implementers:${list(s.implementers ?? [])}
ready: null
trivial: null
caused_by: null
created_at: ${TIME}${s.extra ? "\n" + s.extra : ""}
---

${s.body ?? "## Goal\n\nDo it.\n\n## Ready for review\n\n- [ ] It works.\n"}`
}

export interface MissionSpec {
  title?: string
  status?: string
  lead?: string | null
  planners?: string[]
  body?: string
}

export function missionText(id: string, s: MissionSpec = {}): string {
  return `---
schema: atelier.mission
schema_version: 3
id: ${id}
title: ${JSON.stringify(s.title ?? `Mission ${id}`)}
status: ${s.status ?? "open"}
labels: []
lead: ${s.lead ? JSON.stringify(s.lead) : "null"}
planners:${list(s.planners ?? ["planner"])}
created_at: ${TIME}
---

${s.body ?? "## Why\n\nBecause.\n"}`
}

export interface ReviewSpec {
  round: number
  reviewer: string
  verdict?: "approve" | "changes" | "conditional" | null
  body?: string
}

export function reviewText(s: ReviewSpec): string {
  return `---
schema: atelier.review
schema_version: 3
round: ${s.round}
commit: ${"a".repeat(40)}
reviewers:${list([s.reviewer])}
model: null
verdict: ${s.verdict ?? "null"}
created_at: ${TIME}
---

${s.body ?? "## Summary\n\nLooked.\n"}`
}

/** An `atelier.ts` for the project `t` on `master`, with what `over` changes and, as its `handlers`, the expression `handlers`. */
export const projectText = (over: Partial<ProjectDefinition> = {}, handlers?: string): string => {
  const data = JSON.stringify({ slug: "t", base: "master", ...over }, null, 2)
  return `import { defineProject } from "atelier"\n\nexport default defineProject(${handlers === undefined ? data : `{ ...${data}, handlers: ${handlers} }`})\n`
}

export const FORGE: ForgeSpec = { provider: "github", remote: "origin", ciWorkflow: "ci.yml" }

/**
 * `text` as `repo`'s own `atelier.ts`. A process remembers what a file gave
 * by its text, so two tests that write one text share one run of it, and the
 * second sees no log line, no hang and the first's failure. Everything that
 * writes an `atelier.ts` to be loaded in the test's process passes it through
 * here, which ends it with a line naming the repository's own temporary
 * directory: no other test's file is the same, while in one repository the
 * same text stays the same, as a branch that changes nothing needs.
 */
export function ownText(repo: string, path: string, text: string): string {
  if (path !== "atelier.ts") return text
  const mark = `// ${basename(repo)}\n`
  return text.includes(mark) ? text : `${text}${text.endsWith("\n") ? "" : "\n"}${mark}`
}

/** A repository whose clone names its base and trusts its `atelier.ts`, as one `atelier trust` was run in does. */
export class Fixture {
  readonly dir: string
  /** The `atelier.ts` its first commit holds. */
  readonly config: string
  constructor(project: Partial<ProjectDefinition> | string = {}) {
    this.dir = mkdtempSync(join(tmpdir(), "atelier-fixture-"))
    this.config = ownText(this.dir, "atelier.ts", typeof project === "string" ? project : projectText(project))
    this.git("init", "-q", "-b", "master")
    this.git("config", "user.name", "Fixture")
    this.git("config", "user.email", "fixture@atelier.invalid")
    this.git("config", "commit.gpgsign", "false")
    this.git("config", "atelier.base", "master")
    this.git("config", "atelier.trust", "true")
    this.write("atelier.ts", this.config)
    this.commit("Set up Atelier")
  }

  /** A fixture whose forge remote `origin` is a bare repository beside it. */
  static withOrigin(): Fixture {
    const f = new Fixture({ forge: FORGE })
    const bare = f.dir + "-origin.git"
    Bun.spawnSync(["git", "init", "-q", "--bare", bare])
    f.git("remote", "add", "origin", bare)
    f.git("push", "-q", "origin", "master")
    f.git("fetch", "-q", "origin")
    return f
  }

  git(...args: string[]): string {
    const p = Bun.spawnSync(["git", ...args], { cwd: this.dir, stdout: "pipe", stderr: "pipe" })
    if (!p.success) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`)
    return p.stdout.toString().trim()
  }

  write(path: string, text: string): this {
    const full = join(this.dir, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, ownText(this.dir, path, text))
    return this
  }

  remove(path: string): this {
    rmSync(join(this.dir, path), { recursive: true, force: true })
    return this
  }

  item(id: string, spec?: ItemSpec): this {
    return this.write(`.atelier/items/${id}/item.md`, itemText(id, spec))
  }

  mission(id: string, spec?: MissionSpec): this {
    return this.write(`.atelier/missions/${id}/mission.md`, missionText(id, spec))
  }

  review(item: string, name: string, spec: ReviewSpec): this {
    return this.write(`.atelier/items/${item}/reviews/${name}.md`, reviewText(spec))
  }

  planReview(mission: string, name: string, spec: ReviewSpec): this {
    return this.write(`.atelier/missions/${mission}/reviews/${name}.md`, reviewText(spec))
  }

  commit(message = "Change records"): string {
    this.git("add", "-A")
    this.git("commit", "-q", "--allow-empty", "-m", message)
    return this.git("rev-parse", "HEAD")
  }

  /** Runs `change` on a new branch from the base, commits, and returns to the base. */
  onBranch(name: string, change: (f: this) => void, from = "master"): string {
    this.git("checkout", "-q", "-b", name, from)
    change(this)
    const tip = this.commit(`Change on ${name}`)
    this.git("checkout", "-q", "master")
    return tip
  }

  /** Merges `branch` into the base with a merge commit, as the forge does. */
  merge(branch: string): string {
    this.git("merge", "-q", "--no-ff", "-m", `Merge ${branch}`, branch)
    return this.git("rev-parse", "HEAD")
  }

  dispose() {
    const parent = dirname(this.dir)
    const stem = this.dir.slice(parent.length + 1) + "-wt-"
    for (const name of readdirSync(parent)) if (name.startsWith(stem)) rmSync(join(parent, name), { recursive: true, force: true })
    rmSync(this.dir, { recursive: true, force: true })
    rmSync(this.dir + "-origin.git", { recursive: true, force: true })
  }
}
