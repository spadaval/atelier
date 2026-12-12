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

  test("a configuration with no caller or no repository is refused", () => {
    expect(() => parseConfig({ repos: ["/r"] }, "/c.toml")).toThrow(ConfigProblem)
    expect(() => parseConfig({ caller: "human" }, "/c.toml")).toThrow(ConfigProblem)
  })
})
