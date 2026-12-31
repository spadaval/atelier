// This repository is public, so no tracked file names one person's network or
// home directory (atelier-7am6). Records under .atelier/ and the frozen
// scorecard baseline are left as they are, as atelier-5t88's decisions.md
// says. A host's bare name is not checked, since that would mean holding it
// here.
//
// CI's `changes` job runs this file on every change and installs nothing for
// it, so it imports only Bun's and Node's own modules. The examples below are
// put together from parts, so that this file passes its own check.
import { expect, test } from "bun:test"
import { lstatSync, readFileSync, readlinkSync } from "node:fs"
import { join } from "node:path"

const ROOT = join(import.meta.dir, "../../../..")
const EXCEPT = [".atelier/", "docs/architecture/quality/scorecard-baseline/"]

/** Names that stand for anyone. `atelier` is the Desk's own route, /home/<repository>. */
const PLACEHOLDERS = new Set(["ada", "alice", "atelier", "me", "u", "user"])

/** Shared address space (RFC 6598), which a tailnet assigns from, and Tailscale's own IPv6 prefix. */
const ADDRESS = /(?<![\d.])100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}(?!\.?\d)|\bfd7a:115c:a1e0[:]/i
const DNS_NAME = /[a-z0-9-]\.ts\.net\b/i
/**
 * A home directory on Linux, macOS or Windows, with its user's name. The path
 * starts there: `/home/` inside a longer path or a URL is something else. An
 * escape such as `\n` may come before it.
 */
const HOME = /(?:(?<=\\[nrt])|(?<![\w.~}-]))\/(?:home|Users)\/(\w[\w.-]*)|\b[a-z]:[\\/]+Users[\\/]+(\w[\w.-]*)/gi

/** The kinds of private detail one line holds, never the detail: CI's log is public too. */
function kinds(line: string): string[] {
  const found: string[] = []
  if (ADDRESS.test(line)) found.push("a tailnet address")
  if (DNS_NAME.test(line)) found.push("a tailnet DNS name")
  const names = [...line.matchAll(HOME)].map((m) => (m[1] ?? m[2])!.replace(/\.+$/, ""))
  if (names.some((name) => !PLACEHOLDERS.has(name))) found.push("a home directory path")
  return found
}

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
