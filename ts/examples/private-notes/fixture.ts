// Deterministic fake credentials and disposable Git repositories only.
import * as fs from "node:fs"
import { createHash } from "node:crypto"
import { join } from "node:path"
import { LinkFixture } from "../project-links/fixture.ts"

export const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex")
export class PrivateNotesFixture extends LinkFixture {
  readonly grants = join(this.outside, "private.json")
  readonly roots = [this.radio, this.notes] as const
  readonly keys = ["11".repeat(32), "22".repeat(32)] as const
  constructor() {
    super()
    for (const [i, root] of this.roots.entries()) {
      this.write(root, ".gitignore", "Ignored/\n")
      this.write(root, "Control.md", "# Visible control\ncommitted control anchor\n")
      this.commit(root)
      this.write(root, "Ignored/Draft.md", `# Same title\n${i ? "cobalt" : "amber"} fictional anchor\n`)
      this.write(root, ".git/atelier-private-reader", this.keys[i]! + "\n")
      fs.chmodSync(join(root, ".git/atelier-private-reader"), 0o600)
    }
    this.bindPrivate()
  }
  entriesPrivate() { return this.roots.map((root, i) => ({ root, sha256: hash(Buffer.from(this.keys[i]!, "hex")) })) }
  bindPrivate(grants: unknown = this.entriesPrivate()) {
    fs.writeFileSync(this.grants, JSON.stringify({ version: 1, grants }), { mode: 0o600 })
  }
  /** Includes index, refs, hooks and saved bytes; ignores access timestamps. */
  tree(root: string): unknown {
    return fs.readdirSync(root).sort().map((name) => {
      const path = join(root, name), s = fs.lstatSync(path)
      return [name, s.mode, s.mtimeMs, s.isDirectory() ? this.tree(path) : hash(fs.readFileSync(path))]
    })
  }
}
