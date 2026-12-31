// This repository is public, so no tracked file names one person's network or
// home directory (atelier-7am6). Records under .atelier/ and the frozen
// scorecard baseline are left as they are, as atelier-5t88's decisions.md
// says. A host's bare name is not checked, since that would mean holding it
// here.
//
// CI's `changes` job runs this file on every change and installs nothing for
// it, so it imports only Bun's and Node's own modules, and private-details.ts,
// which imports nothing. The examples below are put together from parts, so
// that this file passes its own check.
import { expect, test } from "bun:test"
import { lstatSync, readFileSync, readlinkSync } from "node:fs"
import { join } from "node:path"
import { kinds } from "./private-details.ts"

const ROOT = join(import.meta.dir, "../../../..")
const EXCEPT = [".atelier/", "docs/architecture/quality/scorecard-baseline/"]

function problems(path: string, text: string): string[] {
  return text.split("\n").flatMap((line, i) => kinds(line).map((kind) => `${path}:${i + 1}: ${kind}`))
}

/** The files Git tracks, with a symbolic link's target as its text. One deleted from the checkout has none. */
function tracked(): { path: string; text: string }[] {
  const p = Bun.spawnSync(["git", "ls-files", "-z"], { cwd: ROOT, stdout: "pipe", stderr: "pipe" })
  if (!p.success) throw new Error(`git ls-files: ${p.stderr.toString()}`)
  const files: { path: string; text: string }[] = []
  for (const path of p.stdout.toString().split("\0").filter(Boolean)) {
    if (EXCEPT.some((dir) => path.startsWith(dir))) continue
    const file = join(ROOT, path)
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) files.push({ path, text: readlinkSync(file) })
    else if (stat?.isFile()) files.push({ path, text: readFileSync(file, "utf8") })
  }
  return files
}

test("no tracked file holds a tailnet address, a tailnet DNS name or a home directory path", () => {
  const files = tracked()
  // The search reads the documents and this file, or it proves nothing.
  expect(files.map((f) => f.path)).toEqual(expect.arrayContaining(["docs/architecture/server.md", "ts/packages/cli/test/public-files.test.ts"]))
  // Use <tailnet-host>, an address from 192.0.2.0/24, or ~ in its place.
  expect(files.flatMap((f) => problems(f.path, f.text))).toEqual([])
})

const address = (...parts: number[]) => parts.join(".")
const home = (name: string, root = "home") => ["", root, name, "notes"].join("/")

test("each kind is found, with its file and line", () => {
  const text = [
    "# Notes",
    `listen on ${address(100, 64, 0, 1)}:3780`,
    `or ${address(100, 127, 255, 254)}`,
    `or [${["fd7a", "115c", "a1e0", "", "1"].join(":")}]:3780`,
    `http://${["box", "tail0", "ts", "net"].join(".")}:3780/`,
    `see ${home("carol")}.`,
    `see <code>${home("carol", "Users")}</code>`,
    `"first\\n${home("carol")}"`,
    `C:${["", "Users", "carol"].join("\\")}`,
    `file://${home("alice")} and ${home("carol")}`,
  ].join("\n")
  expect(problems("notes.md", text)).toEqual([
    "notes.md:2: a tailnet address",
    "notes.md:3: a tailnet address",
    "notes.md:4: a tailnet address",
    "notes.md:5: a tailnet DNS name",
    "notes.md:6: a home directory path",
    "notes.md:7: a home directory path",
    "notes.md:8: a home directory path",
    "notes.md:9: a home directory path",
    "notes.md:10: a home directory path",
  ])
})

test("placeholders and what only looks like a detail pass", () => {
  const text = [
    `${home("alice")}, ${home("me")} and ${home("<user>")}`,
    "http://<tailnet-host>:3780, 192.0.2.10 and ~/projects/atelier",
    `${address(100, 63, 0, 1)}, ${address(100, 128, 0, 1)} and version ${address(1, 100, 64, 0, 1)}`,
    `$S${home("carol")}, work${home(".codex")} and https://example.com${home("carol")}`,
    "import x from './a.ts.network'",
  ].join("\n")
  expect(problems("notes.md", text)).toEqual([])
})
