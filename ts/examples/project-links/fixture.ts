// Fictional repositories only. Shared by the reproducible CLI trial and its
// focused tests; nothing reads the operator's source bindings or projects.
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

export const decision = "---\ntitle: Radio power\n---\n\n# Radio power\n\n## Dusk\n\nUse the spare cell after sunset.\n"
export const mission = `---
schema: atelier.mission
schema_version: 3
id: kite-q123
title: Try the dusk radio
status: open
labels: []
lead: null
planners: []
created_at: 2026-12-19T00:00:00Z
---

## Why

Keep the fictional camp radio running after sunset.

## Success criteria

- The spare cell carries one dusk call.
`

export interface LinkSource {
  key: string
  root: string
  branch: string
  read: boolean
}

export class LinkFixture {
  // macOS and some Linux hosts expose the temporary directory through an alias.
  readonly dir = realpathSync(mkdtempSync(join(tmpdir(), "atelier-project-links-")))
  readonly notes = join(this.dir, "notes/project")
  readonly radio = join(this.dir, "radio/project")
  readonly outside = join(this.dir, "reader")
  readonly sources = join(this.outside, "sources.json")

  constructor() {
    mkdirSync(this.outside, { recursive: true })
    for (const root of [this.notes, this.radio]) {
      mkdirSync(root, { recursive: true })
      this.git(root, "init", "-q", "-b", "main")
      this.write(root, ".atelier/config.toml", 'schema_version = 3\nslug = "kite"\nbase_branch = "main"\n')
    }
    this.write(this.notes, "Return.md", "[Sibling](Decision.md)\n[Radio](atelier://kite/docs/Power%20plan.md#dusk)\n[Mission](atelier://kite/@mission/kite-q123)\n")
    this.write(this.notes, "Decision.md", "# Return\n\nMeet at the fictional north gate.\n")
    this.write(this.notes, "docs/Power plan.md", "# Wrong checkout\n")
    this.write(this.radio, "docs/Power plan.md", decision)
    this.write(this.radio, ".atelier/missions/kite-q123/mission.md", mission)
    this.write(this.radio, "atelier.ts", 'await Bun.write(import.meta.dir + "/EXECUTED", "unexpected"); throw new Error("Project code ran")\n')
    for (const root of [this.notes, this.radio]) this.commit(root)
    this.bind()
  }

  write(root: string, path: string, text: string | Uint8Array) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }

  git(root: string, ...args: string[]) {
    const r = Bun.spawnSync(["git", "-C", root, ...args], {
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "Fictional fixture", GIT_COMMITTER_NAME: "Fictional fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_EMAIL: "fixture@example.invalid" },
      stdout: "pipe", stderr: "pipe",
    })
    if (r.exitCode !== 0) throw Error(r.stderr.toString())
    return r.stdout.toString().trimEnd()
  }

  commit(root = this.radio) {
    this.git(root, "add", ".")
    this.git(root, "-c", "commit.gpgsign=false", "commit", "-qm", "Fictional link fixture")
    return this.git(root, "rev-parse", "HEAD")
  }

  entries(): LinkSource[] {
    return [{ key: "kite", root: this.radio, branch: "main", read: true }, { key: "notes", root: this.notes, branch: "main", read: true }]
  }

  bind(sources = this.entries()) {
    writeFileSync(this.sources, JSON.stringify({ version: 1, sources }, null, 2) + "\n")
  }

  snapshot(root: string) {
    return { head: this.git(root, "rev-parse", "HEAD"), refs: this.git(root, "show-ref"), status: this.git(root, "status", "--porcelain=v1", "--untracked-files=all") }
  }

  mapping() { return readFileSync(this.sources, "utf8") }
  dispose() { rmSync(this.dir, { recursive: true, force: true }) }
}
