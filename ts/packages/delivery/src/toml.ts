// How a top-level key's value is spelled in a TOML document. Bun's TOML
// reader gives `3.0` and `3` as the same number, where Rust's serde reader
// tells a float from an integer, so a descriptor's `schema_version` must be
// read from its tokens to be judged as Rust judges it.
//
// The document must already parse (`Bun.TOML.parse`): this reader walks its
// tokens without validating them. It reads keys as TOML does (bare, basic
// with escapes, literal, dotted) and skips every value whole: basic and
// literal strings, single- and multi-line, arrays and inline tables that span
// lines, and comments. It stops at the first table header.

const WS = (c: string | undefined) => c === " " || c === "\t"
const NL = (c: string | undefined) => c === "\n" || c === "\r"
const BARE = /[A-Za-z0-9_-]/

/** Thrown where the document is not the valid TOML this reader expects. */
export class TomlTokens extends Error {}

class Reader {
  i = 0
  constructor(readonly s: string) {}

  at(n = 0) {
    return this.s[this.i + n]
  }
  starts(t: string) {
    return this.s.startsWith(t, this.i)
  }
  ws() {
    while (WS(this.at())) this.i++
  }
  /** Spaces, newlines and comments. */
  blank() {
    for (;;) {
      if (WS(this.at()) || NL(this.at())) this.i++
      else if (this.at() === "#") while (this.i < this.s.length && !NL(this.at())) this.i++
      else return
    }
  }
  fail(why: string): never {
    throw new TomlTokens(`${why} at offset ${this.i}`)
  }

  /** A basic string's content after its opening quote, escapes decoded; `multi` for `"""`. */
  basic(multi: boolean): string {
    let out = ""
    for (;;) {
      if (this.i >= this.s.length) this.fail("an unterminated string")
      if (multi ? this.starts('"""') : this.at() === '"') {
        this.i += multi ? 3 : 1
        // Up to two quotes may end a multi-line string's content.
        if (multi)
          for (let k = 0; k < 2 && this.at() === '"'; k++) {
            out += '"'
            this.i++
          }
        return out
      }
      const c = this.at()!
      if (c !== "\\") {
        out += c
        this.i++
        continue
      }
      const e = this.at(1)
      this.i += 2
      const simple: Record<string, string> = { b: "\b", t: "\t", n: "\n", f: "\f", r: "\r", e: "\x1b", '"': '"', "\\": "\\" }
      if (e !== undefined && e in simple) out += simple[e]
      else if (e === "x" || e === "u" || e === "U") {
        const len = e === "x" ? 2 : e === "u" ? 4 : 8
        out += String.fromCodePoint(parseInt(this.s.slice(this.i, this.i + len), 16))
        this.i += len
      } else if (multi && (WS(e) || NL(e))) {
        // A line-ending backslash trims the whitespace that follows.
        this.i--
        while (WS(this.at()) || NL(this.at())) this.i++
      } else this.fail("an unknown escape")
    }
  }

  /** A literal string's content after its opening quote; `multi` for `'''`. */
  literal(multi: boolean): string {
    const close = multi ? "'''" : "'"
    const end = this.s.indexOf(close, this.i)
    if (end < 0) this.fail("an unterminated string")
    let out = this.s.slice(this.i, end)
    this.i = end + close.length
    if (multi)
      for (let k = 0; k < 2 && this.at() === "'"; k++) {
        out += "'"
        this.i++
      }
    return out
  }

  /** One simple key. */
  simpleKey(): string {
    if (this.at() === '"') {
      this.i++
      return this.basic(false)
    }
    if (this.at() === "'") {
      this.i++
      return this.literal(false)
    }
    const start = this.i
    while (this.at() !== undefined && BARE.test(this.at()!)) this.i++
    if (this.i === start) this.fail("a key was expected")
    return this.s.slice(start, this.i)
  }

  /** A dotted key, its parts. */
  key(): string[] {
    const parts = [this.simpleKey()]
    for (;;) {
      this.ws()
      if (this.at() !== ".") return parts
      this.i++
      this.ws()
      parts.push(this.simpleKey())
    }
  }

  /** Skips one value; returns where it started and ended. */
  value(): void {
    const c = this.at()
    if (this.starts('"""')) {
      this.i += 3
      this.basic(true)
    } else if (this.starts("'''")) {
      this.i += 3
      this.literal(true)
    } else if (c === '"') {
      this.i++
      this.basic(false)
    } else if (c === "'") {
      this.i++
      this.literal(false)
    } else if (c === "[") {
      this.i++
      for (;;) {
        this.blank()
        if (this.at() === "]") return void this.i++
        if (this.at() === ",") {
          this.i++
          continue
        }
        if (this.i >= this.s.length) this.fail("an unterminated array")
        this.value()
      }
    } else if (c === "{") {
      this.i++
      for (;;) {
        this.blank()
        if (this.at() === "}") return void this.i++
        if (this.at() === ",") {
          this.i++
          continue
        }
        if (this.i >= this.s.length) this.fail("an unterminated inline table")
        this.key()
        this.ws()
        if (this.at() !== "=") this.fail("`=` was expected")
        this.i++
        this.ws()
        this.value()
      }
    } else {
      // A number, a boolean or a date and time, which may hold one space between its date and time.
      const start = this.i
      while (this.i < this.s.length && !WS(this.at()) && !NL(this.at()) && !",]}#".includes(this.at()!)) this.i++
      if (/^\d{4}-\d{2}-\d{2}$/.test(this.s.slice(start, this.i)) && this.at() === " " && /\d/.test(this.at(1) ?? "")) {
        this.i++
        while (this.i < this.s.length && !WS(this.at()) && !NL(this.at()) && !",]}#".includes(this.at()!)) this.i++
      }
      if (this.i === start) this.fail("a value was expected")
    }
  }
}

/**
 * How the top-level key `name` (one simple key, however quoted or escaped)
 * is spelled in `source`, a valid TOML document: its value's text, or
 * undefined where no top-level line sets it. Throws `TomlTokens` where the
 * document is not valid TOML.
 */
export function topLevelSpelling(source: string, name: string): string | undefined {
  const r = new Reader(source.startsWith("﻿") ? source.slice(1) : source)
  for (;;) {
    r.blank()
    if (r.i >= r.s.length || r.at() === "[") return undefined
    const key = r.key()
    r.ws()
    if (r.at() !== "=") r.fail("`=` was expected")
    r.i++
    r.ws()
    const start = r.i
    r.value()
    if (key.length === 1 && key[0] === name) return r.s.slice(start, r.i)
  }
}

/** Whether `text` spells a TOML integer, as opposed to a float or anything else. */
export function isTomlInteger(text: string): boolean {
  return /^[+-]?(?:0x[0-9A-Fa-f](?:_?[0-9A-Fa-f])*|0o[0-7](?:_?[0-7])*|0b[01](?:_?[01])*|[0-9](?:_?[0-9])*)$/.test(text)
}
