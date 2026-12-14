// Runtime predicate inspection and bound-argument metadata.
// Uses Function.prototype.toString.call on original functions plus explicit
// defineRule bound arguments; never parses TypeScript ASTs and marks native,
// bound, or proxied callables honestly as unavailable.

export const RULE_META = Symbol.for("atelier.workflows.ruleMeta")

export interface BoundRuleMeta {
  readonly name?: string
  readonly original: (...args: any[]) => boolean
  readonly factory: (...args: any[]) => any
  readonly boundArgs: Readonly<Record<string, unknown>>
  readonly args: readonly unknown[]
}

export type PredicateText =
  | {
      readonly status: "available"
      readonly text: string
      readonly name?: string
      readonly boundArgs?: Readonly<Record<string, unknown>>
      readonly args?: readonly unknown[]
    }
  | {
      readonly status: "role_prefix"
      readonly roleId: string
      readonly pattern: string
    }
  | {
      readonly status: "unavailable"
      readonly reason: string
      readonly name?: string
      readonly boundArgs?: Readonly<Record<string, unknown>>
      readonly args?: readonly unknown[]
    }

/** Produce a JSON-safe, cycle-safe snapshot of a value for evidence and bound arguments. */
export function snapshotValue(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (depth > 6) return "[max-depth]"
  if (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value
  }
  if (typeof value === "bigint") return value.toString()
  if (typeof value === "symbol") return String(value)
  if (typeof value === "function") return `[Function ${value.name || "anonymous"}]`
  if (value instanceof Date) return value.toISOString()
  if (typeof value === "object") {
    if (seen.has(value)) return "[circular]"
    seen.add(value)
    try {
      if (Array.isArray(value)) return value.map((v) => snapshotValue(v, depth + 1, seen))
      if (value instanceof Set) return [...value].map((v) => snapshotValue(v, depth + 1, seen))
      if (value instanceof Map) {
        return Object.fromEntries(
          [...value.entries()].map(([k, v]) => [String(k), snapshotValue(v, depth + 1, seen)]),
        )
      }
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        out[k] = snapshotValue(v, depth + 1, seen)
      }
      return out
    } finally {
      seen.delete(value)
    }
  }
  return String(value)
}

export function getRuleMeta(fn: unknown): BoundRuleMeta | undefined {
  if (typeof fn !== "function") return undefined
  return (fn as unknown as { readonly [RULE_META]?: BoundRuleMeta })[RULE_META]
}

const NATIVE_CODE_RE = /\{\s*\[native code\]\s*\}/

function extractParamNames(fn: (...args: any[]) => any): readonly string[] {
  try {
    const raw = Function.prototype.toString.call(fn).trim()
    if (NATIVE_CODE_RE.test(raw)) return []
    const parenMatch =
      /^(?:async\s+)?function(?:\s+[\w$]+)?\s*\(([^)]*)\)/.exec(raw) ??
      /^(?:async\s+)?\(([^)]*)\)\s*=>/.exec(raw)
    if (parenMatch) {
      const inner = parenMatch[1]?.trim() ?? ""
      if (!inner) return []
      return inner.split(",").map((part, idx) => {
        const cleaned = part.trim().replace(/^\.\.\./, "").split("=")[0]?.trim() ?? ""
        return /^[A-Za-z_$][\w$]*$/.test(cleaned) ? cleaned : `arg${idx}`
      })
    }
    const singleMatch = /^(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/.exec(raw)
    if (singleMatch?.[1]) return [singleMatch[1]]
    return []
  } catch {
    return []
  }
}

/**
 * Wrap a parameterized predicate factory so runtime inspection preserves the
 * original predicate function text and captures explicit bound arguments.
 */
export function defineRule<
  Args extends readonly unknown[],
  Pred extends (...args: any[]) => boolean,
>(
  factory: (...args: Args) => Pred,
  paramNames?: readonly string[],
): (...args: Args) => Pred {
  if (typeof factory !== "function") {
    throw new TypeError("defineRule expects a factory function.")
  }
  const resolvedNames = paramNames ? [...paramNames] : extractParamNames(factory)
  return (...args: Args): Pred => {
    const original = factory(...args)
    if (typeof original !== "function") {
      throw new TypeError("defineRule factory must return a boolean predicate function.")
    }
    const snapped = args.map((arg) => snapshotValue(arg))
    const boundArgs: Record<string, unknown> = {}
    for (let i = 0; i < snapped.length; i++) {
      const key = resolvedNames[i] ?? `arg${i}`
      boundArgs[key] = snapped[i]
    }
    const bound = ((...ctxArgs: unknown[]) =>
      (original as (...a: unknown[]) => boolean)(...ctxArgs)) as Pred
    const meta: BoundRuleMeta = {
      ...(factory.name ? { name: factory.name } : {}),
      original,
      factory,
      boundArgs: Object.freeze(boundArgs),
      args: Object.freeze(snapped),
    }
    Object.defineProperty(bound, RULE_META, {
      value: meta,
      enumerable: false,
      configurable: false,
      writable: false,
    })
    return bound
  }
}

/**
 * Describe a runtime predicate function using Function.prototype.toString.call
 * on the original function (unwrapping defineRule wrappers) plus bound arguments.
 * Marks native, bound, proxied, or non-printable callables honestly as unavailable.
 */
export function describePredicate(fn: unknown): PredicateText {
  if (typeof fn !== "function") {
    return {
      status: "unavailable",
      reason: `Expected a predicate function, got ${typeof fn}.`,
    }
  }
  const meta = getRuleMeta(fn)
  const target = meta ? meta.original : fn
  const name = meta?.name ?? (target.name ? target.name : undefined)
  const boundExtra = meta
    ? {
        ...(name ? { name } : {}),
        boundArgs: meta.boundArgs,
        args: meta.args,
      }
    : name
      ? { name }
      : {}

  let raw: string
  try {
    raw = Function.prototype.toString.call(target).trim()
  } catch (err) {
    return {
      status: "unavailable",
      reason: `Function.prototype.toString.call failed: ${err instanceof Error ? err.message : String(err)}`,
      ...boundExtra,
    }
  }

  if (!raw) {
    return {
      status: "unavailable",
      reason: "Function.prototype.toString.call returned empty text.",
      ...boundExtra,
    }
  }

  if (NATIVE_CODE_RE.test(raw)) {
    return {
      status: "unavailable",
      reason: "Predicate is a native, bound, or proxied function ([native code]).",
      ...boundExtra,
    }
  }

  return {
    status: "available",
    text: raw,
    ...boundExtra,
  }
}
