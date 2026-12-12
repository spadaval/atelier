// Component descriptors, globs and selection, ported from
// crates/atelier-core/src/components/tests.rs (unit tests, first) and
// crates/atelier-core/tests/selection.rs (in Git repositories, last), with
// globset's own semantics pinned where the TypeScript port reimplements them.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdtempSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { Git } from "@atelier/core"
import {
  Catalog,
  type Component,
  type Invalid,
  type Policy,
  type Selection,
  catalogAt,
  checkId,
  descriptorPath,
  parsePolicy,
  problemLine,
  scan,
  select,
  selectedIds,
} from "../src/index.ts"
import { Globs, resolve } from "../src/globs.ts"
import { TomlTokens, isTomlInteger, topLevelSpelling } from "../src/toml.ts"

const enc = new TextEncoder()

/** The scan of a tree of `paths`, whose descriptors hold `descriptors`. */
function scanned(paths: string[], descriptors: [string, string][]): Catalog | ReturnType<typeof scan> {
  const all = new Set([...paths, ...descriptors.map(([p]) => p)])
  return scan(all, (p) => ({ bytes: enc.encode(descriptors.find(([d]) => d === p)![1]) }))
}

function valid(paths: string[], descriptors: [string, string][]): Catalog {
  const c = scanned(paths, descriptors)
  if (!(c instanceof Catalog)) throw new Error(`the descriptors are not valid: ${c.map(problemLine).join("\n")}`)
  return c
}

function problems(paths: string[], descriptors: [string, string][]): string[] {
  const c = scanned(paths, descriptors)
  if (c instanceof Catalog) throw new Error("the descriptors are valid")
  return c.map(problemLine)
}

const names = (cs: readonly Component[]) => cs.map((c) => c.descriptor.name)

const FULL = `schema_version = 3
name = "desk"
description = "The Desk web application"
lifecycle = "production"
watch = ["Cargo.lock", "!desk/src/api/**"]
setup = ["pnpm install --frozen-lockfile"]

[review]
guidance = "Internal tool UI; prioritize broken flows over hardening."
docs = ["REVIEW.md", "../docs/THREAT_MODEL.md"]

[[merge_check]]
name = "tests"
run = "pnpm test"
cwd = "."
paths = []

[[merge_check]]
run = "pnpm lint"
cwd = "src"
paths = ["desk/src/**", "!desk/src/generated/**"]
`

describe("descriptors", () => {
  test("a full descriptor parses and resolves its paths within the repository", () => {
    const desk = valid(["desk/REVIEW.md", "docs/THREAT_MODEL.md"], [["desk/atelier-component.toml", FULL]]).get("desk")!
    expect(desk.dir).toBe("desk")
    expect(desk.descriptor.lifecycle).toBe("production")
    expect(desk.descriptor.setup).toEqual(["pnpm install --frozen-lockfile"])
    expect(desk.descriptor.review!.docs.map((d) => resolve(desk.dir, d))).toEqual(["desk/REVIEW.md", "docs/THREAT_MODEL.md"])
    const [tests, lint] = desk.descriptor.checks
    expect(checkId(desk, tests!)).toBe("desk:tests")
    expect(checkId(desk, lint!)).toBe("desk:pnpm lint")
    expect(resolve(desk.dir, tests!.cwd!)).toBe("desk")
    expect(resolve(desk.dir, lint!.cwd!)).toBe("desk/src")
  })

  test("a minimal descriptor needs only its schema version and name", () => {
    const b = valid([], [["a/b/atelier-component.toml", 'schema_version = 3\nname = "b"\n']]).get("b")!
    expect(b.dir).toBe("a/b")
    expect(descriptorPath(b)).toBe("a/b/atelier-component.toml")
    expect(b.descriptor.review).toBeUndefined()
    expect(b.descriptor.checks).toEqual([])
  })

  test("a descriptor with an unknown field or another schema version does not parse", () => {
    for (const [text, said] of [
      ['schema_version = 3\nname = "a"\nowner = "ada"\n', "unknown field `owner`"],
      ['schema_version = 2\nname = "a"\n', "schema version 2 is not 3"],
      ['schema_version = 3\nname = "a"\nlifecycle = "beta"\n', "unknown variant `beta`"],
      ['schema_version = 3\nname = "a"\n[review]\nrubric = "x"\n', "unknown field `rubric`"],
      ['schema_version = 3\nname = "a"\n[[merge_check]]\nrun = "x"\ntimeout = 3\n', "unknown field `timeout`"],
      ["schema_version = 3\n", "missing field `name`"],
      ['name = "a"\n', "missing field `schema_version`"],
      ['schema_version = 3\nname = 3\n', "invalid type"],
      ['schema_version = 3\nname = "a"\nwatch = "x/**"\n', "invalid type"],
      ['schema_version = 3\nname = "a"\n[[merge_check]]\nname = "t"\n', "missing field `run`"],
      ["schema_version = 3\nname = \"a\n", "does not parse as TOML"],
    ] as const) {
      const found = problems([], [["a/atelier-component.toml", text]])
      expect(found).toHaveLength(1)
      expect(found[0]).toContain(said)
    }
  })

  test("a schema version written as a floating-point number is refused, as Rust's reader refuses it", () => {
    for (const v of ["3.0", "3e0", "3.0 # three"]) expect(problems([], [["ui/atelier-component.toml", `schema_version = ${v}\nname = "ui"\n`]])[0]).toContain("is not an integer")
    for (const v of ["3", "+3", "0x3", "3 # three"]) valid([], [["ui/atelier-component.toml", `schema_version = ${v}\nname = "ui"\n`]])
  })

  // Round 2 of atelier-wee0: the spelling is read from TOML's tokens, not from lines that look like the key.
  test("a schema version's spelling is read from the document's tokens: escaped keys, multi-line strings, arrays and tables", () => {
    const refused = (text: string) => expect(problems([], [["ui/atelier-component.toml", text]]).join("\n")).toContain("is not an integer")
    const accepted = (text: string) => valid([], [["ui/atelier-component.toml", text]])
    refused('"\\u0073chema_version" = 3.0\nname = "ui"\n')
    accepted('"\\u0073chema_version" = 3\nname = "ui"\n')
    refused("'schema_version' = 3.0\nname = \"ui\"\n")
    accepted('description = """\nschema_version = 3.0\n"""\nschema_version = 3\nname = "ui"\n')
    refused('description = """\nschema_version = 3\n"""\nschema_version = 3.0\nname = "ui"\n')
    accepted("description = '''\nschema_version = 3.0\n'''\nschema_version = 3\nname = \"ui\"\n")
    accepted('description = """a \\"\\"\\" b\\\n  schema_version = 3.0 """\nschema_version = 3\nname = "ui"\n')
    accepted('description = """ends with two quotes"""""\nschema_version = 3\nname = "ui"\n')
    accepted('watch = [\n  "a]", # schema_version = 3.0\n  \'b,\',\n]\nsetup = ["x"]\nschema_version = 3 # = 3.0\nname = "ui"\n')
    refused('setup = [\n"schema_version = 3",\n]\nschema_version = 3e0\nname = "ui"\n')
    accepted('schema_version = 3\nname = "ui"\n[review]\nguidance = """\nschema_version = 3.0"""\n')
  })

  test("the token reader finds a top-level key's spelling and skips every value whole", () => {
    expect(topLevelSpelling('a = { b = "}", c = [1, { d = 2 }] }\nx = 1979-05-27 07:32:00Z\n"k" . "v" = 1\nschema_version = 0x3 # c\n', "schema_version")).toBe("0x3")
    expect(topLevelSpelling("[t]\nschema_version = 3\n", "schema_version")).toBeUndefined()
    expect(topLevelSpelling('"schema\\u005fversion" = 3.0\n', "schema_version")).toBe("3.0")
    expect(topLevelSpelling("a.schema_version = 3\n", "schema_version")).toBeUndefined()
    expect(() => topLevelSpelling('a = "open\n', "schema_version")).toThrow(TomlTokens)
    for (const [t, i] of [["3", true], ["+3", true], ["1_000", true], ["0b11", true], ["3.0", false], ["3e0", false], ["inf", false], ['"3"', false]] as const) expect([t, isTomlInteger(t)]).toEqual([t, i])
  })

  test("a descriptor at the root is refused", () => {
    const found = problems([], [["atelier-component.toml", 'schema_version = 3\nname = "a"\n']])
    expect(found).toHaveLength(1)
    expect(found[0]).toStartWith("atelier-component.toml: a component's descriptor sits in the component's directory")
  })

  test("each field is validated and every problem is reported", () => {
    const text = `schema_version = 3
name = "Desk UI"
watch = ["/abs", "src/[", "!"]
setup = ["  "]

[review]
docs = ["/etc/passwd", "../../outside.md", "MISSING.md"]

[[merge_check]]
name = "setup"
run = ""
cwd = "../.."

[[merge_check]]
name = "a:b"
run = "x"
paths = ["../x"]

[[merge_check]]
run = "same"

[[merge_check]]
run = "same"
`
    const found = problems([], [["ui/atelier-component.toml", text]])
    const expected = [
      "ui/atelier-component.toml: name: `Desk UI` is not a slug",
      "ui/atelier-component.toml: watch: `/abs` is not a glob from the repository's root",
      "ui/atelier-component.toml: setup: a setup command is empty",
      "ui/atelier-component.toml: review.docs: `/etc/passwd` starts with `/`: give it relative to the component's directory, ui",
      "ui/atelier-component.toml: review.docs: `../../outside.md` leaves the repository",
      "ui/atelier-component.toml: review.docs: `MISSING.md` names ui/MISSING.md, which is not a file in the tree",
      "ui/atelier-component.toml: merge_check 1: `run` is empty",
      "ui/atelier-component.toml: merge_check 1: name: `setup` names a component's setup commands",
      "ui/atelier-component.toml: merge_check 1: cwd: `../..` leaves the repository",
      "ui/atelier-component.toml: merge_check 2: name: `a:b` is not a slug",
      "ui/atelier-component.toml: merge_check 2: paths: `../x` is not a glob from the repository's root",
      "ui/atelier-component.toml: merge_check 4: `same` names another check too",
    ]
    expect(found).toHaveLength(expected.length)
    found.forEach((f, i) => expect(f).toStartWith(expected[i]!))
    expect(problems([], [["ui/atelier-component.toml", 'schema_version = 3\nname = "ui"\nwatch = ["src/["]\n']])[0]).toContain("`src/[` is not a glob")
    expect(problems([], [["ui/atelier-component.toml", 'schema_version = 3\nname = "ui"\nwatch = ["!"]\n']])[0]).toContain("`!` is not a glob: it is empty")
  })

  test("an unnamed check whose command is `setup` is refused in a component and allowed at the root", () => {
    const found = problems([], [["ui/atelier-component.toml", 'schema_version = 3\nname = "ui"\n[[merge_check]]\nrun = "setup"\n']])
    expect(found).toEqual(["ui/atelier-component.toml: merge_check 1: run: an unnamed check is known by its command, and `setup` names a component's setup commands; give the check a `name`"])
    expect(parsePolicy('[[merge_check]]\nname = "setup"\nrun = "x"\n').checks.map((c) => c.id)).toEqual(["setup"])
  })

  test("two components of one name are both refused", () => {
    const text = 'schema_version = 3\nname = "api"\n'
    expect(problems([], [["server/api/atelier-component.toml", text], ["client/api/atelier-component.toml", text]])).toEqual([
      "client/api/atelier-component.toml: name: `api` names the components in client/api and server/api; each component's name is unique",
      "server/api/atelier-component.toml: name: `api` names the components in client/api and server/api; each component's name is unique",
    ])
  })

  test("a descriptor that cannot be read as one is a problem of its own", () => {
    const found = scan(new Set(["a/atelier-component.toml", "b/atelier-component.toml"]), (p) =>
      p === "a/atelier-component.toml" ? { problem: "the descriptor is not a regular file" } : { bytes: new Uint8Array([0xff, 0xfe]) },
    )
    expect(found instanceof Catalog ? [] : found.map(problemLine)).toEqual(["a/atelier-component.toml: the descriptor is not a regular file", "b/atelier-component.toml: the file is not UTF-8"])
  })

  test("a descriptor under the records directory is refused", () => {
    expect(problems([], [[".atelier/items/x/atelier-component.toml", 'schema_version = 3\nname = "x"\n']])).toEqual([
      ".atelier/items/x/atelier-component.toml: a component's descriptor cannot sit under .atelier/: that directory holds the records and config.toml, and no component",
    ])
  })

  test("problems are ordered by path as Rust orders them, component by component", () => {
    const text = 'schema_version = 3\nname = "x"\nowner = 1\n'
    const found = problems([], [["a-b/atelier-component.toml", text], ["a/atelier-component.toml", text]])
    expect(found.map((f) => f.split(":")[0])).toEqual(["a/atelier-component.toml", "a-b/atelier-component.toml"])
  })
})

/** `desk` with a nested `desk/api`, and `gen` and `tools` watching paths outside them. */
function nested(): Catalog {
  return valid(
    [],
    [
      [
        "desk/atelier-component.toml",
        `schema_version = 3
name = "desk"
watch = ["Cargo.lock", "!desk/vendor/**"]

[[merge_check]]
name = "tests"
run = "pnpm test"

[[merge_check]]
name = "types"
run = "pnpm typecheck"
paths = ["desk/src/**/*.ts", "!desk/src/legacy/**"]
`,
      ],
      ["desk/api/atelier-component.toml", 'schema_version = 3\nname = "desk-api"\n[[merge_check]]\nrun = "cargo test"\n'],
      ["crates/gen/atelier-component.toml", 'schema_version = 3\nname = "gen"\nwatch = ["!crates/gen/out/**"]\n'],
      ["tools/atelier-component.toml", 'schema_version = 3\nname = "tools"\nwatch = ["crates/*/build.rs", "**/*.sh"]\n'],
    ],
  )
}

function selectedIn(catalog: Catalog, paths: string[]): string[] {
  return catalog.selected(paths).flatMap(({ component, checks }) => checks.map((c) => checkId(component, c)))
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

  test("a change to the config or a descriptor selects every check it governs", () => {
    const catalog = nested()
    expect(selectedIn(catalog, [".atelier/config.toml"])).toEqual(["desk:tests", "desk:types", "desk-api:cargo test"])
    expect(selectedIn(catalog, ["desk/atelier-component.toml"])).toEqual(["desk:tests", "desk:types"])
    // A descriptor touches its component even where `watch` excludes it.
    const x = valid([], [["x/atelier-component.toml", 'schema_version = 3\nname = "x"\nwatch = ["!x/**"]\n[[merge_check]]\nrun = "t"\npaths = ["x/src/**"]\n']])
    expect(names(x.touched(["x/atelier-component.toml"]))).toEqual(["x"])
    expect(selectedIn(x, ["x/atelier-component.toml"])).toEqual(["x:t"])
    expect(selectedIn(x, ["x/src/a"])).toEqual([])
  })
})

describe("root checks", () => {
  const config = (checks: string) => `schema_version = 3\nslug = "demo"\nbase_branch = "main"\n${checks}`

  test("a root check with paths runs only when they match or the config changes", () => {
    const policy = parsePolicy(config('[[merge_check]]\nrun = "always"\n\n[[merge_check]]\nname = "rust"\nrun = "cargo test"\ncwd = "crates"\npaths = ["crates/**", "Cargo.*", "!crates/**/*.md"]\n'))
    expect(policy.components).toBe(false)
    const ids = (paths: string[]) => policy.checks.filter((c) => paths.includes(".atelier/config.toml") || !c.paths.length || paths.some((p) => Globs.valid(c.paths).matches(p))).map((c) => c.id)
    expect(ids(["desk/a.ts"])).toEqual(["always"])
    expect(ids(["crates/a/src/lib.rs"])).toEqual(["always", "rust"])
    expect(ids(["Cargo.lock"])).toEqual(["always", "rust"])
    expect(ids(["crates/a/README.md"])).toEqual(["always"])
    expect(ids([".atelier/config.toml"])).toEqual(["always", "rust"])
    expect(policy.checks.map((c) => c.cwd)).toEqual(["", "crates"])
  })

  test("a config with invalid root check fields does not read", () => {
    for (const [checks, said] of [
      ['[[merge_check]]\nname = "Rust Tests"\nrun = "x"\n', "merge_check 1: name: `Rust Tests` is not a slug"],
      ['[[merge_check]]\nrun = "x"\ncwd = "/srv"\n', "merge_check 1: cwd: `/srv` starts with `/`"],
      ['[[merge_check]]\nrun = "x"\ncwd = "a/../.."\n', "merge_check 1: cwd: `a/../..` leaves the repository"],
      ['[[merge_check]]\nrun = "x"\npaths = ["a/["]\n', "merge_check 1: paths: `a/[` is not a glob"],
      ['[[merge_check]]\nrun = " "\n', "merge_check 1: `run` is empty"],
      ['[[merge_check]]\nname = "t"\nrun = "x"\n\n[[merge_check]]\nname = "t"\nrun = "y"\n', "merge_check 2: `t` names another check too"],
      ['[[merge_check]]\nrun = "t"\n\n[[merge_check]]\nname = "t"\nrun = "y"\n', "merge_check 2: `t` names another check too"],
      ['[[merge_check]]\nrun = "x"\ntimeout = 1\n', "fields no merge check has: timeout"],
      ['components = "yes"\n', "components is not true or false"],
    ] as const)
      expect(() => parsePolicy(config(checks))).toThrow(said)
    // A root check may be named `setup`, and two unnamed checks may run the same command.
    parsePolicy(config('[[merge_check]]\nname = "setup"\nrun = "x"\n'))
    expect(parsePolicy(config('components = true\n[[merge_check]]\nrun = "x"\n\n[[merge_check]]\nrun = "x"\n'))).toEqual({
      components: true,
      checks: [
        { id: "x", run: "x", cwd: "", paths: [] },
        { id: "x", run: "x", cwd: "", paths: [] },
      ],
    })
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
    expect(problems([], [["desk/atelier-component.toml", 'schema_version = 3\nname = "desk"\nwatch = ["./api/"]\n']])[0]).toStartWith("desk/atelier-component.toml: watch: `./api/` never matches")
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
  writeFileSync(join(repo, path), text)
}

function commit(repo: string, message: string): string {
  sh(repo, "add", "-A")
  sh(repo, "commit", "-qm", message)
  return sh(repo, "rev-parse", "HEAD")
}

const CONFIG = 'schema_version = 3\nslug = "demo"\nbase_branch = "main"\ncomponents = true\n\n[[merge_check]]\nname = "rust"\nrun = "true"\npaths = ["crates/**"]\n'

/** A repository whose base holds `config` and the components `api` and `ui`, each with a check `tests`. */
function repository(config = CONFIG): { repo: string; base: string } {
  const repo = mkdtempSync(join(tmpdir(), "atelier-components-"))
  dirs.push(repo)
  sh(repo, "init", "-q", "-b", "main")
  put(repo, ".atelier/config.toml", config)
  for (const name of ["api", "ui"]) put(repo, `${name}/atelier-component.toml`, `schema_version = 3\nname = "${name}"\n\n[[merge_check]]\nname = "tests"\nrun = "true"\n`)
  return { repo, base: commit(repo, "base") }
}

async function selection(repo: string, config: string, base: string, merged: string): Promise<Selection | Invalid> {
  const git = new Git(repo)
  const policy: Policy = parsePolicy(config)
  return Effect.runPromise(Effect.gen(function* () {
    return yield* select(git, policy, base, merged, yield* git.changedPaths(base, merged))
  }))
}

async function chosen(repo: string, config: string, base: string, merged: string): Promise<Selection> {
  const s = await selection(repo, config, base, merged)
  if ("invalid" in s) throw new Error(s.problems.map(problemLine).join("\n"))
  return s
}

const picked = (s: Selection) => [selectedIds(s), [...s.skipped]]

describe("selection in a repository", () => {
  test("a diff that fails is an error and never an empty selection", async () => {
    const { repo, base } = repository()
    put(repo, "ui/file", "ui\n")
    const head = commit(repo, "ui")
    expect(picked(await chosen(repo, CONFIG, base, head))).toEqual([["ui:tests"], ["rust", "api:tests"]])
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
    put(repo, "web/atelier-component.toml", 'schema_version = 3\nname = "web"\n\n[[merge_check]]\nrun = "true"\n')
    const head = commit(repo, "ui and web")
    sh(repo, "switch", "-q", "main")
    put(repo, "api/file", "api\n")
    const tip = commit(repo, "api")
    const tree = sh(repo, "merge-tree", "--write-tree", tip, head)
    const fromTree = await chosen(repo, CONFIG, tip, tree)
    expect(picked(fromTree)).toEqual([["ui:tests", "web:true"], ["rust", "api:tests"]])
    const merged = sh(repo, "commit-tree", tree, "-p", tip, "-p", head, "-m", "merge")
    expect(await chosen(repo, CONFIG, tip, merged)).toEqual(fromTree)
  })

  test("a changed path that is not UTF-8 still selects its component", async () => {
    const { repo, base } = repository()
    writeFileSync(Buffer.concat([Buffer.from(join(repo, "ui/caf")), Buffer.from([0xe9])]), "ui\n")
    const head = commit(repo, "ui")
    expect(selectedIds(await chosen(repo, CONFIG, base, head))).toEqual(["ui:tests"])
  })

  test("a root check that shares a component check's identity is refused", async () => {
    const clashing = 'schema_version = 3\nslug = "demo"\nbase_branch = "main"\ncomponents = true\n\n[[merge_check]]\nrun = "ui:tests"\n'
    const { repo, base } = repository(clashing)
    put(repo, "ui/file", "ui\n")
    const head = commit(repo, "ui")
    const s = (await selection(repo, clashing, base, head)) as Invalid
    expect(s.invalid).toBe("merged")
    expect(problemLine(s.problems[0]!)).toBe(
      ".atelier/config.toml: merge_check 1: `ui:tests` is also a component check's or setup's identity, so ATELIER_SKIP could not tell them apart; give the root check a `name`",
    )
  })

  test("with components off only root checks are selected, but descriptors are still validated", async () => {
    const off = 'schema_version = 3\nslug = "demo"\nbase_branch = "main"\n\n[[merge_check]]\nname = "rust"\nrun = "true"\npaths = ["crates/**"]\n'
    const { repo, base } = repository(off)
    put(repo, "ui/file", "ui\n")
    put(repo, "crates/lib.rs", "lib\n")
    const head = commit(repo, "ui and crates")
    expect(picked(await chosen(repo, off, base, head))).toEqual([["rust"], []])
    put(repo, "ui/atelier-component.toml", 'schema_version = 3\nname = "api"\n')
    const broken = commit(repo, "rename ui to api")
    expect(((await selection(repo, off, base, broken)) as Invalid).invalid).toBe("merged")
  })

  test("a component renamed in place frees its old name for another", async () => {
    const { repo, base } = repository()
    put(repo, "ui/atelier-component.toml", 'schema_version = 3\nname = "ui-v2"\n\n[[merge_check]]\nname = "tests"\nrun = "true"\n')
    put(repo, "web/atelier-component.toml", 'schema_version = 3\nname = "ui"\n\n[[merge_check]]\nname = "web"\nrun = "true"\n')
    const head = commit(repo, "rename ui and reuse its name")
    const s = await chosen(repo, CONFIG, base, head)
    expect(picked(s)).toEqual([["ui:web", "ui-v2:tests"], ["rust", "api:tests"]])
    expect(s.gone).toEqual([])
  })

  test("a floating-point schema version refuses a merge's selection, and a leading U+FEFF stays in a component's directory", async () => {
    const { repo, base } = repository()
    put(repo, "web/atelier-component.toml", 'schema_version = 3.0\nname = "web"\n')
    const floating = commit(repo, "web")
    expect(((await selection(repo, CONFIG, base, floating)) as Invalid).problems.map(problemLine)).toEqual(["web/atelier-component.toml: schema_version: invalid type: 3.0 is not an integer"])
    sh(repo, "switch", "-q", "--detach", base)
    put(repo, "web/atelier-component.toml", '"\\u0073chema_version" = 3.0\nname = "web"\n')
    const escaped = commit(repo, "web")
    expect(((await selection(repo, CONFIG, base, escaped)) as Invalid).problems.map(problemLine)).toEqual(["web/atelier-component.toml: schema_version: invalid type: 3.0 is not an integer"])
    sh(repo, "switch", "-q", "--detach", base)
    put(repo, "\uFEFFweb/atelier-component.toml", 'schema_version = 3\nname = "web"\n[[merge_check]]\nname = "t"\nrun = "true"\n')
    const added = commit(repo, "web")
    const s = await chosen(repo, CONFIG, base, added)
    expect(s.components.map((c) => [c.name, c.dir, c.checks.map((x) => x.cwd)])).toEqual([["web", "\uFEFFweb", ["\uFEFFweb"]]])
    expect(s.changed).toEqual(["\uFEFFweb/atelier-component.toml"])
  })

  test("a descriptor that is a symbolic link, or whose path is not UTF-8, is a problem and never skipped", async () => {
    const { repo } = repository()
    put(repo, "real.toml", 'schema_version = 3\nname = "web"\n')
    mkdirSync(join(repo, "web"))
    symlinkSync("../real.toml", join(repo, "web/atelier-component.toml"))
    const linked = commit(repo, "linked")
    const r = (await Effect.runPromise(catalogAt(new Git(repo), linked))) as readonly { message: string }[]
    expect(r.map((p) => p.message)).toEqual([`web/atelier-component.toml in ${linked} is not a regular file (mode 120000)`])
    sh(repo, "rm", "-q", "web/atelier-component.toml")
    const odd = Buffer.concat([Buffer.from(join(repo, "x")), Buffer.from([0xff])])
    mkdirSync(odd)
    writeFileSync(Buffer.concat([odd, Buffer.from("/atelier-component.toml")]), 'schema_version = 3\nname = "odd"\n')
    const unnamed = commit(repo, "odd")
    const u = (await Effect.runPromise(catalogAt(new Git(repo), unnamed))) as readonly { file: string; message: string }[]
    expect(u.map((p) => [p.file, p.message])).toEqual([["x\\xff/atelier-component.toml", "the descriptor's path is not UTF-8, so no component can be read from it: rename its directory"]])
  })
})

// Where CI names a Rust `atelier` built from the same commit, its `affected <base> <head>` is
// `components::select` on those commits: each glob and selection rule here must agree with it.
describe.if(!!process.env.ATELIER_BASELINE)("parity with the Rust tool", () => {
  const WATCH = ["*", "a/?", "**/c", "a/**", "a/**/c", "a**", "**a", "{a,b}/x", "{a,b/**}", "[ab]", "[!ab]", "[a-c]x", "[]]", "[-a]", "[[:digit:]]x", "\\*", "a,b", "café", "caf?", "caf??", "*.rs", "!a/**"]
  const PATHS = ["a", "b", "q", "x", "a/b", "a/c", "a/b/b/c", "b/x", "b/c/d", "q/x", "ab", "xa", "bx", "]", "-", "7x", "*", "a,b", "café", "cafe", "z.rs", "d/z.rs"]

  function affected(repo: string, base: string, head: string): { runs: string[]; touched: string[] } {
    const p = Bun.spawnSync([process.env.ATELIER_BASELINE!, "affected", base, head], { cwd: repo, stdout: "pipe", stderr: "pipe", env: { ...process.env, T3CODE_THREAD_ID: "parity" } })
    const out = p.stdout.toString()
    if (p.exitCode) throw new Error(`atelier affected ${base} ${head} exited ${p.exitCode}: ${out}${p.stderr.toString()}`)
    const lines = out.split("\n")
    const components = lines.find((l) => l.startsWith("Components: "))!.slice("Components: ".length)
    return { runs: lines.filter((l) => l.startsWith("Runs: ")).map((l) => l.slice(6)), touched: components === "none touched" ? [] : components.split(", ") }
  }

  test("each glob selects the paths Rust's globset does", async () => {
    const config = 'schema_version = 3\nslug = "demo"\nbase_branch = "main"\ncomponents = true\n'
    const repo = mkdtempSync(join(tmpdir(), "atelier-parity-"))
    dirs.push(repo)
    sh(repo, "init", "-q", "-b", "main")
    put(repo, ".atelier/config.toml", config)
    WATCH.forEach((glob, n) => {
      const watch = glob.startsWith("!") ? `["**", ${JSON.stringify(glob)}]` : `[${JSON.stringify(glob)}]`
      put(repo, `w${n}/atelier-component.toml`, `schema_version = 3\nname = "w${n}"\nwatch = ${watch}\n\n[[merge_check]]\nname = "t"\nrun = "true"\npaths = ${watch}\n`)
    })
    const base = commit(repo, "base")
    for (const path of PATHS) {
      sh(repo, "switch", "-q", "--detach", base)
      put(repo, path, "x\n")
      const head = commit(repo, path)
      const ts = await chosen(repo, config, base, head)
      const rust = affected(repo, base, head)
      expect([path, selectedIds(ts), [...ts.touched]]).toEqual([path, rust.runs, rust.touched])
    }
    // 22 commits, selections and Rust runs: past bun's 5-second default on CI's runners.
  }, 120_000)

  test("moves, renames, deletions, setup and the configuration select what Rust selects", async () => {
    const { repo, base } = repository()
    const cases: [string, () => void][] = [
      ["edit api's descriptor", () => put(repo, "api/atelier-component.toml", 'schema_version = 3\nname = "api"\n')],
      ["move api", () => sh(repo, "mv", "api", "server")],
      ["delete ui", () => sh(repo, "rm", "-rq", "ui")],
      ["rename ui in place", () => put(repo, "ui/atelier-component.toml", 'schema_version = 3\nname = "web"\n[[merge_check]]\nrun = "true"\n')],
      ["change the config", () => put(repo, ".atelier/config.toml", CONFIG + "\n")],
      ["add a component with setup", () => put(repo, "web/atelier-component.toml", 'schema_version = 3\nname = "web"\nsetup = ["true"]\n[[merge_check]]\nname = "t"\nrun = "true"\n')],
      ["touch crates", () => put(repo, "crates/a.rs", "a\n")],
    ]
    for (const [what, change] of cases) {
      sh(repo, "switch", "-q", "--detach", base)
      change()
      const head = commit(repo, what)
      const ts = await chosen(repo, CONFIG, base, head)
      const rust = affected(repo, base, head)
      expect([what, selectedIds(ts), [...ts.touched]]).toEqual([what, rust.runs, rust.touched])
    }
  }, 60_000)
})
