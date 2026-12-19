import { expect, test } from "bun:test"
import { checkDecision, starter } from "./notes.ts"

test("the fictional starter carries evidence, a rejected option and a next check", () => {
  expect(checkDecision(starter("decision"))).toEqual([])
  expect(starter("overview")).toContain("decisions/Power.md")
  expect(starter("decision")).toContain("## Rejected option and reason")
  const headings = { evidence: "Sources", next: "Revisit" }
  expect(checkDecision(starter("decision", headings), headings)).toEqual([])
})

test("missing evidence and next action point to the heading or missing section", () => {
  expect(checkDecision("# Decision\n")).toEqual([
    { line: 1, message: 'Missing "Evidence" heading.' },
    { line: 1, message: 'Missing "Next check" heading.' },
  ])
  const note = "[Elsewhere](log.md)\n\n## Evidence\nOnly a claim.\n\n## Next check\n<!-- later -->\n```md\nDo something.\n```\n"
  expect(checkDecision(note).map((problem) => problem.line)).toEqual([3, 6])
  expect(checkDecision("## Evidence\n[Empty]()\n## Next check\n### Someday\n").map((p) => p.line)).toEqual([1, 3])
})

test("Library citations count inline, full, collapsed and shortcut references at use lines", () => {
  for (const citation of ["[Inline](log.md)", "[Full][source]", "[Source][]", "[Source]"]) {
    const note = `## Evidence\n${citation}\n\n## Next check\nRepeat the test.\n\n[source]: atelier://kite/docs/Radio.md#window\n`
    expect(checkDecision(note)).toEqual([])
    if (citation !== "[Inline](log.md)") {
      expect(checkDecision(note.replace("atelier://kite/", "atelier://Kite/"))).toEqual([
        { line: 2, message: "Malformed Atelier address: atelier://Kite/docs/Radio.md#window" },
      ])
    }
  }
})

test("examples in front matter, HTML and code, images and unused definitions are not evidence", () => {
  for (const example of [
    "`[Inline](atelier://Kite/bad.md)`", "```md\n[Code](atelier://Kite/bad.md)\n```",
    "~~~md\n[Code](atelier://Kite/bad.md)\n~~~", "    [Indented](atelier://Kite/bad.md)",
    "![Image](atelier://Kite/bad.md)", "<!-- [Comment](atelier://Kite/bad.md) -->",
    '<a href="atelier://Kite/bad.md">HTML</a>', "[unused]: atelier://Kite/bad.md",
  ]) {
    const note = `---\nexample: "[YAML](atelier://Kite/bad.md)"\n---\n\n## Evidence\n${example}\n\n## Next check\nRepeat the test.\n`
    expect(checkDecision(note)).toEqual([{ line: 5, message: '"Evidence" needs a Markdown citation (inline or reference).' }])
  }
})

test("front matter and fenced headings cannot supply sections, including CRLF and BOM", () => {
  const note = '\uFEFF---\r\nexample: |\r\n  ## Evidence\r\n  [YAML](log.md)\r\n...\r\n```md\r\n## Evidence\r\n[Code](log.md)\r\n## Next check\r\nDo it.\r\n```\r\n'
  expect(checkDecision(note).map((p) => p.message)).toEqual(['Missing "Evidence" heading.', 'Missing "Next check" heading.'])
  expect(checkDecision(`---\n---\n${starter("decision")}`)).toEqual([])
})

test("malformed Atelier citations anywhere in the document get their original use line", () => {
  for (const address of ["atelier://Kite/log.md", "atelier:/kite/log.md", "atelier://kite/../log.md", "atelier://kite/log.md?rev=main", "atelier://kite/docs%2Flog.md", "ATELIER://kite/log.md"]) {
    const note = `# Decision\n\n[Bad](${address})\n\n${starter("decision")}`
    expect(checkDecision(note)).toEqual([{ line: 3, message: `Malformed Atelier address: ${address}` }])
  }
  // Syntax can pass for unavailable targets: this check deliberately has no grants.
  expect(checkDecision("## Evidence\n[Unopened](atelier://unbound/not-present.md)\n[Local](missing.md)\n## Next check\nAsk for a measurement.\n")).toEqual([])
})

test("section boundaries exclude citations and prose from adjacent sections", () => {
  expect(checkDecision("## Evidence\n## Other\n[Here](log.md)\n## Next check\n## Later\nA future action.\n").map((p) => p.line)).toEqual([1, 4])
  expect(checkDecision("## Evidence\n### Measurement\n[Here](log.md)\n## Next check\n### Field\nRepeat it.\n")).toEqual([])
  expect(checkDecision("## Evidence\n[Here](log.md)\n## Evidence\n[There](other.md)\n## Next check\nRepeat it.\n")).toEqual([{ line: 3, message: 'Use one "Evidence" heading.' }])
})

test("the CLI distinguishes usage errors and unreadable files without raw filesystem errors", () => {
  const entry = new URL("./notes.ts", import.meta.url).pathname
  for (const args of [[], ["check"], ["print", "unknown"], ["check", "missing.md", "--template", "missing.md"],
    ["print", "decision", "--next-heading", " "], ["print", "decision", "--evidence-heading", "Next check"],
    ["print", "decision", "--unknown"]]) {
    const result = Bun.spawnSync([process.execPath, entry, ...args], { stdout: "pipe", stderr: "pipe" })
    expect(result.exitCode).toBe(2)
    expect(result.stdout.toString()).toBe("")
    expect(result.stderr.toString()).toContain("Exit: 0 success, 1 failed check/read, 2 usage")
  }
  for (const args of [["check", "not-present-decision.md"], ["print", "decision", "--template", ""]]) {
    const result = Bun.spawnSync([process.execPath, entry, ...args], { stdout: "pipe", stderr: "pipe" })
    expect(result.exitCode).toBe(1)
    expect(result.stdout.toString()).toBe("")
    expect(result.stderr.toString()).toBe("Cannot read the selected file or starter.\n")
  }
})

test("fictional return exercises print/check, overrides and Git preservation through the CLI", () => {
  const result = Bun.spawnSync([process.execPath, new URL("./run.ts", import.meta.url).pathname], {
    // The exercise must ignore these overrides instead of touching another repo.
    env: { ...process.env, GIT_DIR: "/dev/null/not-a-repo", GIT_WORK_TREE: "/dev/null/not-a-tree", GIT_INDEX_FILE: "/dev/null/not-an-index" },
    stdout: "pipe", stderr: "pipe",
  })
  if (result.exitCode !== 0) throw new Error(result.stderr.toString())
  expect(result.stderr.toString()).toBe("")
  expect(result.stdout.toString()).toContain("=> exit 1")
  expect(result.stdout.toString()).toContain("staged index, HEAD, refs and branch remain intact")
})

test("a custom heading can reuse the other section's original name", () => {
  const headings = { evidence: "Next check", next: "Revisit" }
  const note = starter("decision", headings)
  expect(note.indexOf("## Next check")).toBeLessThan(note.indexOf("## Revisit"))
  expect(checkDecision(note, headings)).toEqual([])
})

test("a padded address cannot conceal missing evidence or malformed routing", () => {
  const note = (href: string) => `## Evidence\n[Report](<${href}>)\n## Next check\nRepeat the measurement.\n`
  expect(checkDecision(note("   "))).toEqual([{ line: 1, message: '"Evidence" needs a Markdown citation (inline or reference).' }])
  for (const href of [" atelier://Kite/log.md", " atelier://kite/log.md", "atelier://kite/log.md "]) {
    expect(checkDecision(note(href))).toEqual([{ line: 2, message: `Malformed Atelier address: ${href}` }])
  }
  expect(checkDecision(note("docs/meter log.md"))).toEqual([])
})
