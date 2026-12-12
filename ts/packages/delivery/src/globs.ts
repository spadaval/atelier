// Paths in a component's or a merge check's fields: globs from the
// repository's root, and paths resolved within it. Ported from
// crates/atelier-core/src/components/paths.rs, whose globs are globset
// 0.4.22's with `literal_separator(true)`: the parser and its regular
// expression are ported here as globset writes them, so a glob matches the
// same paths and is refused for the same reasons in both tools.
//
// globset matches a path's UTF-8 bytes with a byte-wise expression, so `?`
// stands for one byte and a class for one byte. Here a path and each literal
// are turned into one character per byte (`bytes`) before matching, which
// keeps that.

type Range = readonly [number, number]
type Token =
  | { readonly t: "literal"; readonly c: number }
  | { readonly t: "any" }
  | { readonly t: "star" }
  | { readonly t: "prefix" }
  | { readonly t: "suffix" }
  | { readonly t: "middle" }
  | { readonly t: "class"; readonly negated: boolean; readonly ranges: Range[] }
  | { readonly t: "alternates"; readonly branches: Token[][] }

const SLASH = 0x2f
const POSIX: Record<string, Range[]> = {
  alnum: [[0x30, 0x39], [0x41, 0x5a], [0x61, 0x7a]],
  alpha: [[0x41, 0x5a], [0x61, 0x7a]],
  blank: [[0x09, 0x09], [0x20, 0x20]],
  cntrl: [[0x00, 0x1f], [0x7f, 0x7f]],
  digit: [[0x30, 0x39]],
  graph: [[0x21, 0x7e]],
  lower: [[0x61, 0x7a]],
  print: [[0x20, 0x7e]],
  punct: [[0x21, 0x2f], [0x3a, 0x40], [0x5b, 0x60], [0x7b, 0x7e]],
  space: [[0x09, 0x0d], [0x20, 0x20]],
  upper: [[0x41, 0x5a]],
  xdigit: [[0x30, 0x39], [0x41, 0x46], [0x61, 0x66]],
}

class GlobError extends Error {}

const UNCLOSED_ALTERNATES = "unclosed alternate group; missing '}' (maybe escape '{' with '[{]'?)"
const UNOPENED_ALTERNATES = "unopened alternate group; missing '{' (maybe escape '}' with '[}]'?)"

/** globset's parser (glob.rs, `Parser`), over code points. */
class Parser {
  private at = 0
  private prev: number | undefined
  private cur: number | undefined
  private readonly stack: number[] = []
  readonly branches: Token[][] = [[]]

  constructor(private readonly chars: readonly number[]) {}

  private bump(): number | undefined {
    this.prev = this.cur
    this.cur = this.chars[this.at]
    if (this.at < this.chars.length) this.at++
    return this.cur
  }
  private peek(): number | undefined {
    return this.chars[this.at]
  }
  private push(tok: Token) {
    const last = this.branches.at(-1)
    if (!last) throw new GlobError(UNOPENED_ALTERNATES)
    last.push(tok)
  }
  private pop(): Token {
    const last = this.branches.at(-1)
    if (!last) throw new GlobError(UNOPENED_ALTERNATES)
    const tok = last.pop()
    // globset unwraps here; its parser never pops an empty branch.
    if (!tok) throw new GlobError("invalid use of **; must be one path component")
    return tok
  }
  private haveTokens(): boolean {
    const last = this.branches.at(-1)
    if (!last) throw new GlobError(UNOPENED_ALTERNATES)
    return last.length > 0
  }

  parse() {
    for (let c = this.bump(); c !== undefined; c = this.bump()) {
      const ch = String.fromCodePoint(c)
      if (ch === "?") this.push({ t: "any" })
      else if (ch === "*") this.star()
      else if (ch === "[") this.klass()
      else if (ch === "{") {
        if (this.stack.length >= 100) throw new GlobError("alternate groups nested too deeply")
        this.stack.push(this.branches.length)
        this.branches.push([])
      } else if (ch === "}") {
        const start = this.stack.pop()
        if (start === undefined) throw new GlobError(UNOPENED_ALTERNATES)
        this.push({ t: "alternates", branches: this.branches.splice(start) })
      } else if (ch === ",") {
        if (!this.stack.length) this.push({ t: "literal", c })
        else this.branches.push([])
      } else if (ch === "\\") {
        // backslash_escape is on where `\` is no separator, as on Unix.
        const next = this.bump()
        if (next === undefined) throw new GlobError("dangling '\\'")
        this.push({ t: "literal", c: next })
      } else this.push({ t: "literal", c })
    }
    if (this.branches.length > 1) throw new GlobError(UNCLOSED_ALTERNATES)
  }

  private star() {
    const prev = this.prev
    if (this.peek() !== 0x2a) return this.push({ t: "star" })
    this.bump()
    const sep = (c: number | undefined) => c === SLASH
    if (!this.haveTokens()) {
      const next = this.peek()
      if (next !== undefined && !sep(next)) {
        this.push({ t: "star" })
        this.push({ t: "star" })
      } else {
        this.push({ t: "prefix" })
        this.bump()
      }
      return
    }
    if (!sep(prev) && (this.branches.length <= 1 || (prev !== 0x2c && prev !== 0x7b))) {
      this.push({ t: "star" })
      this.push({ t: "star" })
      return
    }
    let suffix: boolean
    const next = this.peek()
    if (next === undefined) {
      this.bump()
      suffix = true
    } else if ((next === 0x2c || next === 0x7d) && this.branches.length >= 2) suffix = true
    else if (sep(next)) {
      this.bump()
      suffix = false
    } else {
      this.push({ t: "star" })
      this.push({ t: "star" })
      return
    }
    const popped = this.pop()
    if (popped.t === "prefix" || popped.t === "suffix") this.push(popped)
    else this.push({ t: suffix ? "suffix" : "middle" })
  }

  private klass() {
    const ranges: [number, number][] = []
    const extend = (r: [number, number], c: number) => {
      r[1] = c
      if (r[1] < r[0]) throw new GlobError(`invalid range; '${String.fromCodePoint(r[0])}' > '${String.fromCodePoint(r[1])}'`)
    }
    let negated = false
    if (this.peek() === 0x21 || this.peek() === 0x5e) {
      this.bump()
      negated = true
    }
    let first = true
    let inRange = false
    for (;;) {
      const c = this.bump()
      if (c === undefined) throw new GlobError("unclosed character class; missing ']'")
      if (c === 0x5d) {
        if (first) ranges.push([c, c])
        else break
      } else if (c === 0x2d) {
        if (first) ranges.push([c, c])
        else if (inRange) {
          extend(ranges.at(-1)!, c)
          inRange = false
        } else inRange = true
      } else if (c === 0x5b && !inRange && this.peek() === 0x3a) {
        const posix = this.posix()
        if (posix) ranges.push(...posix.map((r): [number, number] => [r[0], r[1]]))
        else ranges.push([0x5b, 0x5b])
        inRange = false
      } else {
        if (inRange) extend(ranges.at(-1)!, c)
        else ranges.push([c, c])
        inRange = false
      }
      first = false
    }
    if (inRange) ranges.push([0x2d, 0x2d])
    this.push({ t: "class", negated, ranges })
  }

  /** `[:name:]` inside a class; as in globset, an unknown name is consumed and reads as no class. */
  private posix(): Range[] | undefined {
    const saved = [this.at, this.prev, this.cur] as const
    const restore = () => {
      ;[this.at, this.prev, this.cur] = saved
    }
    if (this.bump() !== 0x3a) {
      restore()
      return undefined
    }
    let name = ""
    for (;;) {
      const c = this.bump()
      if (c === 0x3a && this.peek() === 0x5d) {
        this.bump()
        return POSIX[name]
      }
      if (c !== undefined && c >= 0x61 && c <= 0x7a && name.length < 8) name += String.fromCodePoint(c)
      else {
        restore()
        return undefined
      }
    }
  }
}

const encoder = new TextEncoder()

/** One character per UTF-8 byte of `text`, as globset's byte-wise expression reads it. */
export function bytes(text: string): string {
  let out = ""
  for (const b of encoder.encode(text)) out += String.fromCharCode(b)
  return out
}

/** A code point as escaped bytes, as globset's `char_to_escaped_literal` writes it. */
function literal(c: number): string {
  let out = ""
  for (const b of encoder.encode(String.fromCodePoint(c))) out += `\\x${b.toString(16).padStart(2, "0")}`
  return out
}

/** globset's `tokens_to_regex` with `literal_separator(true)`. */
function regex(tokens: readonly Token[]): string {
  let re = ""
  for (const tok of tokens) {
    switch (tok.t) {
      case "literal":
        re += literal(tok.c)
        break
      case "any":
        re += "[^/]"
        break
      case "star":
        re += "[^/]*"
        break
      case "prefix":
        re += "(?:/?|[\\s\\S]*/)"
        break
      case "suffix":
        re += "/[\\s\\S]*"
        break
      case "middle":
        re += "(?:/|/[\\s\\S]*/)"
        break
      case "class": {
        let ranges: Range[] = tok.ranges
        if (!tok.negated) {
          const kept: Range[] = []
          for (const [s, e] of tok.ranges) {
            if (s > SLASH || e < SLASH) kept.push([s, e])
            else if (s === SLASH && e === SLASH) continue
            else if (s === SLASH) kept.push([0x30, e])
            else if (e === SLASH) kept.push([s, 0x2e])
            else kept.push([s, 0x2e], [0x30, e])
          }
          ranges = kept
        }
        if (!ranges.length) re += "[^\\s\\S]"
        else re += `[${tok.negated ? "^/" : ""}${ranges.map(([s, e]) => (s === e ? literal(s) : `${literal(s)}-${literal(e)}`)).join("")}]`
        break
      }
      case "alternates": {
        const parts = tok.branches.map(regex).filter((p) => p !== "")
        if (parts.length) re += `(?:${parts.join("|")})`
        break
      }
    }
  }
  return re
}

/** The expression globset compiles `glob` to, or why it is not a glob. */
function compile(glob: string): RegExp {
  const p = new Parser([...glob].map((c) => c.codePointAt(0)!))
  p.parse()
  const tokens = p.branches[0]!
  const body = tokens.length === 1 && tokens[0]!.t === "prefix" ? "[\\s\\S]*" : regex(tokens)
  try {
    return new RegExp(`^${body}$`)
  } catch (e) {
    throw new GlobError((e as Error).message)
  }
}

/**
 * A list of globs from the repository's root, each an inclusion or, with `!`
 * before it, an exclusion. `*` and `?` stay within one path segment; `**`
 * crosses them.
 */
export class Globs {
  private constructor(
    private readonly include: readonly RegExp[],
    private readonly exclude: readonly RegExp[],
  ) {}

  /** The globs `patterns` write, or why one is not a glob (a string). */
  static of(patterns: readonly string[]): Globs | string {
    const include: RegExp[] = []
    const exclude: RegExp[] = []
    for (const pattern of patterns) {
      const negated = pattern.startsWith("!")
      const glob = negated ? pattern.slice(1) : pattern
      if (!glob) return `\`${pattern}\` is not a glob: it is empty`
      if (glob.startsWith("/") || glob.split("/").includes("..")) return `\`${pattern}\` is not a glob from the repository's root: drop the leading \`/\` and any \`..\``
      // Git names files from the root, with no `./` before them and no `/` after, so such a glob would select nothing, silently.
      if (glob.startsWith("./") || glob.endsWith("/")) {
        let wanted = glob.replace(/^(\.\/)+/, "")
        if (wanted.endsWith("/")) wanted += "**"
        return `\`${pattern}\` never matches: Git names a changed file from the repository's root, with no leading \`./\` and no trailing \`/\`; write \`${negated ? "!" : ""}${wanted}\``
      }
      try {
        ;(negated ? exclude : include).push(compile(glob))
      } catch (e) {
        if (!(e instanceof GlobError)) throw e
        return `\`${pattern}\` is not a glob: ${e.message}`
      }
    }
    return new Globs(include, exclude)
  }

  /** `Globs.of` for patterns already validated; throws on a pattern that is not a glob. */
  static valid(patterns: readonly string[]): Globs {
    const g = Globs.of(patterns)
    if (typeof g === "string") throw new Error(`a validated glob does not compile: ${g}`)
    return g
  }

  /** Whether `path` matches an inclusion. */
  includes(path: string): boolean {
    const b = bytes(path)
    return this.include.some((r) => r.test(b))
  }

  /** Whether `path` matches an exclusion. */
  excludes(path: string): boolean {
    const b = bytes(path)
    return this.exclude.some((r) => r.test(b))
  }

  /** Whether `path` matches an inclusion and no exclusion. */
  matches(path: string): boolean {
    return this.includes(path) && !this.excludes(path)
  }
}

/**
 * `path`, relative to the directory `dir` (both from the repository's root,
 * `""` the root itself), as a path from the root with no `.` or `..` left:
 * `""` for the root. A string that is not a path from `dir` inside the
 * repository is returned as `{ problem }`.
 */
export function resolve(dir: string, path: string): string | { problem: string } {
  if (!path) return { problem: "the path is empty" }
  if (path.startsWith("/")) return { problem: `\`${path}\` starts with \`/\`: give it relative to ${dir === "" ? "the repository's root" : `the component's directory, ${dir}`}` }
  const parts = dir.split("/").filter(Boolean)
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue
    if (part === "..") {
      if (parts.pop() === undefined) return { problem: `\`${path}\` leaves the repository` }
    } else parts.push(part)
  }
  return parts.join("/")
}
