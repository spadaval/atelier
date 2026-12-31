// Components, globs and selection. The cases are those the descriptor files'
// tests had (atelier-wee0, and the rulings of 2026-12-08), against components
// declared in `atelier.ts`: unit tests first, then in Git repositories, with
// globset's own semantics pinned where the TypeScript port reimplements them.
// What a file of the wrong shape says is in core/test/project.test.ts.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { type Component, type ComponentSpec, Git, type SourceFiles, componentOf, design, loadProject, threatModel, treeFiles } from "@atelier/core"
import { Catalog, type Invalid, type Problem, type Selection, catalogOf, checkId, policyOf, problemLine, rootChecks, select, selectedIds } from "../src/index.ts"
import { Globs, resolve } from "../src/globs.ts"
import type { ProjectDefinition } from "../../core/src/define.ts"
import { ownText, projectText as textOf } from "../../core/test/fixture.ts"

/** The files of a tree of `paths`, which holds each directory a path names. */
const tree = (paths: readonly string[]): SourceFiles => ({
  where: "in the test's tree",
  read: () => Effect.die("no case here reads a file"),
  kinds: (asked) =>
    Effect.sync(() => {
      const held = new Map<string, "file" | "directory">()
      for (const p of asked) if (paths.includes(p) || paths.some((x) => x.startsWith(`${p}/`))) held.set(p, paths.includes(p) ? "file" : "directory")
      return held
    }),
})

/** The catalog of `components` in a tree of `paths` and a file in each component's directory. */
const cataloged = (paths: string[], components: ComponentSpec[]): Catalog | readonly Problem[] =>
  Effect.runSync(catalogOf({ checks: [], components: components.map(componentOf) }, tree([...paths, ...components.map((c) => `${c.dir}/file`)])))

function valid(paths: string[], components: ComponentSpec[]): Catalog {
  const c = cataloged(paths, components)
  if (!(c instanceof Catalog)) throw new Error(`the components are not valid: ${c.map(problemLine).join("\n")}`)
  return c
}

function problems(paths: string[], components: ComponentSpec[]): string[] {
  const c = cataloged(paths, components)
  if (c instanceof Catalog) throw new Error("the components are valid")
  return c.map(problemLine)
}

const names = (cs: readonly Component[]) => cs.map((c) => c.name)

const FULL: ComponentSpec = {
  name: "desk",
  dir: "desk",
  description: "The Desk web application",
  lifecycle: "production",
  userFacing: { run: "the cold-start usability check" },
  watch: ["Cargo.lock", "!desk/src/api/**"],
  setup: ["pnpm install --frozen-lockfile"],
  review: { guidance: "Internal tool UI; prioritize broken flows over hardening.", docs: ["REVIEW.md", "../docs/THREAT_MODEL.md"] },
  docs: [design("DESIGN.md"), threatModel("../docs/THREAT_MODEL.md")],
  checks: [
    { name: "tests", run: "pnpm test", cwd: ".", paths: [] },
    { run: "pnpm lint", cwd: "src", paths: ["desk/src/**", "!desk/src/generated/**"] },
  ],
}

describe("declared components", () => {
  test("a full component keeps every field and resolves its paths within the repository", () => {
    const desk = valid(["desk/REVIEW.md", "desk/DESIGN.md", "docs/THREAT_MODEL.md"], [FULL]).get("desk")!
    expect(desk).toEqual(FULL as Component)
    expect(desk.docs).toEqual([
      { kind: "design", path: "DESIGN.md" },
      { kind: "threatModel", path: "../docs/THREAT_MODEL.md" },
    ])
    expect(desk.review!.docs.map((d) => resolve(desk.dir, d))).toEqual(["desk/REVIEW.md", "docs/THREAT_MODEL.md"])
    const [tests, lint] = desk.checks
    expect(checkId(desk, tests!)).toBe("desk:tests")
    expect(checkId(desk, lint!)).toBe("desk:pnpm lint")
    expect(resolve(desk.dir, tests!.cwd!)).toBe("desk")
    expect(resolve(desk.dir, lint!.cwd!)).toBe("desk/src")
  })

  test("a minimal component needs only its name and directory", () => {
    const b = valid([], [{ name: "b", dir: "a/b" }]).get("b")!
    expect(b.dir).toBe("a/b")
    expect(b.review).toBeUndefined()
    expect(b.checks).toEqual([])
  })

  test("a component at the root, outside the repository, under the records or in no directory of the tree is refused", () => {
    for (const [dir, said] of [
      ["", "atelier.ts: component `a` in the root: dir: a component is a directory below the repository's root, whose own checks go in `checks`"],
      [".", "dir: a component is a directory below the repository's root"],
      ["../a", "dir: `../a` leaves the repository"],
      ["/a", "dir: `/a` starts with `/`"],
      ["./a", "dir: write `a`"],
      ["a/", "dir: write `a`"],
      [".atelier", "dir: a component cannot sit under .atelier/, which holds the records"],
      [".atelier/items/x", "dir: a component cannot sit under .atelier/, which holds the records"],
    ] as const) {
      const found = problems([], [{ name: "a", dir }])
      expect(found).toHaveLength(1)
      expect(found[0]).toContain(said)
    }
    const gone = Effect.runSync(catalogOf({ checks: [], components: [componentOf({ name: "a", dir: "a" })] }, tree(["b/x"])))
    expect((gone as Problem[]).map(problemLine)).toEqual(["atelier.ts: component `a` in a/: dir: the tree has no directory a/"])
  })

  test("each field is validated and every problem is reported", () => {
    const at = "atelier.ts: component `Desk UI` in ui/: "
    const found = problems([], [{
      name: "Desk UI",
      dir: "ui",
      userFacing: { run: " " },
      watch: ["/abs", "src/[", "!"],
      setup: ["  "],
      review: { docs: ["/etc/passwd", "../../outside.md", "MISSING.md"] },
      docs: [design("../../DESIGN.md"), threatModel("THREATS.md")],
      checks: [{ name: "setup", run: "", cwd: "../.." }, { name: "a:b", run: "x", paths: ["../x"] }, { run: "same" }, { run: "same" }],
    }])
    const expected = [
      "name: `Desk UI` is not a slug",
      "userFacing.run: it is empty",
      "watch: `/abs` is not a glob from the repository's root",
      "setup: a setup command is empty",
      "review.docs: `/etc/passwd` starts with `/`: give it relative to the component's directory, ui",
      "review.docs: `../../outside.md` leaves the repository",
      "review.docs: `MISSING.md` names ui/MISSING.md, which is not a file in the tree",
      "docs: `../../DESIGN.md` leaves the repository",
      "docs: `THREATS.md` names ui/THREATS.md, which is not a file in the tree",
      "checks 1: `run` is empty",
      "checks 1: name: `setup` names a component's setup commands",
      "checks 1: cwd: `../..` leaves the repository",
      "checks 2: name: `a:b` is not a slug",
      "checks 2: paths: `../x` is not a glob from the repository's root",
      "checks 4: `same` names another check too",
    ]
    expect(found).toHaveLength(expected.length)
    found.forEach((f, i) => expect(f).toStartWith(at + expected[i]!))
    expect(problems([], [{ name: "ui", dir: "ui", watch: ["src/["] }])[0]).toContain("`src/[` is not a glob")
    expect(problems([], [{ name: "ui", dir: "ui", watch: ["!"] }])[0]).toContain("`!` is not a glob: it is empty")
  })

  test("a document that is a directory is no document", () => {
    expect(problems(["ui/docs/x.md"], [{ name: "ui", dir: "ui", review: { docs: ["docs"] } }])[0]).toContain("review.docs: `docs` names ui/docs, which is not a file in the tree")
  })

  test("an unnamed check whose command is `setup` is refused in a component and allowed at the root", () => {
    expect(problems([], [{ name: "ui", dir: "ui", checks: [{ run: "setup" }] }])).toEqual([
      "atelier.ts: component `ui` in ui/: checks 1: run: an unnamed check is known by its command, and `setup` names a component's setup commands; give the check a `name`",
    ])
  })

  test("two components of one name are both refused", () => {
    expect(problems([], [{ name: "api", dir: "server/api" }, { name: "api", dir: "client/api" }])).toEqual([
      "atelier.ts: component `api` in client/api/: name: `api` names the components in client/api and server/api; each component's name is unique",
      "atelier.ts: component `api` in server/api/: name: `api` names the components in client/api and server/api; each component's name is unique",
    ])
  })

  test("problems are ordered by directory, component by component", () => {
    const found = problems([], [{ name: "x", dir: "a-b", setup: [""] }, { name: "y", dir: "a", setup: [""] }])
    expect(found.map((f) => f.split(":")[1])).toEqual([" component `y` in a/", " component `x` in a-b/"])
  })
})

/** `desk` with a nested `desk/api`, and `gen` and `tools` watching paths outside them. */
function nested(): Catalog {
  return valid([], [
    {
      name: "desk",
      dir: "desk",
      watch: ["Cargo.lock", "!desk/vendor/**"],
      checks: [{ name: "tests", run: "pnpm test" }, { name: "types", run: "pnpm typecheck", paths: ["desk/src/**/*.ts", "!desk/src/legacy/**"] }],
    },
    { name: "desk-api", dir: "desk/api", checks: [{ run: "cargo test" }] },
    { name: "gen", dir: "crates/gen", watch: ["!crates/gen/out/**"] },
    { name: "tools", dir: "tools", watch: ["crates/*/build.rs", "**/*.sh"] },
  ])
}

function selectedIn(catalog: Catalog, paths: string[], all = false): string[] {
  return catalog.selected(paths, all).flatMap(({ component, checks }) => checks.map((c) => checkId(component, c)))
}

describe("catalogs", () => {
  test("a path touches each component whose directory or watch holds it, less its exclusions", () => {
    const catalog = nested()
    expect(names(catalog.components)).toEqual(["desk", "desk-api", "gen", "tools"])
    for (const [paths, touched] of [
      [["desk/src/app.ts"], ["desk"]],
      [["desk/api/routes.rs"], ["desk", "desk-api"]],
      [["Cargo.lock"], ["desk"]],
      [["desk/vendor/lib.js"], []],
      [["crates/gen/out/a.rs"], []],
      [["crates/gen/src/lib.rs"], ["gen"]],
      [["crates/gen/build.rs"], ["gen", "tools"]],
      [["crates/a/b/build.rs"], []],
      [["scripts/ci/run.sh"], ["tools"]],
      [["desk-old/x"], []],
      [["README.md"], []],
      [[], []],
    ] as [string[], string[]][])
      expect([paths, names(catalog.touched(paths))]).toEqual([paths, touched])
  })

  test("a check with paths runs only when a changed path in its component matches them", () => {
    const catalog = nested()
    for (const [paths, checks] of [
      [["desk/src/app.ts"], ["desk:tests", "desk:types"]],
      [["desk/README.md"], ["desk:tests"]],
      [["desk/src/legacy/old.ts"], ["desk:tests"]],
      [["Cargo.lock"], ["desk:tests"]],
      [["desk/api/routes.rs"], ["desk:tests", "desk-api:cargo test"]],
      [["README.md"], []],
    ] as [string[], string[]][])
      expect([paths, selectedIn(catalog, paths)]).toEqual([paths, checks])
  })

  test("a change to the policy selects every check, and a component whose declaration changes is touched though `watch` leaves the paths out", () => {
    const catalog = nested()
    expect(selectedIn(catalog, ["atelier.ts"], true)).toEqual(["desk:tests", "desk:types", "desk-api:cargo test"])
    const x = (paths: string[]) => valid([], [{ name: "x", dir: "x", watch: ["!x/**"], checks: [{ run: "t", paths }] }])
    expect(names(x(["x/src/**"]).touched(["atelier.ts"]))).toEqual([])
    expect(names(x(["x/src/**"]).touched(["atelier.ts"], x([]).differing(x(["x/src/**"]))))).toEqual(["x"])
    expect([...x([]).differing(x([]))]).toEqual([])
    expect(selectedIn(x(["x/src/**"]), ["x/src/a"])).toEqual([])
  })
})

describe("root checks", () => {
  test("a root check with paths runs only when they match or the policy changes", () => {
    const policy = declared({ checks: [{ run: "always" }, { name: "rust", run: "cargo test", cwd: "crates", paths: ["crates/**", "Cargo.*", "!crates/**/*.md"] }] }, ["atelier.ts", "policy/checks.ts"])
    const ids = (path: string) => rootChecks(policy, [path], policy.project.files.includes(path)).map((c) => c.id)
    expect(ids("desk/a.ts")).toEqual(["always"])
    expect(ids("crates/a/src/lib.rs")).toEqual(["always", "rust"])
    expect(ids("Cargo.lock")).toEqual(["always", "rust"])
    expect(ids("crates/a/README.md")).toEqual(["always"])
    expect(ids("atelier.ts")).toEqual(["always", "rust"])
    expect(ids("policy/checks.ts")).toEqual(["always", "rust"])
    expect(policy.checks.map((c) => c.cwd)).toEqual(["", "crates"])
  })

  test("a project with invalid root check fields has no policy", () => {
    for (const [checks, said] of [
      [[{ name: "Rust Tests", run: "x" }], "atelier.ts: checks 1: name: `Rust Tests` is not a slug"],
      [[{ run: "x", cwd: "/srv" }], "checks 1: cwd: `/srv` starts with `/`"],
      [[{ run: "x", cwd: "a/../.." }], "checks 1: cwd: `a/../..` leaves the repository"],
      [[{ run: "x", paths: ["a/["] }], "checks 1: paths: `a/[` is not a glob"],
      [[{ run: " " }], "checks 1: `run` is empty"],
      [[{ name: "t", run: "x" }, { name: "t", run: "y" }], "checks 2: `t` names another check too"],
      [[{ run: "t" }, { name: "t", run: "y" }], "checks 2: `t` names another check too"],
    ] as const)
      expect(() => declared({ checks })).toThrow(said)
    // A root check may be named `setup`, and two unnamed checks may run the same command.
    expect(declared({ checks: [{ name: "setup", run: "x" }] }).checks.map((c) => c.id)).toEqual(["setup"])
    expect(declared({ checks: [{ run: "x" }, { run: "x" }] }).checks).toEqual([
      { id: "x", run: "x", cwd: "", paths: [] },
      { id: "x", run: "x", cwd: "", paths: [] },
    ])
  })
})

describe("paths and globs", () => {
  test("resolve keeps a path inside the repository", () => {
    expect(resolve("a/b", ".")).toBe("a/b")
    expect(resolve("a/b", "./c//d/")).toBe("a/b/c/d")
    expect(resolve("a/b", "../../x")).toBe("x")
    expect(resolve("a/b", "../..")).toBe("")
    expect(resolve("", ".")).toBe("")
    for (const [dir, path] of [["a/b", "../../../x"], ["", ".."], ["a", "/a"], ["a", ""]]) expect(typeof resolve(dir!, path!)).toBe("object")
  })

  test("a glob Git could never report a path for is refused with what to write", () => {
    const refused = (p: string) => Globs.of([p]) as string
    expect(refused("./desk/")).toBe("`./desk/` never matches: Git names a changed file from the repository's root, with no leading `./` and no trailing `/`; write `desk/**`")
    expect(refused("desk/")).toEndWith("write `desk/**`")
    expect(refused("./desk/*.rs")).toEndWith("write `desk/*.rs`")
    expect(refused("!./desk/gen/")).toEndWith("write `!desk/gen/**`")
    expect(refused("/desk/**")).toContain("drop the leading `/`")
    expect(Globs.of(["desk/**", "!desk/gen/**"])).toBeInstanceOf(Globs)
    expect(problems([], [{ name: "desk", dir: "desk", watch: ["./api/"] }])[0]).toStartWith("atelier.ts: component `desk` in desk/: watch: `./api/` never matches")
  })

  // globset 0.4.22 with literal_separator(true), as the Rust tool builds its globs.
  test("globs match as globset's do", () => {
    const m = (glob: string, path: string) => Globs.valid([glob]).matches(path)
    const cases: [string, string, boolean][] = [
      ["*", "a", true],
      ["*", "a/b", false],
      ["?", "ab", false],
      ["a/?", "a/b", true],
      ["**", "a/b/c", true],
      ["**", "", true],
      ["**/c", "c", true],
      ["**/c", "a/b/c", true],
      ["a/**", "a/b/c", true],
      ["a/**", "a", false],
      ["a/**/c", "a/c", true],
      ["a/**/c", "a/b/b/c", true],
      ["a**", "ab", true],
      ["a**", "a/b", false],
      ["**a", "xa", true],
      ["{a,b}/x", "b/x", true],
      ["{a,b/**}", "b/c/d", true],
      ["{**/x,y}", "q/x", true],
      ["[ab]", "b", true],
      ["[!ab]", "c", true],
      ["[!ab]", "/", false],
      ["a[/]b", "a/b", false],
      ["[a-c]x", "bx", true],
      ["[]]", "]", true],
      ["[-a]", "-", true],
      ["[a-]", "-", true],
      ["[[:digit:]]x", "7x", true],
      ["[[:upper:]]", "a", false],
      ["\\*", "*", true],
      ["\\*", "a", false],
      ["a,b", "a,b", true],
      ["café", "café", true],
      // globset matches bytes: `?` is one byte, and é is two.
      ["caf?", "café", false],
      ["caf??", "café", true],
      ["*.rs", "a\nb.rs", true],
    ]
    for (const [glob, path, want] of cases) expect([glob, path, m(glob, path)]).toEqual([glob, path, want])
  })

  test("a glob globset refuses is refused for the same reason", () => {
    for (const [glob, said] of [
      ["[", "unclosed character class; missing ']'"],
      ["[]", "unclosed character class; missing ']'"],
      ["[!", "unclosed character class; missing ']'"],
      ["[!]", "unclosed character class; missing ']'"],
      ["[z-a]", "invalid range; 'z' > 'a'"],
      ["[z--]", "invalid range; 'z' > '-'"],
      ["{a,b", "unclosed alternate group"],
      ["{a,{b,c}", "unclosed alternate group"],
      ["a,b}", "unopened alternate group"],
      ["{a,b}}", "unopened alternate group"],
      ["a\\", "dangling '\\'"],
    ] as const)
      expect(Globs.of([glob]) as string).toStartWith(`\`${glob}\` is not a glob: ${said}`)
    expect(Globs.of(["{a,{b,c}}"])).toBeInstanceOf(Globs)
  })
})

// --------------------------------------------------- in Git repositories

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function sh(repo: string, ...args: string[]): string {
  const p = Bun.spawnSync(["git", ...args], {
    cwd: repo,
    env: { ...process.env, GIT_AUTHOR_NAME: "b", GIT_AUTHOR_EMAIL: "b@b", GIT_COMMITTER_NAME: "b", GIT_COMMITTER_EMAIL: "b@b" },
    stdout: "pipe",
    stderr: "pipe",
  })
  if (!p.success) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`)
  return p.stdout.toString().trim()
}

function put(repo: string, path: string, text: string) {
  mkdirSync(dirname(join(repo, path)), { recursive: true })
  writeFileSync(join(repo, path), ownText(repo, path, text))
}

function commit(repo: string, message: string): string {
  sh(repo, "add", "-A")
  sh(repo, "commit", "-qm", message)
  return sh(repo, "rev-parse", "HEAD")
}

const TRUSTED = { ATELIER_TRUST_EXTENSIONS: "1" }
const declared = ({ checks = [] }: Pick<ProjectDefinition, "checks">, files = ["atelier.ts"]) => policyOf({ commit: "", digest: "", config: {} as never, checks, components: [], guidance: {}, handlers: [], files })
const RUST = { name: "rust", run: "true", paths: ["crates/**"] }
const TESTS = { name: "tests", run: "true" }
const API = { name: "api", dir: "api", checks: [TESTS] }
const UI = { name: "ui", dir: "ui", checks: [TESTS] }
const CONFIG: Partial<ProjectDefinition> = { checks: [RUST], components: [API, UI] }

const project = (repo: string, over: Partial<ProjectDefinition>) => put(repo, "atelier.ts", textOf({ base: "main", ...over }))

/** A repository whose base declares `config`, with a file in each of api/ and ui/. */
function repository(config = CONFIG): { repo: string; base: string } {
  const repo = mkdtempSync(join(tmpdir(), "atelier-components-"))
  dirs.push(repo)
  sh(repo, "init", "-q", "-b", "main")
  project(repo, config)
  for (const name of ["api", "ui"]) put(repo, `${name}/main`, "one\n")
  return { repo, base: commit(repo, "base") }
}

async function selection(repo: string, base: string, merged: string): Promise<Selection | Invalid> {
  const git = new Git(repo)
  return Effect.runPromise(Effect.gen(function* () {
    const policy = policyOf(yield* loadProject(git, base, TRUSTED))
    return yield* select(git, policy, treeFiles(git, merged), yield* git.changedPaths(base, merged), TRUSTED)
  }))
}

async function chosen(repo: string, base: string, merged: string): Promise<Selection> {
  const s = await selection(repo, base, merged)
  if ("invalid" in s) throw new Error(s.problems.map(problemLine).join("\n"))
  return s
}

const picked = (s: Selection) => [selectedIds(s), [...s.skipped]]

describe("selection in a repository", () => {
  test("a diff that fails is an error and never an empty selection", async () => {
    const { repo, base } = repository()
    put(repo, "ui/file", "ui\n")
    const head = commit(repo, "ui")
    expect(picked(await chosen(repo, base, head))).toEqual([["ui:tests"], ["rust", "api:tests"]])
    sh(repo, "config", "diff.orderFile", "/nonexistent/order")
    const r = await Effect.runPromise(Effect.result(new Git(repo).changedPaths(base, head)))
    expect(r._tag).toBe("Failure")
    expect(String((r as { failure: { message: string } }).failure.message)).toContain("orderfile")
  })

  test("a virtual merge's tree selects what its merge commit does", async () => {
    const { repo } = repository()
    sh(repo, "switch", "-qc", "branch")
    put(repo, "ui/file", "ui\n")
    // A component the branch adds is read from the tree no commit holds.
    put(repo, "web/page", "web\n")
    project(repo, { ...CONFIG, components: [API, UI, { name: "web", dir: "web", checks: [{ run: "true" }] }] })
    const head = commit(repo, "ui and web")
    sh(repo, "switch", "-q", "main")
    put(repo, "api/file", "api\n")
    const tip = commit(repo, "api")
    const tree = sh(repo, "merge-tree", "--write-tree", tip, head)
    const fromTree = await chosen(repo, tip, tree)
    // atelier.ts changed, so every check runs.
    expect(picked(fromTree)).toEqual([["rust", "api:tests", "ui:tests", "web:true"], []])
    // Only what the branch changed is touched: its file, and the component it declares.
    expect(fromTree.touched).toEqual(["ui", "web"])
    const merged = sh(repo, "commit-tree", tree, "-p", tip, "-p", head, "-m", "merge")
    expect(await chosen(repo, tip, merged)).toEqual(fromTree)
  })

  test("a changed path that is not UTF-8 still selects its component", async () => {
    const { repo, base } = repository()
    writeFileSync(Buffer.concat([Buffer.from(join(repo, "ui/caf")), Buffer.from([0xe9])]), "ui\n")
    const head = commit(repo, "ui")
    expect(selectedIds(await chosen(repo, base, head))).toEqual(["ui:tests"])
  })

  test("a root check that shares a component check's identity is refused, on the base and in what a branch leaves", async () => {
    const clash = "atelier.ts: checks 1: `ui:tests` is also a component check's or setup's identity, so ATELIER_SKIP could not tell them apart; give the root check a `name`"
    const clashing = { ...CONFIG, checks: [{ run: "ui:tests" }] }
    const on = repository(clashing)
    put(on.repo, "ui/file", "ui\n")
    const s = (await selection(on.repo, on.base, commit(on.repo, "ui"))) as Invalid
    expect(s.problems.map(problemLine)).toEqual([clash])
    const { repo, base } = repository()
    project(repo, clashing)
    const left = (await selection(repo, base, commit(repo, "clash"))) as Invalid
    expect([left.invalid, left.problems.map(problemLine)]).toEqual(["merged", [clash]])
  })

  test("root checks a branch leaves that no merge could read are refused, since they would stop every later one", async () => {
    const { repo, base } = repository()
    project(repo, { ...CONFIG, checks: [{ run: " " }] })
    const s = (await selection(repo, base, commit(repo, "break"))) as Invalid
    expect([s.invalid, s.problems.map(problemLine)]).toEqual(["merged", ["atelier.ts: checks 1: `run` is empty"]])
  })

  test("a base that declares no component runs its root checks, and those of a component the branch adds", async () => {
    const { repo, base } = repository({ checks: [RUST] })
    put(repo, "ui/file", "ui\n")
    put(repo, "crates/lib.rs", "lib\n")
    const s = await chosen(repo, base, commit(repo, "ui and crates"))
    expect([picked(s), s.touched, s.declared]).toEqual([[["rust"], []], [], []])
    sh(repo, "reset", "-q", "--hard", base)
    project(repo, CONFIG)
    const added = await chosen(repo, base, commit(repo, "declare"))
    expect([picked(added), added.touched]).toEqual([[["rust", "api:tests", "ui:tests"], []], ["api", "ui"]])
  })

  test("a component renamed in place frees its old name for another", async () => {
    const { repo, base } = repository()
    put(repo, "web/page", "web\n")
    project(repo, { ...CONFIG, components: [API, { ...UI, name: "ui-v2" }, { name: "ui", dir: "web", checks: [{ name: "web", run: "true" }] }] })
    const s = await chosen(repo, base, commit(repo, "rename ui and reuse its name"))
    expect(picked(s)).toEqual([["rust", "api:tests", "ui:web", "ui-v2:tests"], []])
    expect(s.gone).toEqual([])
  })

  test("a leading U+FEFF stays in a component's directory", async () => {
    const { repo, base } = repository()
    put(repo, "\uFEFFweb/page", "web\n")
    project(repo, { ...CONFIG, components: [API, UI, { name: "web", dir: "\uFEFFweb", checks: [{ name: "t", run: "true" }] }] })
    const s = await chosen(repo, base, commit(repo, "web"))
    expect(s.components.at(-1)).toEqual({ name: "web", dir: "\uFEFFweb", setup: [], checks: [{ id: "web:t", run: "true", cwd: "\uFEFFweb" }] })
    expect(s.changed).toEqual(["atelier.ts", "\uFEFFweb/page"])
  })

  test("nested components and their documents are found in one reading of the tree, however they are named", async () => {
    const nestedIn = [API, UI, { name: "in", dir: "ui/in", review: { docs: ["../../docs/A.md", ":x.md"] } }]
    const { repo } = repository()
    for (const p of ["ui/in/file", "docs/A.md", "ui/in/:x.md"]) put(repo, p, "x\n")
    project(repo, { ...CONFIG, components: nestedIn })
    const base = commit(repo, "nest")
    put(repo, "ui/in/file", "y\n")
    expect((await chosen(repo, base, commit(repo, "in"))).touched).toEqual(["in", "ui"])
    sh(repo, "rm", "-q", "docs/A.md")
    expect(((await selection(repo, base, commit(repo, "drop"))) as Invalid).problems.map(problemLine)).toEqual(["atelier.ts: component `in` in ui/in/: review.docs: `../../docs/A.md` names docs/A.md, which is not a file in the tree"])
  })
})
