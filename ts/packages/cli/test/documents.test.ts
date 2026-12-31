// What `check` and the pre-commit hook say of the documents an `atelier.ts`
// declares, and that no other command stops on them. `merge`'s half is in
// ../../delivery/test/scoped-checks.test.ts.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { ComponentSpec, DocumentSpec, ProjectDefinition } from "../../core/src/define.ts"
import { Fixture, projectText } from "../../core/test/fixture.ts"
import { run } from "../src/main.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

const THREATS = "# Threats\n\nThe orders, from anyone who can reach the port.\n\n## What stands in the way\n\nA token.\n\n## Decisions\n\n## Not defended\n"
const api = (...docs: DocumentSpec[]): ComponentSpec => ({ name: "api", dir: "api", docs })
const DESIGN: DocumentSpec = { kind: "design", path: "DESIGN.md" }
const THREAT_MODEL: DocumentSpec = { kind: "threatModel", path: "THREATS.md" }

/** A base whose component `api` declares `docs`, and holds `files`. */
function base(docs: DocumentSpec[], files: Record<string, string> = {}, over: Partial<ProjectDefinition> = {}) {
  const f = new Fixture()
  fixtures.push(f)
  f.write("atelier.ts", projectText({ components: [api(...docs)], ...over })).write("api/main.ts", "0\n")
  for (const [path, text] of Object.entries(files)) f.write(path, text)
  f.commit("Declare api")
  return f
}
/** A base whose api/DESIGN.md holds `text` under its one heading, from line 3. */
const designed = (text: string, files: Record<string, string> = {}, over: Partial<ProjectDefinition> = {}) => base([DESIGN], { "api/DESIGN.md": `# Decisions\n\n${text}\n`, ...files }, over)

const cli = (f: Fixture, args: string[], env: Record<string, string> = {}) => Effect.runPromise(run([...args, "--repo", f.dir], { T3CODE_THREAD_ID: "me", ...env }))
const hook = (f: Fixture, env?: Record<string, string>) => cli(f, ["check", "--hook", "pre-commit"], env)

/** What `check` finds, as `<file>:<line>: <message>`, having passed or failed as it should. */
async function found(f: Fixture, ...args: string[]): Promise<string[]> {
  const r = await cli(f, ["check", ...args, "--json"])
  const { project } = JSON.parse(r.out)
  expect(project.problems).toEqual([])
  expect(r.code).toBe(project.documents.problems.length ? 1 : 0)
  return project.documents.problems.map((p: { file: string; line?: number; message: string }) => `${p.file}:${p.line}: ${p.message}`)
}

describe("what check refuses, each with its file and line", () => {
  test("a declared document that is missing, at the line that declares it", async () => {
    const f = base([DESIGN])
    const line = f.config && (await Bun.file(join(f.dir, "atelier.ts")).text()).split("\n").findIndex((l) => l.includes('"DESIGN.md"')) + 1
    expect(await found(f)).toEqual([`atelier.ts:${line}: component \`api\` declares api/DESIGN.md, which is not a file among the checkout's tracked files`])
    f.write("api/DESIGN.md/x", "0\n").commit("A directory")
    expect((await found(f))[0]).toContain("is not a file")
    f.remove("api/DESIGN.md").write("api/REAL.md", "# Decisions\n")
    symlinkSync("REAL.md", join(f.dir, "api/DESIGN.md"))
    f.commit("A link")
    expect((await found(f))[0]).toContain("is a symbolic link among the checkout's tracked files: declare the file it leads to")
  })

  test("the line is the component's own, in the file that declares it, and there is none where no file quotes the path", async () => {
    const f = base([])
    const at = (name: string, path: string) => `import { component, design } from "atelier"\nexport default component({\n  name: "${name}",\n  dir: "${name}",\n  docs: [design(${path})],\n})\n`
    f.write("web/main", "0\n").write("api/component.ts", at("api", '"DESIGN.md"')).write("web/component.ts", at("web", '"DESIGN.md"')).write("api/DESIGN.md", "# Decisions\n")
    f.write("atelier.ts", 'import { defineProject } from "atelier"\nimport api from "./api/component"\nimport web from "./web/component"\nexport default defineProject({ slug: "t", base: "master", components: [api, web] })\n')
    f.commit("Import them")
    expect(await found(f)).toEqual(["web/component.ts:5: component `web` declares web/DESIGN.md, which is not a file among the checkout's tracked files"])
    f.write("web/component.ts", at("web", '["DES", "IGN.md"].join("")')).commit("Compute it")
    expect((await found(f))[0]).toStartWith("atelier.ts:undefined: component `web` declares web/DESIGN.md")
    expect((await cli(f, ["check"])).out).toContain("\n  atelier.ts: component `web` declares web/DESIGN.md")
  })

  test("a document without a heading its kind requires", async () => {
    const f = base([DESIGN, THREAT_MODEL], { "api/DESIGN.md": "# Design\n", "api/THREATS.md": THREATS })
    expect(await found(f)).toEqual(['api/DESIGN.md:1: it has no heading "Decisions", which component `api` declares it with (design)'])
    f.write("api/DESIGN.md", "# Design\n\n### DECISIONS:\n").write("api/THREATS.md", "# Threats\n\n```\n## Decisions\n```\n\nNot defended\n").commit("Other levels, another case, and a fence")
    expect((await found(f)).map((m) => m.split('"')[1])).toEqual(["What stands in the way", "Decisions", "Not defended"])
  })

  test("a declaration's own headings stand in place of its kind's, an empty list for none", async () => {
    const f = base([{ ...DESIGN, headings: ["Trade-offs"] }, { ...THREAT_MODEL, headings: [] }], { "api/DESIGN.md": "## Decisions\n", "api/THREATS.md": "Prose.\n" })
    expect(await found(f)).toEqual(['api/DESIGN.md:1: it has no heading "Trade-offs", which component `api` declares it with (design)'])
    f.write("api/DESIGN.md", "## Trade-offs\n").commit("Head it")
    expect(await found(f)).toEqual([])
    // As a repository writes it.
    f.write("atelier.ts", 'import { component, defineProject, design } from "atelier"\nexport default defineProject({ slug: "t", base: "master", components: [component({ name: "api", dir: "api", docs: [design("DESIGN.md", { headings: ["Costs"] })] })] })\n').commit("Ask for costs")
    expect(await found(f)).toEqual(['api/DESIGN.md:1: it has no heading "Costs", which component `api` declares it with (design)'])
  })

  test("a relative link that does not resolve in the tree", async () => {
    const f = designed(
      ["[gone](gone.md)", "[here](main.ts), [root](../README.md), [dir](../docs/), [top](..), [spaced](a%20b.md)", "![drawn](missing.png)", "[out](../../other/x.md)", "[by name][n]", "", "[n]: ../docs/none.md"].join("\n"),
      { "README.md": "# Hi\n", "docs/x.md": "# X\n", "api/a b.md": "# Spaced\n" },
    )
    const where = "is no file or directory among the checkout's tracked files"
    expect(await found(f)).toEqual([
      `api/DESIGN.md:3: it links to \`gone.md\`, and api/gone.md ${where}`,
      `api/DESIGN.md:5: it links to \`missing.png\`, and api/missing.png ${where}`,
      "api/DESIGN.md:6: it links to `../../other/x.md`, and `../../other/x.md` leaves the repository",
      `api/DESIGN.md:9: it links to \`../docs/none.md\`, and docs/none.md ${where}`,
    ])
  })

  test("a fragment that is no heading of the document or another Markdown file", async () => {
    const other = "---\ntitle: x\n---\n# Other\n\n## Twice\n\n## Twice\n\n```\n# Fenced\n```\n"
    const f = designed(["[a](#decisions) [b](../docs/x.md#other) [c](main.ts#L1) [d](../docs/x.md?plain=1#L4) [e](#)", "[f](#gone)", "[g](../docs/x.md#fenced)", "[h](../docs/x.md#twice)", "[i](../docs/x.md#twice-2) [j](#decisions-1) [k](#decisions-0)"].join("\n"), { "docs/x.md": other })
    expect(await found(f)).toEqual([
      "api/DESIGN.md:4: it links to `#gone`, and api/DESIGN.md has no heading `#gone`",
      "api/DESIGN.md:5: it links to `../docs/x.md#fenced`, and docs/x.md has no heading `#fenced`",
      "api/DESIGN.md:7: it links to `../docs/x.md#twice-2`, and docs/x.md has no heading `#twice-2`",
      "api/DESIGN.md:7: it links to `#decisions-1`, and api/DESIGN.md has no heading `#decisions-1`",
      "api/DESIGN.md:7: it links to `#decisions-0`, and api/DESIGN.md has no heading `#decisions-0`",
    ])
  })

  test("a fragment that is an anchor written in HTML", async () => {
    const f = designed('[a](#here) [b](#there)\n\n<a name="here"></a>\n\n<p id="there">x</p>')
    expect(await found(f)).toEqual(["here", "there"].map((key) => `api/DESIGN.md:3: it links to \`#${key}\`, and api/DESIGN.md has no heading \`#${key}\``))
  })

  test("a document whose only such heading is in its front matter, however its first key is written", async () => {
    const f = base([DESIGN], { "api/DESIGN.md": '---\n"my title": |\n  # Decisions\nverified_at: 2026-01-01\n---\n\nOnly prose.\n' })
    expect(await found(f)).toEqual(['api/DESIGN.md:1: it has no heading "Decisions", which component `api` declares it with (design)'])
    expect(JSON.parse((await cli(f, ["docs", "--json"])).out).documents[0].verified).toEqual({ on: "2026-01-01" })
  })

  test("a link with a slash at its end that leads to a file", async () => {
    const files = { "api/other.md": "# Other\n", "api/sub/x.md": "# X\n", "api/real/x.md": "# X\n" }
    const f = designed(["[a](other.md/)", "[b](sub/) [c](sub) [d](sub/.) [e](.) [f](./) [g](../) [h](alias/)", "[i](other.md/#other)", "[j](other.md/.)"].join("\n"), files)
    symlinkSync("real", join(f.dir, "api/alias"))
    f.commit("Link a directory")
    const why = (link: string) => `it links to \`${link}\`, and its end asks for a directory where api/other.md is a file`
    const expected = [`api/DESIGN.md:3: ${why("other.md/")}`, `api/DESIGN.md:5: ${why("other.md/#other")}`, `api/DESIGN.md:6: ${why("other.md/.")}`]
    expect(await found(f)).toEqual(expected)
    expect(await found(f, "--at", "master")).toEqual(expected)
  })

  test("an atelier:// link that is malformed, or whose key is not declared", async () => {
    const text = ["[a](atelier://shop/docs/x.md#why) [m](atelier://shop/@mission/shop-ab12)", "[b](atelier://shop/docs/../x.md)", "[c](atelier://books/x.md)"].join("\n")
    const f = designed(text, {}, { links: ["shop"] })
    expect(await found(f)).toEqual([
      expect.stringContaining("api/DESIGN.md:4: it links to `atelier://shop/docs/../x.md`, which is no address `atelier open` takes"),
      "api/DESIGN.md:5: it links to `atelier://books/x.md`, and the `links` of atelier.ts are `shop`: add `books` there if the link is right",
    ])
    f.write("atelier.ts", projectText({ components: [api(DESIGN)] })).commit("Declare no key")
    expect((await found(f)).filter((m) => m.includes("the `links` of atelier.ts name no repository"))).toHaveLength(3)
  })
})

describe("what check leaves alone", () => {
  const FENCE = "```"
  const HEADED: [string, string][] = [
    ["emphasis", "# _Decisions_\n"],
    ["strong", "# **Decisions**\n"],
    ["a link", "# [Decisions](main.ts)\n"],
    ["code", "# `Decisions`\n"],
    ["an HTML anchor and an image", '# <a id="x"></a>Decisions ![](main.ts)\n'],
    ["a character reference", "# Decisions&#58;\n"],
    ["an underline", "Decisions\n---\n"],
    ["a fence that opened in a list item before it", `- ${FENCE}\n  example\n  ${FENCE}\n\n# Decisions\n`],
    ["a thematic break at the document's start", "---\n\n# Decisions\n\nProse.\n"],
    ["one at its start and another below", "---\n# Decisions\n\nProse.\n\n---\n\nMore.\n"],
    ["front matter", "---\n# A comment\n\ntitle: x\n---\n# Decisions\n"],
  ]
  test.each(HEADED)("a heading written with %s, as one a kind requires and as a link's target", async (_, text) => {
    const f = base([DESIGN, { ...THREAT_MODEL, headings: [] }], { "api/DESIGN.md": `${text}\n[own](#decisions)\n`, "api/THREATS.md": "[a](DESIGN.md#decisions) [b](../docs/x.md#decisions)\n", "docs/x.md": text })
    expect(await found(f)).toEqual([])
  })

  const FRAGMENTS: [string, string][] = [
    ["## A & B", "a--b"],
    ["## A & B", "a-b"],
    ["## Hello  world", "hello--world"],
    ["## Hello ![](main.ts) world", "hello--world"],
    ["## Build - and test", "build---and-test"],
    ["## \u{1F680} Launch", "-launch"],
    ["## \u26A0\uFE0F Limits", "%EF%B8%8F-limits"],
    ["## Setup\n\n## Setup", "setup"],
    ["## Setup\n\n## Setup", "setup-1"],
    ["## A & B\n\n## A & B\n\n## A & B", "a--b-2"],
    ["Prose.", "top"],
    ["## What's new?", "whats-new"],
    ["## C++ and C#", "c-and-c"],
    ["## 1.2 Scope", "12-scope"],
    ["## \u00DCber uns", "\u00FCber-uns"],
    ["## foo_bar", "foo_bar"],
    ["## a -- b", "a----b"],
    ["## _Hello_ world", "hello-world"],
  ]
  test.each(FRAGMENTS)("%j as the target of #%s, which a forge's page finds", async (text, fragment) => {
    const f = designed(`[own](#${fragment}) [other](../docs/x.md#${fragment})\n\n${text}`, { "docs/x.md": `${text}\n` })
    expect(await found(f)).toEqual([])
  })

  test("a link in front matter, however its first key is written", async () => {
    const f = base([DESIGN], { "api/DESIGN.md": '---\n"my title": |\n  [x](gone.md)\nverified_at: 2026-01-01\n---\n\n# Decisions\n' })
    expect(await found(f)).toEqual([])
  })

  test("links in code, URLs, a site's own paths, and Markdown nobody declared", async () => {
    const f = designed(["`[a](gone.md)`", "", "```", "[b](gone.md) [c](atelier://x/y)", "```", "", "    [d](gone.md)", "", "[e](https://example.com/x) [f](mailto:a@example.com) [g](/docs/none)"].join("\n"), { "notes.md": "[x](gone.md)\n" })
    expect(await found(f)).toEqual([])
  })

  test("what this tree cannot tell: a file of a submodule, or past a symbolic link", async () => {
    const f = designed("[a](../lib/README.md) [b](../lib) [c](../alias/x.md)", { "docs/x.md": "# X\n" })
    symlinkSync("docs", join(f.dir, "alias"))
    f.git("add", "alias")
    f.git("update-index", "--add", "--cacheinfo", `160000,${f.git("rev-parse", "HEAD")},lib`)
    f.git("commit", "-qm", "Add a submodule")
    expect(await found(f, "--at", "master")).toEqual([])
    // The checkout has no lib/ yet, as where a submodule was never initialized and its directory was removed.
    expect(await found(f)).toEqual([])
    expect((await cli({ ...f, dir: join(f.dir, "api") } as Fixture, ["check"])).code).toBe(0)
    mkdirSync(join(f.dir, "lib"))
    expect(await found(f)).toEqual([])
  })

  test("review.docs: links are checked, headings are not required, and a file in another format is only there", async () => {
    const f = new Fixture()
    fixtures.push(f)
    f.write("atelier.ts", projectText({ components: [{ name: "api", dir: "api", review: { docs: ["REVIEW.md", "rubric.txt", "GONE.md"] } }] }))
    f.write("api/REVIEW.md", "[x](gone.md)\n").write("api/rubric.txt", "[x](gone.md)\n").commit("Declare")
    expect(await found(f)).toEqual([expect.stringContaining("api/REVIEW.md:1: it links to `gone.md`"), expect.stringContaining("component `api` declares api/GONE.md")])
  })
})

test("a link resolves among what Git holds: the index for --staged, what is tracked for the checkout", async () => {
  const f = designed("[x](new.md)")
  f.write("api/new.md", "# New\n")
  // Written but not added, or ignored, it would be missing for everyone else.
  expect(await found(f)).toHaveLength(1)
  expect((await cli(f, ["check", "--staged"])).code).toBe(1)
  f.git("add", "api/new.md")
  expect(await found(f)).toEqual([])
  expect(await cli(f, ["check", "--staged"])).toEqual({ out: "The atelier.ts of the index is valid (1 component).\nThe document it declares holds: headings and links.", code: 0 })
  expect(await hook(f)).toEqual({ out: "", code: 0 })
  f.commit("Add it")
  f.git("rm", "-q", "api/new.md")
  writeFileSync(join(f.dir, "api/new.md"), "# Untracked again\n")
  expect((await cli(f, ["check", "--staged"])).out).toContain("api/DESIGN.md:3: it links to `new.md`, and api/new.md is no file or directory in the index")
  // At a revision, that commit's own.
  expect(await found(f, "--at", "master")).toEqual([])
})

test("the hook refuses under one rule a reason passes, and no reason passes a declaration that is not valid", async () => {
  const f = designed("Prose.")
  f.write("api/DESIGN.md", "# Decisions\n\n[x](gone.md)\n").git("add", "-A")
  const r = await hook(f)
  expect(r.code).toBe(1)
  expect(r.out).toContain("Rule: a document atelier.ts declares is there, has its headings, and its links lead somewhere. In the index these do not hold:\n  api/DESIGN.md:3: it links to `gone.md`")
  expect(r.out).toContain('To pass the rules on purpose, put ATELIER_SKIP="<reason>" in front of the commit.')
  const skip = { ATELIER_SKIP: "the file lands next" }
  expect(await hook(f, skip)).toEqual({ out: "", code: 0 })
  // check reads no reason.
  expect((await cli(f, ["check"], skip)).code).toBe(1)
  f.write("atelier.ts", projectText({ components: [api({ ...DESIGN, path: "../../out.md" })] })).git("add", "-A")
  const bad = await hook(f, skip)
  expect(bad.code).toBe(1)
  expect(bad.out).toContain("docs: `../../out.md` leaves the repository")
})

test("a path that leads to the repository's root is no document, and the declaration is not valid", async () => {
  const f = base([])
  f.write("atelier.ts", projectText({ components: [{ ...api({ ...DESIGN, path: ".." }), review: { docs: ["../api/.."] } }] })).git("add", "-A")
  const said = ["review.docs: `../api/..` is the repository's root, which is no document", "docs: `..` is the repository's root, which is no document"]
  for (const args of [["check"], ["check", "--staged"], ["check", "--hook", "pre-commit"]]) {
    const r = await cli(f, args, { ATELIER_SKIP: "no reason passes it" })
    expect(r.code).toBe(1)
    for (const line of said) expect(r.out).toContain(line)
  }
  f.commit("Declare the root")
  expect((await cli(f, ["check", "--at", "master"])).out).toContain(said[1]!)
})

test("the hook reads the documents a commit changes, and no other", async () => {
  const f = designed("[x](new.md)", { "api/new.md": "# New\n", "api/THREATS.md": "[x](gone.md)\n" }, { components: [api(DESIGN, THREAT_MODEL)] })
  // THREATS.md is broken in HEAD already. Its object is spoilt for a moment, so reading it would fail.
  f.write("api/main.ts", "1\n").git("add", "-A")
  const blob = f.git("rev-parse", ":api/THREATS.md")
  const object = join(f.dir, ".git/objects", blob.slice(0, 2), blob.slice(2))
  renameSync(object, `${object}.whole`)
  writeFileSync(object, "spoilt")
  expect(await hook(f)).toEqual({ out: "", code: 0 })
  await expect(cli(f, ["check", "--staged"])).rejects.toThrow("cannot be read")
  renameSync(`${object}.whole`, object)
  // Nor is it this commit's to answer for when another document changes.
  f.write("api/DESIGN.md", "# Decisions\n\n[x](new.md) [y](gone.md)\n").git("add", "-A")
  const r = await hook(f)
  expect(r.code).toBe(1)
  expect(r.out).toContain("api/DESIGN.md:3: it links to `gone.md`")
  expect(r.out).not.toContain("THREATS.md")
})

test("the hook reads every document when the commit changes atelier.ts or a file it imports", async () => {
  const f = base([], { "api/DESIGN.md": "# Design\n" })
  f.write("atelier.ts", projectText({ components: [api(DESIGN)] })).git("add", "-A")
  const added = await hook(f)
  expect(added.code).toBe(1)
  expect(added.out).toContain('api/DESIGN.md:1: it has no heading "Decisions"')
  const component = (docs: string) => `import { component, design } from "atelier"\nexport default component({ name: "api", dir: "api", docs: [${docs}] })\n`
  f.write("atelier.ts", 'import { defineProject } from "atelier"\nimport api from "./api/component"\nexport default defineProject({ slug: "t", base: "master", components: [api] })\n')
  f.write("api/component.ts", component("")).commit("Import it")
  f.write("api/component.ts", component('design("DESIGN.md")')).git("add", "-A")
  expect((await hook(f)).out).toContain('api/DESIGN.md:1: it has no heading "Decisions"')
})

test("a commit that deletes what an untouched document links to passes the hook, and check refuses the tree", async () => {
  const f = designed("[x](new.md)", { "api/new.md": "# New\n" })
  f.git("rm", "-q", "api/new.md")
  expect(await hook(f)).toEqual({ out: "", code: 0 })
  f.commit("Delete it")
  expect(await found(f)).toEqual([expect.stringContaining("api/DESIGN.md:3: it links to `new.md`")])
})

test("a commit that takes a document and its declaration away is held to neither", async () => {
  const f = base([DESIGN], { "api/DESIGN.md": "# Decisions\n" })
  f.git("rm", "-q", "api/DESIGN.md")
  expect((await hook(f)).code).toBe(1)
  f.write("atelier.ts", projectText({ components: [api()] })).git("add", "-A")
  expect(await hook(f)).toEqual({ out: "", code: 0 })
})

test("a document problem on the base stops no command that does not judge documents", async () => {
  const f = base([DESIGN, THREAT_MODEL], { "api/DESIGN.md": "[x](gone.md)\n" })
  f.onBranch("work", (g) => g.write("api/main.ts", "1\n"))
  expect(await found(f)).toHaveLength(3)
  for (const args of [["status"], ["list"], ["affected", "master", "work"], ["patterns"], ["guide", "role/implementer"]]) expect((await cli(f, args)).code).toBe(0)
  const docs = await cli(f, ["docs"])
  expect(docs.code).toBe(0)
  expect(docs.out).toContain("api/THREATS.md, which api declares, is not a file in the checkout: `atelier check` refuses that.")
  expect(docs.out).toContain("api/DESIGN.md\n  Declared by api (design).")
})

test("check, affected and docs need no record: a repository whose only Atelier file is atelier.ts passes each", async () => {
  const f = base([])
  expect(f.git("ls-files", ".atelier")).toBe("")
  expect(await cli(f, ["check"])).toEqual({ out: "Every record reads.\nThe atelier.ts of the checkout is valid (1 component).", code: 0 })
  expect((await cli(f, ["docs"])).code).toBe(0)
  f.onBranch("work", (g) => g.write("api/main.ts", "1\n"))
  expect((await cli(f, ["affected", "master", "work"])).code).toBe(0)
  f.git("switch", "-q", "work")
  expect((await cli(f, ["affected"])).code).toBe(0)
  expect(await hook(f)).toEqual({ out: "", code: 0 })
})
