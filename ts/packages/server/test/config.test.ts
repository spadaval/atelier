// The Desk's configuration: the Rust service's file loads, and a key or a
// value that would widen what the Desk answers to is refused.
import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { ConfigProblem, loadConfig, parseConfig } from "../src/config.ts"

const parse = (raw: Record<string, unknown>) => parseConfig({ caller: "human", repos: ["/r/one"], ...raw }, "/home/me/.config/atelier-server/config.toml")

describe("configuration", () => {
  test("a Rust configuration loads with its defaults, [t3] and [notify] included", () => {
    const c = parse({ roots: ["~/projects"], t3: { command: "~/bin/t3", url: "http://127.0.0.1:3773" }, notify: { command: ["notify-send"] } })
    expect(c.fetchSeconds).toBe(300)
    expect(c.listen).toEqual([{ hostname: "127.0.0.1", port: 3780 }])
    expect(c.hosts).toEqual(["localhost", "127.0.0.1", "[::1]"])
    expect(c.t3?.url).toBe("http://127.0.0.1:3773")
    expect(c.roots[0]).not.toStartWith("~")
  })

  test("state is under ~/.cache/atelier-server unless the file names another directory", () => {
    expect(parse({}).state).toBe(join(homedir(), ".cache/atelier-server"))
    expect(parse({ state: "~/.cache/atelier-desk" }).state).toBe(join(homedir(), ".cache/atelier-desk"))
  })

  test("data is under ~/.local/share/atelier-server unless the file names another directory", () => {
    expect(parse({}).data).toBe(join(homedir(), ".local/share/atelier-server/data"))
    expect(parse({ data: "/srv/cards" }).data).toBe("/srv/cards")
    expect(parse({ data: "../cards" }).data).toBe("/home/me/.config/cards")
    expect(() => parse({ data: 1 })).toThrow("data is not a string")
  })

  test("the cards token is beside the configuration unless the file names another path", () => {
    expect(parse({}).cardsTokenFile).toBe("/home/me/.config/atelier-server/cards-token")
    expect(parse({ cards_token_file: "~/keys/cards" }).cardsTokenFile).toBe(join(homedir(), "keys/cards"))
    expect(parse({ cards_token_file: "../cards" }).cardsTokenFile).toBe("/home/me/.config/cards")
    expect(() => parse({ cards_token_file: 1 })).toThrow("cards_token_file is not a string")
  })

  test("data inside the user's cache directory is refused, however the path gets there", () => {
    const dir = mkdtempSync(join(tmpdir(), "atelier-config-"))
    const was = process.env.XDG_CACHE_HOME
    try {
      // Without the variable, or with a relative one, which its specification has ignored.
      for (const unset of [undefined, "", "cache"]) {
        if (unset === undefined) delete process.env.XDG_CACHE_HOME
        else process.env.XDG_CACHE_HOME = unset
        for (const data of ["~/.cache", "~/.cache/atelier-server/data", "~/.local/../.cache/x"]) expect(() => parse({ data })).toThrow("inside the cache directory")
        expect(parse({ data: "~/.cache-not/data" }).data).toBe(join(homedir(), ".cache-not/data"))
      }
      const cache = join(dir, "cache")
      process.env.XDG_CACHE_HOME = cache
      expect(() => parse({ data: join(cache, "data") })).toThrow(ConfigProblem)
      mkdirSync(cache)
      symlinkSync(cache, join(dir, "link"))
      expect(() => parse({ data: join(dir, "link/not/made/yet") })).toThrow(ConfigProblem)
      expect(parse({ data: join(dir, "data") }).data).toBe(join(dir, "data"))
      const file = join(dir, "config.toml")
      writeFileSync(file, `caller = "ada"\nrepos = ["/r"]\ndata = "cache/data"\n`)
      expect(() => loadConfig(file)).toThrow(ConfigProblem)
    } finally {
      if (was === undefined) delete process.env.XDG_CACHE_HOME
      else process.env.XDG_CACHE_HOME = was
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("a file written for atelier-desk loads unchanged once it holds no removed key", () => {
    // Every key an atelier-desk read that the server still reads, with the paths its installer wrote.
    const source = `caller = "ada"
repos = ["~/projects/atelier"]
roots = ["~/clones"]
program_repos = [{ path = "/r/programs", branch = "main" }]
fetch_seconds = 60
state = "~/.cache/atelier-desk"
gh = "/usr/bin/gh"
listen = ["127.0.0.1:3780", "192.0.2.10:3780"]
hosts = ["localhost", "127.0.0.1", "192.0.2.10", "desk.example"]
read_origins = ["t3code://app"]
library_sources = "library.json"
library_origins = ["t3code://app"]
private_notes_file = "/r/private.json"

[notify]
command = ["~/.local/share/atelier-desk/notify-mail", "personal"]

[t3]
command = "~/.local/share/atelier-desk/t3"
url = "http://127.0.0.1:3773/mcp"
`
    const dir = mkdtempSync(join(tmpdir(), "atelier-config-"))
    try {
      const file = join(dir, "config.toml")
      writeFileSync(file, source)
      const home = (path: string) => join(homedir(), path)
      expect(loadConfig(file)).toEqual({
        caller: "ada",
        repos: [home("projects/atelier")],
        roots: [home("clones")],
        programRepos: [{ dir: "/r/programs", name: "programs", branch: "main" }],
        fetchSeconds: 60,
        state: home(".cache/atelier-desk"),
        data: home(".local/share/atelier-server/data"),
        cardsTokenFile: join(dir, "cards-token"),
        gh: "/usr/bin/gh",
        listen: [
          { hostname: "127.0.0.1", port: 3780 },
          { hostname: "192.0.2.10", port: 3780 },
        ],
        hosts: ["localhost", "127.0.0.1", "192.0.2.10", "desk.example"],
        readOrigins: ["t3code://app"],
        librarySources: join(dir, "library.json"),
        libraryOrigins: ["t3code://app"],
        privateNotesFile: "/r/private.json",
        notify: { command: [home(".local/share/atelier-desk/notify-mail"), "personal"] },
        t3: { command: home(".local/share/atelier-desk/t3"), url: "http://127.0.0.1:3773/mcp" },
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("an unknown key is refused, at the top and in a table", () => {
    expect(() => parse({ surprise: 1 })).toThrow(ConfigProblem)
    expect(() => parse({ t3: { command: "t3", url: "http://x", extra: 1 } })).toThrow(ConfigProblem)
  })

  test("a removed key is refused by name, with what was removed and what to do", () => {
    const refused: [Record<string, unknown>, string][] = [
      [{ app: "~/app" }, "the configuration still has app, but the web app was removed: delete the line"],
      [{ embed_origins: ["t3code://app"] }, "the configuration still has embed_origins, but the web app was removed, and its embedded page with it: delete the line"],
      [{ url: "http://desk.example:3780" }, "the configuration still has url, but the links to the web app's pages were removed (the url under [t3] stays): delete the line"],
      [{ t3: { command: "t3", url: "http://x", session_message: "Plan it." } }, "[t3] still has session_message, but the planning sessions it opened from the web app were removed: delete the line"],
    ]
    for (const [raw, says] of refused) expect(() => parse(raw)).toThrow(new ConfigProblem(`/home/me/.config/atelier-server/config.toml: ${says}`))
    // A file that holds several learns of them all at once.
    expect(() => parse({ app: "~/app", embed_origins: [] })).toThrow(/still has app,.*\n.*still has embed_origins,/)
  })

  test("integration reads require an explicit desktop or serialized web origin", () => {
    expect(parse({}).readOrigins).toEqual([])
    const read_origins = ["t3code://app", "t3code-dev://app", "https://desk.example", "http://[::1]:5173"]
    expect(parse({ read_origins }).readOrigins).toEqual(read_origins)
    for (const origin of ["*", "null", "https://*.example", "https://host/path", "https://host:invalid", "file://host", "t3code://other", "http://username@host"])
      expect(() => parse({ read_origins: [origin] })).toThrow("read_origins")
  })

  test("a configuration with no caller or no repository is refused", () => {
    expect(() => parseConfig({ repos: ["/r"] }, "/c.toml")).toThrow(ConfigProblem)
    expect(() => parseConfig({ caller: "human" }, "/c.toml")).toThrow(ConfigProblem)
  })
})

test("program sources are explicit, distinct and independent of public repository discovery", () => {
  const c = parse({ repos: [], program_repos: [{ path: "one" }, { path: "/r/two", branch: "stable/main" }] })
  expect(c.programRepos).toEqual([
    { dir: "/home/me/.config/atelier-server/one", name: "one", branch: null },
    { dir: "/r/two", name: "two", branch: "stable/main" },
  ])
  expect(c.repos).toEqual([])
  for (const program_repos of [
    "one", [null], ["/r/one"], [{}], [{ path: "" }], [{ path: "/r/one", write: true }],
    [{ path: "/r/one", branch: "main~1" }], [{ path: "/r/one" }, { path: "/other/one" }],
  ]) expect(() => parse({ program_repos })).toThrow(ConfigProblem)
})

test("Library sources resolve from the operator config and allow a Library-only Desk", () => {
  const c = parseConfig({ caller: "human", library_sources: "reader/sources.json" }, "/config/desk.toml")
  expect(c.librarySources).toBe("/config/reader/sources.json")
  expect(c.libraryOrigins).toEqual([])
  expect(c.repos).toEqual([])
  expect(c.roots).toEqual([])
  expect(c.programRepos).toEqual([])
  expect(parse({ read_origins: ["t3code://app"] }).librarySources).toBeNull()
  expect(parse({ read_origins: ["t3code://app"] }).libraryOrigins).toEqual([])
  for (const library_sources of ["", "  ", [], {}, true, 12]) expect(() => parse({ library_sources })).toThrow("library_sources")
  expect(() => parseConfig({ caller: "human", library_origins: ["t3code://app"] }, "/config/desk.toml")).toThrow(ConfigProblem)
})

test("Library origins require exact web origins or either exact T3 desktop scheme", () => {
  const library_origins = ["t3code://app", "t3code-dev://app", "http://localhost:5173", "http://[::1]:3780", "https://desk.example"]
  expect(parse({ library_origins }).libraryOrigins).toEqual(library_origins)
  for (const origin of ["*", "null", "https://*.example", "http://host:80", "https://host/", "https://host:invalid", "file://host", "data:text/plain,x", "t3code://other", "t3code-dev://app/", "http://user@host"])
    expect(() => parse({ library_origins: [origin] })).toThrow("library_origins")
})

test("private notes are opt-in and permit a private-only Desk without discovering roots", () => {
  const c = parseConfig({ caller: "human", private_notes_file: "/config/private.json" }, "/config/desk.toml")
  expect(c.privateNotesFile).toBe("/config/private.json")
  expect(c.repos).toEqual([]); expect(c.roots).toEqual([]); expect(c.programRepos).toEqual([])
  expect(c.librarySources).toBeNull(); expect(c.libraryOrigins).toEqual([])
  expect(parse({}).privateNotesFile).toBeNull()
  for (const private_notes_file of ["", "relative.json", "~/private.json", 12, {}, []]) expect(() => parse({ private_notes_file })).toThrow("private_notes_file")
})
