// Lightweight JS/TS lexical helpers for `atelier eval`:
// - `rewriteModuleSpecifiers`: rewrites static `import`/`export ... from` and
//   static-literal `import(...)` / `require(...)` specifiers without touching
//   comments, template text, or ordinary string literals.
// - `collectTopLevelDeclaredNames`: collects module-level declared/imported
//   identifiers from transpiled ESM JavaScript so injected eval bindings never
//   collide with a `--file` module's own top-level declarations.

type TokenKind = "ident" | "string" | "punct" | "other"

interface Token {
  readonly kind: TokenKind
  readonly value: string
  readonly start: number
  readonly end: number
  readonly line: number
  /** Decoded string value when `kind === "string"`. */
  readonly decoded?: string
}

const REGEX_PREV_KEYWORDS = new Set([
  "return",
  "throw",
  "case",
  "delete",
  "void",
  "typeof",
  "in",
  "instanceof",
  "new",
  "of",
  "yield",
  "await",
  "else",
  "do",
  "export",
  "default",
])

const REGEX_NON_START_PUNCT = new Set([")", "]", "}", "++", "--"])

const isIdentStart = (ch: string): boolean => {
  const c = ch.charCodeAt(0)
  return (
    (c >= 65 && c <= 90) || // A-Z
    (c >= 97 && c <= 122) || // a-z
    c === 95 || // _
    c === 36 || // $
    c >= 128
  )
}

const isIdentPart = (ch: string): boolean => {
  const c = ch.charCodeAt(0)
  return isIdentStart(ch) || (c >= 48 && c <= 57)
}

function canStartRegex(prev: Token | undefined, code: string, index: number): boolean {
  // Never mistake a closing JSX tag `</tag>` for a regex literal.
  if (index > 0 && code[index - 1] === "<") return false
  if (!prev) return true
  if (prev.kind === "punct") return !REGEX_NON_START_PUNCT.has(prev.value)
  if (prev.kind === "ident") return REGEX_PREV_KEYWORDS.has(prev.value)
  return false
}

function decodeJsString(raw: string): string {
  const quote = raw[0]
  if (quote === '"') {
    try {
      return JSON.parse(raw) as string
    } catch {
      // fall through to manual unescape
    }
  }
  let out = ""
  for (let i = 1; i < raw.length - 1; i++) {
    const ch = raw[i]!
    if (ch !== "\\") {
      out += ch
      continue
    }
    i++
    if (i >= raw.length - 1) break
    const esc = raw[i]!
    switch (esc) {
      case "n":
        out += "\n"
        break
      case "r":
        out += "\r"
        break
      case "t":
        out += "\t"
        break
      case "b":
        out += "\b"
        break
      case "f":
        out += "\f"
        break
      case "v":
        out += "\v"
        break
      case "0":
        out += "\0"
        break
      case "\\":
      case "'":
      case '"':
        out += esc
        break
      case "\n":
        break
      case "\r":
        if (raw[i + 1] === "\n") i++
        break
      case "x": {
        const hex = raw.slice(i + 1, i + 3)
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          out += String.fromCharCode(Number.parseInt(hex, 16))
          i += 2
        } else {
          out += esc
        }
        break
      }
      case "u": {
        if (raw[i + 1] === "{") {
          const close = raw.indexOf("}", i + 2)
          if (close !== -1) {
            const hex = raw.slice(i + 2, close)
            if (/^[0-9a-fA-F]+$/.test(hex)) {
              out += String.fromCodePoint(Number.parseInt(hex, 16))
              i = close
              break
            }
          }
        } else {
          const hex = raw.slice(i + 1, i + 5)
          if (/^[0-9a-fA-F]{4}$/.test(hex)) {
            out += String.fromCharCode(Number.parseInt(hex, 16))
            i += 4
            break
          }
        }
        out += esc
        break
      }
      default:
        out += esc
    }
  }
  return out
}

function tokenize(code: string): Token[] {
  const tokens: Token[] = []
  const len = code.length
  let i = 0
  let line = 1
  // Tracks brace depths inside template literal `${ ... }` expressions.
  const templateBraceStack: number[] = []
  let braceDepth = 0

  const skipTemplateTail = (): void => {
    while (i < len) {
      const ch = code[i]!
      if (ch === "\\") {
        if (code[i + 1] === "\n") line++
        i += 2
        continue
      }
      if (ch === "\n") {
        line++
        i++
        continue
      }
      if (ch === "`") {
        i++
        tokens.push({ kind: "other", value: "`", start: i - 1, end: i, line })
        return
      }
      if (ch === "$" && code[i + 1] === "{") {
        i += 2
        braceDepth++
        templateBraceStack.push(braceDepth)
        tokens.push({ kind: "punct", value: "${", start: i - 2, end: i, line })
        return
      }
      i++
    }
  }

  while (i < len) {
    const ch = code[i]!

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\f" || ch === "\v") {
      i++
      continue
    }
    if (ch === "\n") {
      line++
      i++
      continue
    }

    // Shebang at start of file
    if (i === 0 && ch === "#" && code[1] === "!") {
      while (i < len && code[i] !== "\n") i++
      continue
    }

    // Comments
    if (ch === "/" && code[i + 1] === "/") {
      i += 2
      while (i < len && code[i] !== "\n") i++
      continue
    }
    if (ch === "/" && code[i + 1] === "*") {
      i += 2
      while (i < len && !(code[i] === "*" && code[i + 1] === "/")) {
        if (code[i] === "\n") line++
        i++
      }
      i = Math.min(len, i + 2)
      continue
    }

    // String literals (never cross an unescaped newline in JS/TS, keeping JSX text safe)
    if (ch === '"' || ch === "'") {
      const quote = ch
      const start = i
      const startLine = line
      i++
      let closed = false
      while (i < len) {
        const c = code[i]!
        if (c === "\\") {
          if (code[i + 1] === "\n") line++
          else if (code[i + 1] === "\r" && code[i + 2] === "\n") {
            line++
            i++
          }
          i += 2
          continue
        }
        if (c === "\n" || c === "\r") {
          break
        }
        if (c === quote) {
          i++
          closed = true
          break
        }
        i++
      }
      if (closed) {
        const raw = code.slice(start, i)
        tokens.push({
          kind: "string",
          value: raw,
          decoded: decodeJsString(raw),
          start,
          end: i,
          line: startLine,
        })
      } else {
        tokens.push({ kind: "other", value: quote, start, end: start + 1, line: startLine })
        i = start + 1
      }
      continue
    }

    // Template literals
    if (ch === "`") {
      const start = i
      const startLine = line
      i++
      tokens.push({ kind: "other", value: "`", start, end: i, line: startLine })
      skipTemplateTail()
      continue
    }

    // Regex literal vs division operator
    if (ch === "/" && canStartRegex(tokens[tokens.length - 1], code, i)) {
      const start = i
      const startLine = line
      let j = i + 1
      let inClass = false
      let closed = false
      while (j < len) {
        const c = code[j]!
        if (c === "\\") {
          j += 2
          continue
        }
        if (c === "\n" || c === "\r") break
        if (c === "[") inClass = true
        else if (c === "]") inClass = false
        else if (c === "/" && !inClass) {
          j++
          while (j < len && /[A-Za-z]/.test(code[j]!)) j++
          closed = true
          break
        }
        j++
      }
      if (closed) {
        tokens.push({ kind: "other", value: code.slice(start, j), start, end: j, line: startLine })
        i = j
        continue
      }
    }

    // Identifiers and keywords
    if (isIdentStart(ch)) {
      const start = i
      i++
      while (i < len && isIdentPart(code[i]!)) i++
      tokens.push({ kind: "ident", value: code.slice(start, i), start, end: i, line })
      continue
    }

    // Numbers
    if (ch >= "0" && ch <= "9") {
      const start = i
      i++
      while (i < len && /[0-9A-Za-z_.]/.test(code[i]!)) i++
      tokens.push({ kind: "other", value: code.slice(start, i), start, end: i, line })
      continue
    }

    // Braces (including closing template `${ ... }`)
    if (ch === "{") {
      braceDepth++
      tokens.push({ kind: "punct", value: "{", start: i, end: i + 1, line })
      i++
      continue
    }
    if (ch === "}") {
      const closingTemplate =
        templateBraceStack.length > 0 && templateBraceStack[templateBraceStack.length - 1] === braceDepth
      braceDepth = Math.max(0, braceDepth - 1)
      tokens.push({ kind: "punct", value: "}", start: i, end: i + 1, line })
      i++
      if (closingTemplate) {
        templateBraceStack.pop()
        skipTemplateTail()
      }
      continue
    }

    // Multi-char punctuators that matter for regex detection or destructuring/arrows
    const three = code.slice(i, i + 3)
    if (three === "...") {
      tokens.push({ kind: "punct", value: "...", start: i, end: i + 3, line })
      i += 3
      continue
    }
    const two = code.slice(i, i + 2)
    if (two === "=>" || two === "++" || two === "--" || two === "?." || two === "==" || two === "!=" || two === "<=" || two === ">=") {
      tokens.push({ kind: "punct", value: two, start: i, end: i + 2, line })
      i += 2
      continue
    }

    tokens.push({ kind: "punct", value: ch, start: i, end: i + 1, line })
    i++
  }

  return tokens
}

/**
 * Rewrites module specifiers in static `import`/`export ... from` statements and
 * static string-literal `import("...")` / `require("...")` calls.
 * Preserves line numbers and leaves comments, template literals, and ordinary
 * string literals untouched.
 */
export function rewriteModuleSpecifiers(
  code: string,
  rewrite: (specifier: string) => string | undefined,
): string {
  const tokens = tokenize(code)
  const replacements: Array<{ readonly start: number; readonly end: number; readonly text: string }> = []

  const consider = (tok: Token | undefined): void => {
    if (!tok || tok.kind !== "string" || tok.decoded === undefined) return
    const next = rewrite(tok.decoded)
    if (next !== undefined && next !== tok.decoded) {
      replacements.push({ start: tok.start, end: tok.end, text: JSON.stringify(next) })
    }
  }

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!
    const prev = i > 0 ? tokens[i - 1] : undefined
    const isPropertyAccess = prev?.kind === "punct" && (prev.value === "." || prev.value === "?.")
    if (isPropertyAccess) continue

    // 1. `import ... from "spec"` or `export ... from "spec"`
    if (tok.kind === "ident" && tok.value === "from") {
      const next = tokens[i + 1]
      if (next?.kind === "string") {
        // In valid JS/TS, `from` immediately followed by a string literal only occurs in import/export clauses.
        consider(next)
        i++
      }
      continue
    }

    // 2. Side-effect `import "spec"` or dynamic `import("spec" ...)`
    if (tok.kind === "ident" && tok.value === "import") {
      const next = tokens[i + 1]
      if (next?.kind === "string") {
        consider(next)
        i++
        continue
      }
      if (next?.kind === "punct" && next.value === "(") {
        const arg = tokens[i + 2]
        const after = tokens[i + 3]
        if (arg?.kind === "string" && after?.kind === "punct" && (after.value === ")" || after.value === ",")) {
          consider(arg)
          i += 2
        }
      }
      continue
    }

    // 3. Static `require("spec")`
    if (tok.kind === "ident" && tok.value === "require") {
      const next = tokens[i + 1]
      if (next?.kind === "punct" && next.value === "(") {
        const arg = tokens[i + 2]
        const after = tokens[i + 3]
        if (arg?.kind === "string" && after?.kind === "punct" && after.value === ")") {
          consider(arg)
          i += 2
        }
      }
    }
  }

  if (replacements.length === 0) return code

  let out = ""
  let cursor = 0
  for (const rep of replacements) {
    out += code.slice(cursor, rep.start)
    out += rep.text
    cursor = rep.end
  }
  out += code.slice(cursor)
  return out
}

const STATEMENT_START_KEYWORDS = new Set([
  "const",
  "let",
  "var",
  "function",
  "class",
  "import",
  "export",
  "if",
  "for",
  "while",
  "do",
  "try",
  "switch",
  "return",
  "throw",
  "break",
  "continue",
  "debugger",
])

/**
 * Collects top-level declared and imported binding names from already-transpiled
 * ESM JavaScript (`Bun.Transpiler.transformSync` output).
 */
export function collectTopLevelDeclaredNames(jsCode: string): Set<string> {
  const tokens = tokenize(jsCode)
  const declared = new Set<string>()
  const len = tokens.length

  // Parse a binding pattern (identifier, `{ ... }`, `[ ... ]`) starting at `idx`,
  // returning the index immediately after the pattern.
  const parsePattern = (startIdx: number): number => {
    let i = startIdx
    const tok = tokens[i]
    if (!tok) return i
    if (tok.kind === "ident") {
      declared.add(tok.value)
      return i + 1
    }
    if (tok.kind === "punct" && tok.value === "{") {
      i++
      while (i < len) {
        const t = tokens[i]!
        if (t.kind === "punct" && t.value === "}") return i + 1
        if (t.kind === "punct" && t.value === ",") {
          i++
          continue
        }
        if (t.kind === "punct" && t.value === "...") {
          i = parsePattern(i + 1)
          continue
        }
        // Computed property key `[expr]: pattern`
        if (t.kind === "punct" && t.value === "[") {
          let depth = 1
          i++
          while (i < len && depth > 0) {
            if (tokens[i]!.kind === "punct" && tokens[i]!.value === "[") depth++
            else if (tokens[i]!.kind === "punct" && tokens[i]!.value === "]") depth--
            i++
          }
          if (tokens[i]?.kind === "punct" && tokens[i]!.value === ":") {
            i = parsePattern(i + 1)
          }
        } else if (t.kind === "ident" || t.kind === "string" || t.kind === "other") {
          const next = tokens[i + 1]
          if (next?.kind === "punct" && next.value === ":") {
            i = parsePattern(i + 2)
          } else {
            if (t.kind === "ident") declared.add(t.value)
            i++
          }
        } else {
          i++
        }
        // Optional default initializer `= expr` inside destructuring
        if (tokens[i]?.kind === "punct" && tokens[i]!.value === "=") {
          i = skipExpressionUntil(i + 1, "}")
        }
      }
      return i
    }
    if (tok.kind === "punct" && tok.value === "[") {
      i++
      while (i < len) {
        const t = tokens[i]!
        if (t.kind === "punct" && t.value === "]") return i + 1
        if (t.kind === "punct" && t.value === ",") {
          i++
          continue
        }
        if (t.kind === "punct" && t.value === "...") {
          i = parsePattern(i + 1)
          continue
        }
        i = parsePattern(i)
        if (tokens[i]?.kind === "punct" && tokens[i]!.value === "=") {
          i = skipExpressionUntil(i + 1, "]")
        }
      }
      return i
    }
    return i
  }

  // Skips an initializer expression up to `,`, `stopClose`, `;`, or ASI boundary.
  const skipExpressionUntil = (startIdx: number, stopClose?: string): number => {
    let i = startIdx
    let paren = 0
    let brace = 0
    let bracket = 0
    while (i < len) {
      const t = tokens[i]!
      if (paren === 0 && brace === 0 && bracket === 0) {
        if (t.kind === "punct" && (t.value === "," || t.value === ";" || (stopClose && t.value === stopClose))) {
          return i
        }
        if (
          !stopClose &&
          i > startIdx &&
          t.line > tokens[i - 1]!.line &&
          t.kind === "ident" &&
          STATEMENT_START_KEYWORDS.has(t.value)
        ) {
          return i
        }
      }
      if (t.kind === "punct") {
        if (t.value === "(") paren++
        else if (t.value === ")") paren = Math.max(0, paren - 1)
        else if (t.value === "{" || t.value === "${") brace++
        else if (t.value === "}") brace = Math.max(0, brace - 1)
        else if (t.value === "[") bracket++
        else if (t.value === "]") bracket = Math.max(0, bracket - 1)
      }
      i++
    }
    return i
  }

  const parseVarDecl = (startIdx: number): number => {
    let i = startIdx
    while (i < len) {
      i = parsePattern(i)
      // `for (var x of ...)` / `for (var x in ...)` stops at `of` / `in`
      if (tokens[i]?.kind === "ident" && (tokens[i]!.value === "in" || tokens[i]!.value === "of")) {
        return i
      }
      if (tokens[i]?.kind === "punct" && tokens[i]!.value === "=") {
        i = skipExpressionUntil(i + 1)
      }
      if (tokens[i]?.kind === "punct" && tokens[i]!.value === ",") {
        i++
        continue
      }
      break
    }
    return i
  }

  const parseImportDecl = (startIdx: number): number => {
    let i = startIdx
    // `import "spec"` or `import("spec")`
    if (tokens[i]?.kind === "string" || (tokens[i]?.kind === "punct" && tokens[i]!.value === "(")) {
      return i
    }
    // `import foo ...`
    if (tokens[i]?.kind === "ident" && tokens[i]!.value !== "from") {
      declared.add(tokens[i]!.value)
      i++
      if (tokens[i]?.kind === "punct" && tokens[i]!.value === ",") i++
    }
    // `import * as ns ...`
    if (tokens[i]?.kind === "punct" && tokens[i]!.value === "*") {
      if (tokens[i + 1]?.kind === "ident" && tokens[i + 1]!.value === "as" && tokens[i + 2]?.kind === "ident") {
        declared.add(tokens[i + 2]!.value)
        i += 3
      }
    }
    // `import { a, b as c } ...`
    if (tokens[i]?.kind === "punct" && tokens[i]!.value === "{") {
      i++
      while (i < len) {
        const t = tokens[i]!
        if (t.kind === "punct" && t.value === "}") {
          i++
          break
        }
        if (t.kind === "punct" && t.value === ",") {
          i++
          continue
        }
        if (t.kind === "ident" || t.kind === "string") {
          if (tokens[i + 1]?.kind === "ident" && tokens[i + 1]!.value === "as" && tokens[i + 2]?.kind === "ident") {
            declared.add(tokens[i + 2]!.value)
            i += 3
          } else {
            if (t.kind === "ident") declared.add(t.value)
            i++
          }
        } else {
          i++
        }
      }
    }
    return i
  }

  // Track nesting: function/arrow bodies isolate `var`, while top-level blocks hoist `var`.
  let braceDepth = 0
  let parenDepth = 0
  let bracketDepth = 0
  const functionBodyDepths: number[] = []
  let pendingFunctionBody = false

  for (let i = 0; i < len; i++) {
    const tok = tokens[i]!
    const prev = i > 0 ? tokens[i - 1] : undefined
    const isProp = prev?.kind === "punct" && (prev.value === "." || prev.value === "?.")

    if (tok.kind === "punct") {
      if (tok.value === "(") parenDepth++
      else if (tok.value === ")") parenDepth = Math.max(0, parenDepth - 1)
      else if (tok.value === "[") bracketDepth++
      else if (tok.value === "]") bracketDepth = Math.max(0, bracketDepth - 1)
      else if (tok.value === "=>" && parenDepth === 0) {
        pendingFunctionBody = true
      } else if (tok.value === "{" || tok.value === "${") {
        braceDepth++
        if (pendingFunctionBody && tok.value === "{") {
          functionBodyDepths.push(braceDepth)
          pendingFunctionBody = false
        }
      } else if (tok.value === "}") {
        if (functionBodyDepths.length > 0 && functionBodyDepths[functionBodyDepths.length - 1] === braceDepth) {
          functionBodyDepths.pop()
        }
        braceDepth = Math.max(0, braceDepth - 1)
      }
      continue
    }

    if (isProp || tok.kind !== "ident") continue

    // Track `function` keyword at any depth so its `{` is marked as a function body.
    if (tok.value === "function") {
      const atTop = braceDepth === 0 && parenDepth === 0 && bracketDepth === 0
      let next = i + 1
      if (tokens[next]?.kind === "punct" && tokens[next]!.value === "*") next++
      if (atTop && tokens[next]?.kind === "ident") {
        declared.add(tokens[next]!.value)
      }
      pendingFunctionBody = true
      continue
    }

    const inFunction = functionBodyDepths.length > 0
    const atTop = braceDepth === 0 && parenDepth === 0 && bracketDepth === 0

    if (atTop && tok.value === "import") {
      i = parseImportDecl(i + 1) - 1
      continue
    }

    if (atTop && tok.value === "class") {
      const next = tokens[i + 1]
      if (next?.kind === "ident" && next.value !== "extends") {
        declared.add(next.value)
      }
      continue
    }

    if (atTop && (tok.value === "const" || tok.value === "let")) {
      i = parseVarDecl(i + 1) - 1
      continue
    }

    // `var` hoists to module scope from any top-level block or loop outside a function.
    if (!inFunction && tok.value === "var") {
      i = parseVarDecl(i + 1) - 1
      continue
    }
  }

  return declared
}
