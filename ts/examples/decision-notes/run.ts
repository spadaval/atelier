// Fictional return exercise. Only this disposable fixture is written.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const entry = join(import.meta.dir, "notes.ts")
const root = mkdtempSync(join(tmpdir(), "atelier-decision-notes-"))
const project = join(root, "project")
// Ambient Git overrides must never redirect fixture writes into a real checkout.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")))
env.GIT_CONFIG_NOSYSTEM = "1"
env.GIT_CONFIG_GLOBAL = "/dev/null"
function git(...args: string[]) {
  const result = Bun.spawnSync(["git", "--no-optional-locks", "-C", project, "-c", "core.hooksPath=/dev/null", ...args], { env, stdout: "pipe", stderr: "pipe" })
  assert.equal(result.exitCode, 0, "Fixture Git command failed")
  return result.stdout.toString().trimEnd()
}
function snapshot() {
  return { head: git("rev-parse", "HEAD"), branch: git("branch", "--show-current"), refs: git("show-ref"),
    index: readFileSync(join(project, ".git/index")).toString("base64"),
    unrelated: readFileSync(join(project, "Unrelated.md"), "utf8"),
    executable: readFileSync(join(project, "atelier.ts"), "utf8") }
}
function cli(...args: string[]) {
  const before = snapshot()
  const result = Bun.spawnSync([process.execPath, entry, ...args], { cwd: project, env, stdout: "pipe", stderr: "pipe" })
  assert.deepEqual(snapshot(), before)
  return { code: result.exitCode, out: result.stdout.toString(), err: result.stderr.toString() }
}
function check(file: string, code: number, ...flags: string[]) {
  const before = readFileSync(join(project, file), "utf8")
  const result = cli("check", file, ...flags)
  assert.equal(result.code, code, result.err)
  assert.equal(readFileSync(join(project, file), "utf8"), before)
  console.log(`bun notes.ts check ${file}${flags.length ? " " + flags.join(" ") : ""} => exit ${code}`)
  console.log((result.err || result.out).trimEnd())
  return result
}
try {
  mkdirSync(project)
  git("init", "-q", "-b", "main")
  writeFileSync(join(project, "Unrelated.md"), "Original fictional observation.\n")
  writeFileSync(join(project, "atelier.ts"), 'throw new Error("Project code must not run");\n')
  git("add", "Unrelated.md", "atelier.ts")
  git("-c", "user.name=Fictional fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "Fictional return fixture")
  writeFileSync(join(project, "Unrelated.md"), "Staged fictional observation.\n")
  git("add", "Unrelated.md")
  writeFileSync(join(project, "Unrelated.md"), "Unstaged fictional observation.\n")
  const before = snapshot()

  mkdirSync(join(project, "new-notes/decisions"), { recursive: true })
  mkdirSync(join(project, "new-notes/evidence"))
  const overview = cli("print", "overview"), decision = cli("print", "decision")
  assert.equal(overview.code, 0); assert.equal(decision.code, 0)
  // The caller chooses the destination and refuses accidental overwrite.
  writeFileSync(join(project, "new-notes/README.md"), overview.out, { flag: "wx" })
  const file = "new-notes/decisions/Power.md"
  writeFileSync(join(project, file), decision.out, { flag: "wx" })
  writeFileSync(join(project, "new-notes/evidence/Cell-test.md"), "# Cell test\n\nFictional runtime: 42 minutes.\n", { flag: "wx" })
  assert.match(overview.out, /decisions\/Power.md/)
  assert.match(decision.out, /\.\.\/evidence\/Cell-test.md/)
  assert.match(decision.out, /atelier:\/\/kite\/docs\/Radio.md#window/)
  console.log("New folder: print supplied an overview and a decision; the caller saved them without registration.")
  check(file, 0)
  // A later return introduces a bad cross-project citation in a reference definition.
  writeFileSync(join(project, file), decision.out.replace("atelier://kite/", "atelier://Kite/"))
  const failed = check(file, 1)
  assert.match(failed.err, /Power.md:12: Malformed Atelier address/)
  writeFileSync(join(project, file), decision.out)
  check(file, 0)

  // Existing project language and a literal local template both stay optional.
  const overridden = cli("print", "decision", "--evidence-heading", "Sources", "--next-heading", "Revisit")
  assert.equal(overridden.code, 0)
  const template = "Lantern-template.md"
  writeFileSync(join(project, template), overridden.out.replace("# Use amber at dusk", "# Lantern field decision"), { flag: "wx" })
  const custom = cli("print", "decision", "--template", template)
  assert.equal(custom.code, 0)
  assert.equal(custom.out, readFileSync(join(project, template), "utf8"))
  const customFile = "new-notes/decisions/Field.md"
  writeFileSync(join(project, customFile), custom.out, { flag: "wx" })
  check(customFile, 1) // Defaults truthfully report absent headings.
  check(customFile, 0, "--evidence-heading", "Sources", "--next-heading", "Revisit")
  assert.deepEqual(snapshot(), before)
  assert.equal(existsSync(join(project, ".atelier")), false)
  console.log("Return complete: reference citation repaired; custom template and headings pass. Unrelated bytes, staged index, HEAD, refs and branch remain intact. No bindings or targets were read.")
} finally { rmSync(root, { recursive: true, force: true }) }
