// The Desk's configuration: the Rust service's file loads, and a key or a
// value that would widen what the Desk answers to is refused.
import { describe, expect, test } from "bun:test"
import { ConfigProblem, parseConfig } from "../src/config.ts"

const parse = (raw: Record<string, unknown>) => parseConfig({ caller: "human", repos: ["/r/one"], ...raw }, "/home/me/.config/atelier-desk/config.toml")

describe("configuration", () => {
  test("a Rust configuration loads with its defaults, [t3] and [notify] included", () => {
    const c = parse({ roots: ["~/projects"], t3: { command: "~/bin/t3", url: "http://127.0.0.1:3773" }, notify: { command: ["notify-send"] } })
    expect(c.fetchSeconds).toBe(300)
    expect(c.listen).toEqual([{ hostname: "127.0.0.1", port: 3780 }])
    expect(c.hosts).toEqual(["localhost", "127.0.0.1", "[::1]"])
    expect(c.t3?.url).toBe("http://127.0.0.1:3773")
    expect(c.roots[0]).not.toStartWith("~")
  })

  test("an unknown key is refused, at the top and in a table", () => {
    expect(() => parse({ surprise: 1 })).toThrow(ConfigProblem)
    expect(() => parse({ t3: { command: "t3", url: "http://x", extra: 1 } })).toThrow(ConfigProblem)
  })

  test("an embedding origin that is any page, or no origin, is refused", () => {
    for (const origin of ["*", "null", "https://host/path", "host:80"]) expect(() => parse({ embed_origins: [origin] })).toThrow(ConfigProblem)
    expect(parse({ embed_origins: ["t3code://app", "https://desk.example:8443"] }).embedOrigins).toHaveLength(2)
  })

  test("integration reads require an explicit desktop or serialized web origin", () => {
    expect(parse({ embed_origins: ["t3code://app"] }).readOrigins).toEqual([])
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
    { dir: "/home/me/.config/atelier-desk/one", name: "one", branch: null },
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
