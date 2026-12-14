// TypeScript 7 AST + Checker source provenance and runtime orientation for atelier-ewfq.
// Extracts original TypeScript source, line/column spans, parameterized rule arguments,
// and referenced helper definitions without Function.toString or hardcoded line numbers.
import { existsSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import { Schema as S } from "effect"
import { API, type Checker, type Program, type Project as TsProject, SymbolFlags } from "typescript/unstable/async"
import { type Node, type SourceFile, SyntaxKind } from "typescript/unstable/ast"
import {
  type Action,
  analyzeStatusLoops,
  type CallSite,
  computeDependencyEvidence,
  type ConditionEvaluation,
  type ConditionEvidence,
  type ConditionKind,
  type ConditionStatus,
  type DataSchema,
  type DependencyEvidence,
  evaluateRowChecks,
  getWorkflowMeta,
  isRoleValue,
  type PredicateOrigin,
  type Project,
  type ProjectRunner,
  type Role,
  type State,
  type TransitionOutcome,
  type Workflow,
} from "./workflow.ts"

const REPO_ROOT = resolve(import.meta.dir, "../../..")
const FRAMEWORK_FILES = new Set<string>([
  resolve(import.meta.dir, "workflow.ts"),
  resolve(import.meta.dir, "compose.ts"),
  resolve(import.meta.dir, "introspect.ts"),
])

// ---------------------------------------------------------------------------
// Serializable Orientation & Source Provenance Types
// ---------------------------------------------------------------------------

export interface SourceLocation {
  readonly file: string
  readonly startLine: number
  readonly startColumn: number
  readonly endLine: number
  readonly endColumn: number
}

export interface HelperDefinition {
  readonly name: string
  readonly location: SourceLocation
  readonly code: string
}

export interface ParameterizedRuleArg {
  readonly name?: string
  readonly value: unknown
}

export interface FactoryProvenance {
  readonly name: string
  readonly location: SourceLocation
  readonly code: string
  readonly args: readonly ParameterizedRuleArg[]
}

export type SourceProvenance =
  | {
      readonly status: "resolved"
      readonly location: SourceLocation
      readonly code: string
      readonly factory?: FactoryProvenance
      readonly helpers: readonly HelperDefinition[]
    }
  | {
      readonly status: "role_prefix"
      readonly roleId: string
      readonly pattern: string
      readonly declaration?: { readonly location: SourceLocation; readonly code: string }
    }
  | {
      readonly status: "unsupported"
      readonly reason: string
    }

export interface SchemaFieldInfo {
  readonly name: string
  readonly required: boolean
  readonly description?: string
  readonly schema: unknown
}

export interface StateOrientation {
  readonly id: string
  readonly description: string
  readonly complete: boolean
  readonly isInitial: boolean
}

export interface RoleOrientation {
  readonly id: string
  readonly description: string
  readonly matcherKind: "prefix" | "predicate"
  readonly matcherSource?: SourceProvenance
}

export interface ActionOrientation {
  readonly id: string
  readonly description: string
  readonly hasInput: boolean
  readonly inputFields: readonly SchemaFieldInfo[]
}

export interface StaticConditionOrientation {
  readonly kind: "authority" | "requires" | "input_check"
  readonly index: number
  readonly role?: { readonly id: string; readonly description: string }
  readonly source: SourceProvenance
}

export interface TransitionRowOrientation {
  readonly index: number
  readonly from: string
  readonly on: string
  readonly to: string
  readonly sameState: boolean
  readonly description?: string
  readonly actionDescription: string
  readonly by?: StaticConditionOrientation
  readonly requires: readonly StaticConditionOrientation[]
  readonly validate: readonly StaticConditionOrientation[]
}

export interface WorkflowOrientation {
  readonly id: string
  readonly description: string
  readonly initial: string
  readonly dataFields: readonly SchemaFieldInfo[]
  readonly states: readonly StateOrientation[]
  readonly completeStates: readonly string[]
  readonly roles: readonly RoleOrientation[]
  readonly actions: readonly ActionOrientation[]
  readonly transitions: readonly TransitionRowOrientation[]
  readonly graph: {
    readonly edges: readonly {
      readonly rowIndex: number
      readonly from: string
      readonly on: string
      readonly to: string
      readonly sameState: boolean
    }[]
    readonly sameStateActions: readonly { readonly state: string; readonly action: string }[]
    readonly reopenLoops: readonly (readonly string[])[]
    readonly hasDependenciesQuery: boolean
  }
}

export interface ProjectOrientation {
  readonly workflows: Readonly<Record<string, WorkflowOrientation>>
}

export interface ConditionInspection {
  readonly kind: ConditionKind
  readonly index: number
  readonly status: ConditionStatus
  readonly role?: { readonly id: string; readonly description: string }
  readonly source?: SourceProvenance
  readonly evidence: ConditionEvidence
  readonly schemaIssues?: readonly string[]
  readonly error?: string
  readonly detail?: Readonly<Record<string, unknown>>
}

export interface ApplicableRowOrientation {
  readonly rowIndex: number
  readonly from: string
  readonly on: string
  readonly to: string
  readonly sameState: boolean
  readonly description?: string
  readonly actionDescription: string
  readonly inputFields: readonly SchemaFieldInfo[]
  readonly status: "ready" | "blocked" | "needs_input"
  readonly conditions: readonly ConditionInspection[]
  readonly failedConditions: readonly ConditionInspection[]
}

export interface ItemOrientation {
  readonly item: {
    readonly id: string
    readonly type: string
    readonly status: string
    readonly data: unknown
  }
  readonly workflow: {
    readonly id: string
    readonly description: string
  }
  readonly actor: string
  readonly currentState: {
    readonly id: string
    readonly description: string
    readonly complete: boolean
  }
  readonly dependencies?: DependencyEvidence
  readonly applicableRows: readonly ApplicableRowOrientation[]
}

export interface ExplainedOutcome {
  readonly ok: boolean
  readonly itemId: string
  readonly itemType: string
  readonly action: string
  readonly actor: string
  readonly rowIndex: number | null
  readonly fromStatus: string | null
  readonly toStatus: string | null
  readonly conditions: readonly ConditionInspection[]
  readonly failedConditions: readonly ConditionInspection[]
  readonly dependencies?: DependencyEvidence
}

// ---------------------------------------------------------------------------
// Schema field introspection via Effect Schema JSON Schema
// ---------------------------------------------------------------------------

export function extractSchemaFields(schema: DataSchema<any> | undefined): readonly SchemaFieldInfo[] {
  if (!schema) return []
  try {
    const doc = S.toJsonSchemaDocument(schema as S.Top)
    const root = doc.schema as Record<string, unknown> | undefined
    if (!root || typeof root !== "object") return []
    const props = root.properties as Record<string, Record<string, unknown>> | undefined
    if (!props || typeof props !== "object") return []
    const requiredSet = new Set<string>(
      Array.isArray(root.required) ? (root.required as string[]) : [],
    )
    return Object.entries(props).map(([name, propSchema]) => {
      const description = extractSchemaDescription(propSchema)
      return {
        name,
        required: requiredSet.has(name),
        ...(description ? { description } : {}),
        schema: propSchema,
      }
    })
  } catch {
    return []
  }
}

function extractSchemaDescription(schema: Record<string, unknown> | undefined): string | undefined {
  if (!schema || typeof schema !== "object") return undefined
  if (typeof schema.description === "string" && schema.description.trim().length > 0) {
    return schema.description
  }
  if (Array.isArray(schema.anyOf)) {
    for (const branch of schema.anyOf) {
      if (branch && typeof branch === "object" && typeof (branch as Record<string, unknown>).description === "string") {
        const desc = (branch as Record<string, unknown>).description as string
        if (desc.trim().length > 0) return desc
      }
    }
  }
  return undefined
}

// ---------------------------------------------------------------------------
// AST Helper Utilities
// ---------------------------------------------------------------------------

function formatFilePath(absPath: string): string {
  const rel = relative(REPO_ROOT, absPath)
  if (rel && !rel.startsWith("..") && !isAbsolute(rel)) {
    return rel.replaceAll("\\", "/")
  }
  return absPath
}

function getLocation(sf: SourceFile, node: Node): SourceLocation {
  const start = sf.getLineAndCharacterOfPosition(node.getStart(sf))
  const end = sf.getLineAndCharacterOfPosition(node.getEnd())
  return {
    file: formatFilePath(sf.fileName),
    startLine: start.line + 1,
    startColumn: start.character + 1,
    endLine: end.line + 1,
    endColumn: end.character + 1,
  }
}

function getPositionFromLineCol(sf: SourceFile, line: number, column: number): number {
  const text = sf.text
  let curLine = 1
  let lineStart = 0
  while (curLine < line && lineStart < text.length) {
    const nl = text.indexOf("\n", lineStart)
    if (nl === -1) break
    lineStart = nl + 1
    curLine++
  }
  return Math.min(text.length, lineStart + Math.max(0, column - 1))
}

function findInnermostNodeAt(root: Node, sf: SourceFile, pos: number): Node | undefined {
  let best: Node | undefined
  function visit(node: Node): void {
    const start = node.getStart(sf)
    const end = node.getEnd()
    if (pos >= start && pos <= end) {
      best = node
      node.forEachChild(visit)
    }
  }
  visit(root)
  return best
}

function findCallExpressionAtSite(sf: SourceFile, site: CallSite): any | undefined {
  const pos = getPositionFromLineCol(sf, site.line, site.column)
  let node = findInnermostNodeAt(sf, sf, pos)
  while (node) {
    if (node.kind === SyntaxKind.CallExpression) return node
    node = node.parent
  }
  // Fallback: look for a CallExpression whose start line matches site.line closest to site.column.
  let best: any
  let bestDist = Number.POSITIVE_INFINITY
  function walk(n: any): void {
    if (n.kind === SyntaxKind.CallExpression) {
      const lc = sf.getLineAndCharacterOfPosition(n.getStart(sf))
      const exprEnd = sf.getLineAndCharacterOfPosition(n.expression.getEnd())
      if (lc.line + 1 === site.line || exprEnd.line + 1 === site.line) {
        const dist = Math.min(
          Math.abs(lc.character + 1 - site.column),
          Math.abs(exprEnd.character + 1 - site.column),
        )
        if (dist < bestDist) {
          bestDist = dist
          best = n
        }
      }
    }
    n.forEachChild?.(walk)
  }
  walk(sf)
  return best
}

function getPropertyNameText(prop: any): string | undefined {
  const name = prop?.name
  if (!name) return undefined
  if (
    name.kind === SyntaxKind.Identifier ||
    name.kind === SyntaxKind.StringLiteral ||
    name.kind === SyntaxKind.NoSubstitutionTemplateLiteral ||
    name.kind === SyntaxKind.NumericLiteral
  ) {
    return name.text
  }
  return undefined
}

function getObjectPropertyInitializer(obj: any, propName: string): any | undefined {
  if (!obj || obj.kind !== SyntaxKind.ObjectLiteralExpression) return undefined
  for (const prop of obj.properties ?? []) {
    if (prop.kind === SyntaxKind.PropertyAssignment && getPropertyNameText(prop) === propName) {
      return prop.initializer
    }
    if (prop.kind === SyntaxKind.ShorthandPropertyAssignment && prop.name?.text === propName) {
      return prop.name
    }
    if (prop.kind === SyntaxKind.MethodDeclaration && getPropertyNameText(prop) === propName) {
      return prop
    }
  }
  return undefined
}

function unwrapParensAndAssertions(node: any): any {
  let cur = node
  while (
    cur &&
    (cur.kind === SyntaxKind.ParenthesizedExpression ||
      cur.kind === SyntaxKind.AsExpression ||
      cur.kind === SyntaxKind.SatisfiesExpression ||
      cur.kind === SyntaxKind.NonNullExpression)
  ) {
    cur = cur.expression
  }
  return cur
}

function extractReturnedArray(fnNode: any): any | undefined {
  const unwrapped = unwrapParensAndAssertions(fnNode)
  if (!unwrapped) return undefined
  if (unwrapped.kind === SyntaxKind.ArrayLiteralExpression) return unwrapped
  if (unwrapped.kind === SyntaxKind.CallExpression && unwrapped.arguments?.length === 1) {
    const arg = unwrapParensAndAssertions(unwrapped.arguments[0])
    if (arg?.kind === SyntaxKind.ArrayLiteralExpression) return arg
  }
  if (
    unwrapped.kind === SyntaxKind.ArrowFunction ||
    unwrapped.kind === SyntaxKind.FunctionExpression
  ) {
    const body = unwrapParensAndAssertions(unwrapped.body)
    if (!body) return undefined
    if (body.kind === SyntaxKind.ArrayLiteralExpression) return body
    if (body.kind === SyntaxKind.CallExpression && body.arguments?.length === 1) {
      const arg = unwrapParensAndAssertions(body.arguments[0])
      if (arg?.kind === SyntaxKind.ArrayLiteralExpression) return arg
    }
    if (body.kind === SyntaxKind.Block) {
      for (const stmt of body.statements ?? []) {
        if (stmt.kind === SyntaxKind.ReturnStatement && stmt.expression) {
          const ret = unwrapParensAndAssertions(stmt.expression)
          if (ret?.kind === SyntaxKind.ArrayLiteralExpression) return ret
          if (ret?.kind === SyntaxKind.CallExpression && ret.arguments?.length === 1) {
            const arg = unwrapParensAndAssertions(ret.arguments[0])
            if (arg?.kind === SyntaxKind.ArrayLiteralExpression) return arg
          }
        }
      }
    }
  }
  return undefined
}

function isDynamicFunctionConstructor(node: any): boolean {
  const u = unwrapParensAndAssertions(node)
  if (!u) return false
  if (
    (u.kind === SyntaxKind.NewExpression || u.kind === SyntaxKind.CallExpression) &&
    u.expression?.kind === SyntaxKind.Identifier &&
    u.expression.text === "Function"
  ) {
    return true
  }
  return false
}

function extractParameterNames(fnNode: any): readonly string[] {
  if (!fnNode?.parameters) return []
  return fnNode.parameters.map((p: any, idx: number) => {
    if (p.name?.kind === SyntaxKind.Identifier) return p.name.text
    return `arg${idx}`
  })
}

function tryReadStaticLiteral(node: any): { readonly ok: true; readonly value: unknown } | { readonly ok: false } {
  const u = unwrapParensAndAssertions(node)
  if (!u) return { ok: false }
  if (u.kind === SyntaxKind.NumericLiteral) return { ok: true, value: Number(u.text) }
  if (u.kind === SyntaxKind.StringLiteral || u.kind === SyntaxKind.NoSubstitutionTemplateLiteral) {
    return { ok: true, value: u.text }
  }
  if (u.kind === SyntaxKind.TrueKeyword) return { ok: true, value: true }
  if (u.kind === SyntaxKind.FalseKeyword) return { ok: true, value: false }
  if (u.kind === SyntaxKind.NullKeyword) return { ok: true, value: null }
  if (u.kind === SyntaxKind.PrefixUnaryExpression && u.operator === SyntaxKind.MinusToken) {
    const inner = tryReadStaticLiteral(u.operand)
    if (inner.ok && typeof inner.value === "number") return { ok: true, value: -inner.value }
  }
  if (u.kind === SyntaxKind.ArrayLiteralExpression) {
    const out: unknown[] = []
    for (const el of u.elements ?? []) {
      const parsed = tryReadStaticLiteral(el)
      if (!parsed.ok) return { ok: false }
      out.push(parsed.value)
    }
    return { ok: true, value: out }
  }
  return { ok: false }
}

function findLocalBindingNames(root: Node): Set<string> {
  const names = new Set<string>()
  function collectBinding(pattern: any): void {
    if (!pattern) return
    if (pattern.kind === SyntaxKind.Identifier) {
      names.add(pattern.text)
      return
    }
    if (
      pattern.kind === SyntaxKind.ObjectBindingPattern ||
      pattern.kind === SyntaxKind.ArrayBindingPattern
    ) {
      for (const el of pattern.elements ?? []) {
        if (el.name) collectBinding(el.name)
      }
    }
  }
  function walk(node: any): void {
    if (
      node.kind === SyntaxKind.Parameter ||
      node.kind === SyntaxKind.VariableDeclaration ||
      node.kind === SyntaxKind.BindingElement
    ) {
      collectBinding(node.name)
    }
    node.forEachChild?.(walk)
  }
  walk(root)
  return names
}

function isIdentifierReference(ident: any): boolean {
  const parent = ident.parent
  if (!parent) return false
  // Skip property access RHS (e.g. `item.data.reports` -> `data` and `reports`)
  if (parent.kind === SyntaxKind.PropertyAccessExpression && parent.name === ident) return false
  // Skip property assignment keys (`{ foo: bar }` -> `foo`), keep shorthand `{ foo }`
  if (parent.kind === SyntaxKind.PropertyAssignment && parent.name === ident) return false
  // Skip binding declarations
  if (
    (parent.kind === SyntaxKind.Parameter ||
      parent.kind === SyntaxKind.VariableDeclaration ||
      parent.kind === SyntaxKind.FunctionDeclaration ||
      parent.kind === SyntaxKind.BindingElement ||
      parent.kind === SyntaxKind.ImportSpecifier ||
      parent.kind === SyntaxKind.ImportClause ||
      parent.kind === SyntaxKind.NamespaceImport ||
      parent.kind === SyntaxKind.TypeReference ||
      parent.kind === SyntaxKind.InterfaceDeclaration ||
      parent.kind === SyntaxKind.TypeAliasDeclaration) &&
    parent.name === ident
  ) {
    return false
  }
  // Skip anything inside a type node
  let cur = parent
  while (cur) {
    if (
      cur.kind === SyntaxKind.TypeReference ||
      cur.kind === SyntaxKind.TypeQuery ||
      cur.kind === SyntaxKind.TypeLiteral ||
      cur.kind === SyntaxKind.FunctionType ||
      cur.kind === SyntaxKind.UnionType ||
      cur.kind === SyntaxKind.IntersectionType ||
      cur.kind === SyntaxKind.ArrayType ||
      cur.kind === SyntaxKind.TupleType
    ) {
      return false
    }
    cur = cur.parent
  }
  return true
}

function declarationDisplayNode(decl: any): any {
  if (decl.kind === SyntaxKind.VariableDeclaration) {
    const list = decl.parent
    const stmt = list?.parent
    if (stmt?.kind === SyntaxKind.VariableStatement && list.declarations?.length === 1) {
      return stmt
    }
  }
  return decl
}

function getDeclarationName(decl: any, fallback: string): string {
  if (decl?.name?.kind === SyntaxKind.Identifier) return decl.name.text
  return fallback
}

// ---------------------------------------------------------------------------
// TypeScript 7 Async Source Resolver
// ---------------------------------------------------------------------------

interface LoadedFile {
  readonly project: TsProject
  readonly program: Program
  readonly checker: Checker
  readonly sourceFile: SourceFile
}

export class TypeScriptSourceResolver {
  private readonly api: API
  private readonly openedConfigs = new Map<string, TsProject>()
  private readonly fileCache = new Map<string, LoadedFile | null>()
  private closed = false

  constructor(cwd: string = REPO_ROOT) {
    this.api = new API({ cwd })
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await this.api.close()
  }

  private findNearestTsconfig(absFile: string): string | null {
    let dir = dirname(absFile)
    while (true) {
      const candidate = join(dir, "tsconfig.json")
      if (existsSync(candidate)) return candidate
      const parent = dirname(dir)
      if (parent === dir) return null
      dir = parent
    }
  }

  async loadFile(rawFile: string): Promise<LoadedFile | null> {
    if (this.closed) throw new Error("TypeScriptSourceResolver is already closed.")
    if (!rawFile || rawFile.startsWith("[") || rawFile.startsWith("<")) return null
    const absFile = resolve(rawFile)
    if (this.fileCache.has(absFile)) return this.fileCache.get(absFile)!
    if (!existsSync(absFile)) {
      this.fileCache.set(absFile, null)
      return null
    }

    const tsconfig = this.findNearestTsconfig(absFile)
    if (tsconfig) {
      let proj = this.openedConfigs.get(tsconfig)
      if (!proj) {
        const snap = await this.api.updateSnapshot({ openProject: tsconfig })
        proj = snap.getProject(tsconfig) ?? snap.getProjects()[0]
        if (proj) this.openedConfigs.set(tsconfig, proj)
      }
      if (proj) {
        const sf = await proj.program.getSourceFile(absFile)
        if (sf) {
          const loaded: LoadedFile = {
            project: proj,
            program: proj.program,
            checker: proj.checker,
            sourceFile: sf,
          }
          this.fileCache.set(absFile, loaded)
          return loaded
        }
      }
    }

    // Fallback for standalone .ts files outside tsconfig include paths.
    const snap = await this.api.updateSnapshot({ openFiles: [absFile] })
    const proj = await snap.getDefaultProjectForFile(absFile)
    if (!proj) {
      this.fileCache.set(absFile, null)
      return null
    }
    const sf = await proj.program.getSourceFile(absFile)
    if (!sf) {
      this.fileCache.set(absFile, null)
      return null
    }
    const loaded: LoadedFile = {
      project: proj,
      program: proj.program,
      checker: proj.checker,
      sourceFile: sf,
    }
    this.fileCache.set(absFile, loaded)
    return loaded
  }

  private async resolveDeclSymbol(
    checker: Checker,
    ident: any,
  ): Promise<{ readonly name: string; readonly decl: any; readonly sf: SourceFile } | null> {
    let sym = await checker.getSymbolAtLocation(ident)
    if (!sym) return null
    if ((sym.flags & SymbolFlags.Alias) !== 0) {
      const aliased = await checker.getAliasedSymbol(sym)
      if (aliased) sym = aliased
    }
    const declHandle = sym.declarations?.[0]
    if (!declHandle) return null
    const decl = await declHandle.resolve()
    if (!decl) return null
    const declLoaded = await this.loadFile(declHandle.path)
    if (!declLoaded) return null
    return {
      name: getDeclarationName(decl, sym.name),
      decl,
      sf: declLoaded.sourceFile,
    }
  }

  private async isUserHelperFile(program: Program, sf: SourceFile): Promise<boolean> {
    const absFile = sf.fileName
    if (FRAMEWORK_FILES.has(resolve(absFile))) return false
    if (absFile.includes("/node_modules/") || absFile.includes("\\node_modules\\")) return false
    if (
      (await program.isSourceFileDefaultLibrary(sf)) ||
      (await program.isSourceFileFromExternalLibrary(sf))
    ) {
      return false
    }
    return true
  }

  private async collectHelperDefinitions(
    loaded: LoadedFile,
    rootNode: Node,
    excludeKeys: Set<string>,
    depth = 0,
  ): Promise<HelperDefinition[]> {
    if (depth > 3) return []
    const localBindings = findLocalBindingNames(rootNode)
    const idents: any[] = []
    function walk(node: any): void {
      if (node.kind === SyntaxKind.Identifier && isIdentifierReference(node)) {
        if (!localBindings.has(node.text)) idents.push(node)
      }
      node.forEachChild?.(walk)
    }
    walk(rootNode)

    const helpers: HelperDefinition[] = []
    for (const ident of idents) {
      const resolved = await this.resolveDeclSymbol(loaded.checker, ident)
      if (!resolved) continue
      const declFile = resolved.sf.fileName
      if (!(await this.isUserHelperFile(loaded.program, resolved.sf))) continue
      const displayNode = declarationDisplayNode(resolved.decl)
      const loc = getLocation(resolved.sf, displayNode)
      const key = `${loc.file}:${loc.startLine}:${loc.startColumn}`
      if (excludeKeys.has(key)) continue
      excludeKeys.add(key)

      helpers.push({
        name: resolved.name,
        location: loc,
        code: displayNode.getText(resolved.sf),
      })

      // Follow transitive project helper calls cleanly.
      const declLoaded = await this.loadFile(declFile)
      if (declLoaded) {
        const nested = await this.collectHelperDefinitions(declLoaded, resolved.decl, excludeKeys, depth + 1)
        helpers.push(...nested)
      }
    }
    return helpers
  }

  private async resolveParameterizedRule(
    ruleMeta: NonNullable<Extract<PredicateOrigin, { ruleMeta?: unknown }>["ruleMeta"]>,
    rowExprContext?: { readonly loaded: LoadedFile; readonly expr: any },
  ): Promise<SourceProvenance> {
    if (!ruleMeta.definitionSite) {
      return {
        status: "unsupported",
        reason: "Parameterized rule definition site could not be captured from stack.",
      }
    }
    const defLoaded = await this.loadFile(ruleMeta.definitionSite.file)
    if (!defLoaded) {
      return {
        status: "unsupported",
        reason: `Parameterized rule definition file "${ruleMeta.definitionSite.file}" is not a readable TypeScript source file.`,
      }
    }

    const defineCall = findCallExpressionAtSite(defLoaded.sourceFile, ruleMeta.definitionSite)
    if (!defineCall || !defineCall.arguments?.[0]) {
      return {
        status: "unsupported",
        reason: `Could not locate defineRule(...) call at ${formatFilePath(ruleMeta.definitionSite.file)}:${ruleMeta.definitionSite.line}:${ruleMeta.definitionSite.column}.`,
      }
    }

    let factoryNode = unwrapParensAndAssertions(defineCall.arguments[0])
    let factoryName = "anonymousRule"
    let displayFactoryNode = factoryNode
    let factoryLoaded = defLoaded

    if (defineCall.parent?.kind === SyntaxKind.VariableDeclaration && defineCall.parent.name?.text) {
      factoryName = defineCall.parent.name.text
      displayFactoryNode = declarationDisplayNode(defineCall.parent)
    } else if (factoryNode.kind === SyntaxKind.Identifier) {
      const symRes = await this.resolveDeclSymbol(defLoaded.checker, factoryNode)
      if (symRes) {
        factoryName = symRes.name
        factoryNode = symRes.decl
        displayFactoryNode = declarationDisplayNode(symRes.decl)
        factoryLoaded = (await this.loadFile(symRes.sf.fileName)) ?? defLoaded
      }
    }

    const paramNames = extractParameterNames(factoryNode)
    const args: ParameterizedRuleArg[] = ruleMeta.args.map((value, idx) => ({
      ...(paramNames[idx] ? { name: paramNames[idx] } : {}),
      value,
    }))

    const factoryLoc = getLocation(factoryLoaded.sourceFile, displayFactoryNode)
    const factoryCode = displayFactoryNode.getText(factoryLoaded.sourceFile)
    const excludeKeys = new Set<string>([
      `${factoryLoc.file}:${factoryLoc.startLine}:${factoryLoc.startColumn}`,
    ])
    const helpers = await this.collectHelperDefinitions(factoryLoaded, factoryNode, excludeKeys)

    // Prefer the row expression AST if it is a direct call, else resolve callSite AST.
    let callLocation = factoryLoc
    let callCode = factoryCode
    if (rowExprContext && rowExprContext.expr) {
      callLocation = getLocation(rowExprContext.loaded.sourceFile, rowExprContext.expr)
      callCode = rowExprContext.expr.getText(rowExprContext.loaded.sourceFile)
    } else if (ruleMeta.callSite) {
      const callLoaded = await this.loadFile(ruleMeta.callSite.file)
      if (callLoaded) {
        const callExpr = findCallExpressionAtSite(callLoaded.sourceFile, ruleMeta.callSite)
        if (callExpr) {
          callLocation = getLocation(callLoaded.sourceFile, callExpr)
          callCode = callExpr.getText(callLoaded.sourceFile)
        }
      }
    }

    return {
      status: "resolved",
      location: callLocation,
      code: callCode,
      factory: {
        name: factoryName,
        location: factoryLoc,
        code: factoryCode,
        args,
      },
      helpers,
    }
  }

  private async resolveAstExpression(
    loaded: LoadedFile,
    expr: any,
    ruleMeta?: NonNullable<Extract<PredicateOrigin, { ruleMeta?: unknown }>["ruleMeta"]>,
  ): Promise<SourceProvenance> {
    const unwrapped = unwrapParensAndAssertions(expr)
    if (!unwrapped) {
      return { status: "unsupported", reason: "Could not locate predicate expression in AST." }
    }
    if (isDynamicFunctionConstructor(unwrapped)) {
      return {
        status: "unsupported",
        reason: "Dynamic Function constructor has no static TypeScript predicate source.",
      }
    }

    if (ruleMeta) {
      return this.resolveParameterizedRule(ruleMeta, { loaded, expr: unwrapped })
    }

    const loc = getLocation(loaded.sourceFile, unwrapped)
    const code = unwrapped.getText(loaded.sourceFile)
    const excludeKeys = new Set<string>([`${loc.file}:${loc.startLine}:${loc.startColumn}`])

    // If the predicate is an identifier referencing a named helper function (e.g. `noUnfinishedBlockers`),
    // resolve the helper declaration and its transitive helpers.
    if (unwrapped.kind === SyntaxKind.Identifier) {
      const resolved = await this.resolveDeclSymbol(loaded.checker, unwrapped)
      if (resolved && (await this.isUserHelperFile(loaded.program, resolved.sf))) {
        const display = declarationDisplayNode(resolved.decl)
        const declLoc = getLocation(resolved.sf, display)
        const declKey = `${declLoc.file}:${declLoc.startLine}:${declLoc.startColumn}`
        excludeKeys.add(declKey)
        const helpers: HelperDefinition[] = [
          { name: resolved.name, location: declLoc, code: display.getText(resolved.sf) },
        ]
        const declLoaded = await this.loadFile(resolved.sf.fileName)
        if (declLoaded) {
          helpers.push(
            ...(await this.collectHelperDefinitions(declLoaded, resolved.decl, excludeKeys, 1)),
          )
        }
        return { status: "resolved", location: loc, code, helpers }
      }
    }

    // If the predicate is an unwrapped factory CallExpression (e.g. `customFactory(2)`),
    // resolve the factory declaration and any literal arguments from AST.
    if (unwrapped.kind === SyntaxKind.CallExpression) {
      const calleeIdent =
        unwrapped.expression.kind === SyntaxKind.Identifier
          ? unwrapped.expression
          : unwrapped.expression.kind === SyntaxKind.PropertyAccessExpression
            ? unwrapped.expression.name
            : undefined
      if (calleeIdent) {
        const resolved = await this.resolveDeclSymbol(loaded.checker, calleeIdent)
        if (resolved && (await this.isUserHelperFile(loaded.program, resolved.sf))) {
          const display = declarationDisplayNode(resolved.decl)
          const declLoc = getLocation(resolved.sf, display)
          const declKey = `${declLoc.file}:${declLoc.startLine}:${declLoc.startColumn}`
          excludeKeys.add(declKey)

          let fnForParams = resolved.decl
          if (fnForParams.kind === SyntaxKind.VariableDeclaration && fnForParams.initializer) {
            fnForParams = unwrapParensAndAssertions(fnForParams.initializer)
          }
          const paramNames = extractParameterNames(fnForParams)
          const args: ParameterizedRuleArg[] = (unwrapped.arguments ?? []).map(
            (argNode: any, idx: number) => {
              const lit = tryReadStaticLiteral(argNode)
              return {
                ...(paramNames[idx] ? { name: paramNames[idx] } : {}),
                value: lit.ok ? lit.value : `<expr: ${argNode.getText(loaded.sourceFile)}>`,
              }
            },
          )
          const declLoaded = await this.loadFile(resolved.sf.fileName)
          const helpers = declLoaded
            ? await this.collectHelperDefinitions(declLoaded, resolved.decl, excludeKeys, 1)
            : []
          return {
            status: "resolved",
            location: loc,
            code,
            factory: {
              name: resolved.name,
              location: declLoc,
              code: display.getText(resolved.sf),
              args,
            },
            helpers,
          }
        }
      }
    }

    const helpers = await this.collectHelperDefinitions(loaded, unwrapped, excludeKeys)
    return { status: "resolved", location: loc, code, helpers }
  }

  private async resolveFieldFromObject(
    loaded: LoadedFile,
    objNode: any,
    field: string,
    single: boolean,
    predicateIndex: number,
    ruleMeta?: NonNullable<Extract<PredicateOrigin, { ruleMeta?: unknown }>["ruleMeta"]>,
  ): Promise<SourceProvenance> {
    const propExpr = unwrapParensAndAssertions(getObjectPropertyInitializer(objNode, field))
    if (!propExpr) {
      if (ruleMeta) return this.resolveParameterizedRule(ruleMeta)
      return {
        status: "unsupported",
        reason: `Could not locate property "${field}" in workflow AST.`,
      }
    }
    if (single) {
      return this.resolveAstExpression(loaded, propExpr, ruleMeta)
    }
    if (propExpr.kind === SyntaxKind.ArrayLiteralExpression) {
      const el = propExpr.elements?.[predicateIndex]
      if (!el) {
        if (ruleMeta) return this.resolveParameterizedRule(ruleMeta)
        return {
          status: "unsupported",
          reason: `Predicate index ${predicateIndex} in "${field}" was not a direct array literal element.`,
        }
      }
      if (el.kind === SyntaxKind.SpreadElement) {
        if (ruleMeta) return this.resolveParameterizedRule(ruleMeta)
        return {
          status: "unsupported",
          reason: `Predicate index ${predicateIndex} in "${field}" comes from a spread expression without defineRule provenance.`,
        }
      }
      return this.resolveAstExpression(loaded, el, ruleMeta)
    }
    // Non-array-literal expression (e.g. `required.map(...)`): use defineRule metadata if available!
    if (ruleMeta) {
      return this.resolveParameterizedRule(ruleMeta, { loaded, expr: propExpr })
    }
    return {
      status: "unsupported",
      reason: `Property "${field}" is computed dynamically (${propExpr.getText(loaded.sourceFile)}) without defineRule provenance.`,
    }
  }

  async resolveRoleDeclaration(
    wf: Workflow<any, any, any, any, any>,
    roleId: string,
  ): Promise<{ readonly location: SourceLocation; readonly code: string } | undefined> {
    const meta = getWorkflowMeta(wf)
    const origin = meta?.roleOrigins[roleId]
    const site =
      origin && "site" in origin && origin.site
        ? origin.site
        : meta?.modelSite
    if (!site) return undefined
    const loaded = await this.loadFile(site.file)
    if (!loaded) return undefined
    const call = findCallExpressionAtSite(loaded.sourceFile, site)
    if (!call) return undefined
    const specArg = unwrapParensAndAssertions(
      origin?.kind === "extend-role" ? call.arguments?.[1] : call.arguments?.[0],
    )
    const rolesObj = unwrapParensAndAssertions(getObjectPropertyInitializer(specArg, "roles"))
    const roleExpr = getObjectPropertyInitializer(rolesObj, roleId)
    if (!roleExpr) return undefined
    return {
      location: getLocation(loaded.sourceFile, roleExpr),
      code: roleExpr.getText(loaded.sourceFile),
    }
  }

  async resolveOrigin(
    wf: Workflow<any, any, any, any, any>,
    origin: PredicateOrigin | undefined,
  ): Promise<SourceProvenance> {
    if (!origin) {
      return {
        status: "unsupported",
        reason: "No source origin metadata was recorded for this condition.",
      }
    }

    if (origin.kind === "role-prefix") {
      const decl = await this.resolveRoleDeclaration(wf, origin.roleId)
      return {
        status: "role_prefix",
        roleId: origin.roleId,
        pattern: `actor === "${origin.roleId}" || actor.startsWith("${origin.roleId}:")`,
        ...(decl ? { declaration: decl } : {}),
      }
    }

    if (origin.kind === "untracked") {
      if (origin.ruleMeta) return this.resolveParameterizedRule(origin.ruleMeta)
      return { status: "unsupported", reason: origin.reason }
    }

    if (!origin.site) {
      if (origin.ruleMeta) return this.resolveParameterizedRule(origin.ruleMeta)
      return {
        status: "unsupported",
        reason: "No stack call-site location was available when this workflow was created.",
      }
    }

    const loaded = await this.loadFile(origin.site.file)
    if (!loaded) {
      if (origin.ruleMeta) return this.resolveParameterizedRule(origin.ruleMeta)
      return {
        status: "unsupported",
        reason: `Source file "${origin.site.file}" is not a readable TypeScript file on disk.`,
      }
    }

    const call = findCallExpressionAtSite(loaded.sourceFile, origin.site)
    if (!call) {
      if (origin.ruleMeta) return this.resolveParameterizedRule(origin.ruleMeta)
      return {
        status: "unsupported",
        reason: `Could not locate definition call at ${formatFilePath(origin.site.file)}:${origin.site.line}:${origin.site.column}.`,
      }
    }

    if (origin.kind === "model-role" || origin.kind === "extend-role") {
      const specArg = unwrapParensAndAssertions(
        origin.kind === "extend-role" ? call.arguments?.[1] : call.arguments?.[0],
      )
      const rolesObj = unwrapParensAndAssertions(getObjectPropertyInitializer(specArg, "roles"))
      const roleObj = unwrapParensAndAssertions(getObjectPropertyInitializer(rolesObj, origin.roleId))
      const matchesExpr = getObjectPropertyInitializer(roleObj, "matches")
      if (!matchesExpr) {
        if (origin.ruleMeta) return this.resolveParameterizedRule(origin.ruleMeta)
        return {
          status: "unsupported",
          reason: `Could not locate matches predicate for role "${origin.roleId}".`,
        }
      }
      return this.resolveAstExpression(loaded, matchesExpr, origin.ruleMeta)
    }

    if (origin.kind === "workflow-row") {
      let rowLoaded = loaded
      let specArg = unwrapParensAndAssertions(call.arguments?.[0])
      let trArray = unwrapParensAndAssertions(getObjectPropertyInitializer(specArg, "transitions"))
      // Handle JSC proper tail calls (`return model.workflow(...)`) inside workflow constructors.
      if (!trArray && call.expression?.kind === SyntaxKind.Identifier) {
        const resolvedFactory = await this.resolveDeclSymbol(loaded.checker, call.expression)
        if (resolvedFactory) {
          const factoryLoaded = (await this.loadFile(resolvedFactory.sf.fileName)) ?? loaded
          let innerCall: any
          const findInner = (n: any) => {
            if (
              n.kind === SyntaxKind.CallExpression &&
              n.expression?.kind === SyntaxKind.PropertyAccessExpression &&
              n.expression.name?.text === "workflow"
            ) {
              innerCall = n
            }
            n.forEachChild?.(findInner)
          }
          findInner(resolvedFactory.decl)
          if (innerCall) {
            rowLoaded = factoryLoaded
            specArg = unwrapParensAndAssertions(innerCall.arguments?.[0])
            trArray = unwrapParensAndAssertions(getObjectPropertyInitializer(specArg, "transitions"))
          }
        }
      }
      if (!trArray || trArray.kind !== SyntaxKind.ArrayLiteralExpression) {
        if (origin.ruleMeta) return this.resolveParameterizedRule(origin.ruleMeta)
        return {
          status: "unsupported",
          reason: "Workflow transitions list is not a static array literal.",
        }
      }
      const rowObj = unwrapParensAndAssertions(trArray.elements?.[origin.rowIndex])
      if (!rowObj || rowObj.kind !== SyntaxKind.ObjectLiteralExpression) {
        if (origin.ruleMeta) return this.resolveParameterizedRule(origin.ruleMeta)
        return {
          status: "unsupported",
          reason: `Transition row ${origin.rowIndex} is not a static object literal.`,
        }
      }
      return this.resolveFieldFromObject(
        rowLoaded,
        rowObj,
        origin.field,
        origin.single,
        origin.predicateIndex,
        origin.ruleMeta,
      )
    }

    if (origin.kind === "extend-update") {
      const editsArg = unwrapParensAndAssertions(call.arguments?.[1])
      const updArray = unwrapParensAndAssertions(getObjectPropertyInitializer(editsArg, "update"))
      if (!updArray || updArray.kind !== SyntaxKind.ArrayLiteralExpression) {
        if (origin.ruleMeta) return this.resolveParameterizedRule(origin.ruleMeta)
        return { status: "unsupported", reason: "extendWorkflow update list is not a static array literal." }
      }
      const updObj = unwrapParensAndAssertions(updArray.elements?.[origin.updateIndex])
      if (!updObj || updObj.kind !== SyntaxKind.ObjectLiteralExpression) {
        if (origin.ruleMeta) return this.resolveParameterizedRule(origin.ruleMeta)
        return {
          status: "unsupported",
          reason: `extendWorkflow update[${origin.updateIndex}] is not a static object literal.`,
        }
      }
      return this.resolveFieldFromObject(
        loaded,
        updObj,
        origin.field,
        origin.single,
        origin.predicateIndex,
        origin.ruleMeta,
      )
    }

    if (origin.kind === "extend-add") {
      const editsArg = unwrapParensAndAssertions(call.arguments?.[1])
      const addFn = getObjectPropertyInitializer(editsArg, "add")
      const addArray = extractReturnedArray(addFn)
      if (!addArray) {
        if (origin.ruleMeta) return this.resolveParameterizedRule(origin.ruleMeta)
        return { status: "unsupported", reason: "extendWorkflow add callback does not return a static array literal." }
      }
      const rowObj = unwrapParensAndAssertions(addArray.elements?.[origin.addIndex])
      if (!rowObj || rowObj.kind !== SyntaxKind.ObjectLiteralExpression) {
        if (origin.ruleMeta) return this.resolveParameterizedRule(origin.ruleMeta)
        return {
          status: "unsupported",
          reason: `extendWorkflow add[${origin.addIndex}] is not a static object literal.`,
        }
      }
      return this.resolveFieldFromObject(
        loaded,
        rowObj,
        origin.field,
        origin.single,
        origin.predicateIndex,
        origin.ruleMeta,
      )
    }

    return { status: "unsupported", reason: "Unrecognized predicate origin." }
  }
}

export async function withSourceResolver<T>(
  fn: (resolver: TypeScriptSourceResolver) => Promise<T>,
  existing?: TypeScriptSourceResolver,
): Promise<T> {
  if (existing) return fn(existing)
  const resolver = new TypeScriptSourceResolver()
  try {
    return await fn(resolver)
  } finally {
    await resolver.close()
  }
}

// ---------------------------------------------------------------------------
// Static Orientation (ZERO predicate or effect invocations!)
// ---------------------------------------------------------------------------

/**
 * Inspect a loaded workflow definition statically: documentation, states, complete states,
 * roles, actions, input/data schema fields, transition edges, loops, and original TypeScript
 * source for every predicate. Never invokes any predicate, dependency query, or apply effect.
 */
export async function inspectWorkflow(
  wf: Workflow<any, any, any, any, any>,
  resolver?: TypeScriptSourceResolver,
): Promise<WorkflowOrientation> {
  return withSourceResolver(async (res) => {
    const meta = getWorkflowMeta(wf)
    const loops = analyzeStatusLoops(wf)

    const states: StateOrientation[] = (Object.values(wf.states) as State[]).map((st) => ({
      id: st.id,
      description: st.description,
      complete: st.complete,
      isInitial: st.id === wf.initial.id,
    }))

    const completeStates = states.filter((s) => s.complete).map((s) => s.id)

    const roles: RoleOrientation[] = []
    for (const r of Object.values(wf.roles) as Role[]) {
      const origin = meta?.roleOrigins[r.id]
      const matcherSource = r.matches
        ? await res.resolveOrigin(wf, origin)
        : await res.resolveOrigin(wf, { kind: "role-prefix", roleId: r.id })
      roles.push({
        id: r.id,
        description: r.description,
        matcherKind: r.matches ? "predicate" : "prefix",
        matcherSource,
      })
    }

    const actions: ActionOrientation[] = (Object.values(wf.actions) as Action[]).map((act) => ({
      id: act.id,
      description: act.description,
      hasInput: act.input !== undefined,
      inputFields: extractSchemaFields(act.input),
    }))

    const transitions: TransitionRowOrientation[] = []
    for (let i = 0; i < wf.transitions.length; i++) {
      const row = wf.transitions[i]!
      const rowOrigin = meta?.rowOrigins[i]

      let byCond: StaticConditionOrientation | undefined
      if (row.by !== undefined) {
        const source = await res.resolveOrigin(wf, rowOrigin?.by)
        byCond = {
          kind: "authority",
          index: 0,
          ...(isRoleValue(row.by)
            ? { role: { id: row.by.id, description: row.by.description } }
            : {}),
          source,
        }
      }

      const requiresConds: StaticConditionOrientation[] = []
      for (let j = 0; j < row.requires.length; j++) {
        requiresConds.push({
          kind: "requires",
          index: j,
          source: await res.resolveOrigin(wf, rowOrigin?.requires[j]),
        })
      }

      const validateConds: StaticConditionOrientation[] = []
      for (let j = 0; j < row.validate.length; j++) {
        validateConds.push({
          kind: "input_check",
          index: j,
          source: await res.resolveOrigin(wf, rowOrigin?.validate[j]),
        })
      }

      transitions.push({
        index: i,
        from: row.from.id,
        on: row.on.id,
        to: row.to.id,
        sameState: row.from.id === row.to.id,
        ...(row.description !== undefined ? { description: row.description } : {}),
        actionDescription: row.on.description,
        ...(byCond ? { by: byCond } : {}),
        requires: requiresConds,
        validate: validateConds,
      })
    }

    return {
      id: wf.id,
      description: wf.description,
      initial: wf.initial.id,
      dataFields: extractSchemaFields(wf.schema),
      states,
      completeStates,
      roles,
      actions,
      transitions,
      graph: {
        edges: wf.transitions.map((row, rowIndex) => ({
          rowIndex,
          from: row.from.id,
          on: row.on.id,
          to: row.to.id,
          sameState: row.from.id === row.to.id,
        })),
        sameStateActions: loops.sameStateActions,
        reopenLoops: loops.reopenLoops,
        hasDependenciesQuery: typeof wf.dependencies === "function",
      },
    }
  }, resolver)
}

/**
 * Inspect an entire loaded project statically without invoking any predicates or effects.
 */
export async function inspectProject(
  project: Project,
  resolver?: TypeScriptSourceResolver,
): Promise<ProjectOrientation> {
  return withSourceResolver(async (res) => {
    const workflows: Record<string, WorkflowOrientation> = {}
    for (const [type, wf] of Object.entries(project)) {
      workflows[type] = await inspectWorkflow(wf, res)
    }
    return { workflows }
  }, resolver)
}

// ---------------------------------------------------------------------------
// Concrete Item & Actor Runtime Orientation (reuses real checks, never runs effects)
// ---------------------------------------------------------------------------

async function hydrateCondition(
  wf: Workflow<any, any, any, any, any>,
  cond: ConditionEvaluation,
  resolver: TypeScriptSourceResolver,
): Promise<ConditionInspection> {
  const needsSource =
    cond.kind === "authority" || cond.kind === "requires" || cond.kind === "input_check"
  const source = needsSource ? await resolver.resolveOrigin(wf, cond.origin) : undefined
  return {
    kind: cond.kind,
    index: cond.index,
    status: cond.status,
    ...(cond.role ? { role: cond.role } : {}),
    ...(source ? { source } : {}),
    evidence: cond.evidence,
    ...(cond.schemaIssues ? { schemaIssues: cond.schemaIssues } : {}),
    ...(cond.error ? { error: cond.error } : {}),
    ...(cond.detail ? { detail: cond.detail } : {}),
  }
}

/**
 * Inspect a concrete item and actor at runtime: current state, applicable transition rows,
 * exact condition pass/fail/needs_input statuses, original TypeScript predicate source +
 * helper definitions + parameterized rule arguments, and captured evidence.
 * Reuses the exact `evaluateRowChecks` engine and never invokes `apply` effects.
 */
export async function inspectItem<P extends Project>(
  runner: ProjectRunner<P>,
  itemId: string,
  actor: string,
  options?: {
    readonly action?: string
    readonly input?: unknown
    readonly hasInput?: boolean
    readonly resolver?: TypeScriptSourceResolver
  },
): Promise<ItemOrientation> {
  const rawItem = runner.get(itemId)
  if (!rawItem) {
    throw new Error(`Cannot inspect unknown item "${itemId}".`)
  }
  const wf = runner.workflows[rawItem.type]
  if (!wf) {
    throw new Error(`No workflow registered for item type "${rawItem.type}".`)
  }
  const currentStateObj = wf.states[rawItem.status]
  if (!currentStateObj) {
    throw new Error(`Item "${itemId}" has unknown state "${rawItem.status}".`)
  }

  return withSourceResolver(async (res) => {
    const work = runner.view()
    const dependencies = computeDependencyEvidence(wf, rawItem, work)
    const applicableRows: ApplicableRowOrientation[] = []

    for (let i = 0; i < wf.transitions.length; i++) {
      const row = wf.transitions[i]!
      if (row.from.id !== rawItem.status) continue
      if (options?.action !== undefined && row.on.id !== options.action) continue

      const provideInput =
        options?.hasInput === true || (options !== undefined && "input" in options && options.input !== undefined)
      const evalRes = evaluateRowChecks(
        wf,
        i,
        rawItem,
        actor,
        work,
        provideInput ? { provided: true, rawInput: options?.input } : { provided: false },
      )

      const hydrated: ConditionInspection[] = []
      for (const c of evalRes.conditions) {
        hydrated.push(await hydrateCondition(wf, c, res))
      }

      applicableRows.push({
        rowIndex: i,
        from: evalRes.from,
        on: evalRes.on,
        to: evalRes.to,
        sameState: evalRes.sameState,
        ...(evalRes.description !== undefined ? { description: evalRes.description } : {}),
        actionDescription: row.on.description,
        inputFields: extractSchemaFields(row.on.input),
        status: evalRes.status,
        conditions: hydrated,
        failedConditions: hydrated.filter((c) => c.status === "fail" || c.status === "error"),
      })
    }

    return {
      item: {
        id: rawItem.id,
        type: rawItem.type,
        status: rawItem.status,
        data: rawItem.data,
      },
      workflow: {
        id: wf.id,
        description: wf.description,
      },
      actor,
      currentState: {
        id: currentStateObj.id,
        description: currentStateObj.description,
        complete: currentStateObj.complete,
      },
      ...(dependencies ? { dependencies } : {}),
      applicableRows,
    }
  }, options?.resolver)
}

/**
 * Hydrate full TypeScript source provenance on a TransitionOutcome returned by `runner.run`.
 */
export async function explainOutcome(
  wf: Workflow<any, any, any, any, any>,
  outcome: TransitionOutcome,
  resolver?: TypeScriptSourceResolver,
): Promise<ExplainedOutcome> {
  return withSourceResolver(async (res) => {
    const conditions: ConditionInspection[] = []
    for (const c of outcome.conditions) {
      conditions.push(await hydrateCondition(wf, c, res))
    }
    return {
      ok: outcome.ok,
      itemId: outcome.itemId,
      itemType: outcome.itemType,
      action: outcome.action,
      actor: outcome.actor,
      rowIndex: outcome.rowIndex,
      fromStatus: outcome.fromStatus,
      toStatus: outcome.toStatus,
      conditions,
      failedConditions: conditions.filter((c) => c.status === "fail" || c.status === "error"),
      ...(outcome.dependencies ? { dependencies: outcome.dependencies } : {}),
    }
  }, resolver)
}
