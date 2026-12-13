// Disposable Kiln & ADE integration for the `atelier-ygil` trial.
// Mirrors Kiln's `packages/ade/src/ade-url.ts` URL codec and `packages/workflow/src/process.ts`
// check-freshness contract using sanitized, self-contained disposable workspaces.
// Never touches `/home/supadava/projects/kiln` or any live user data.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

function shortHash(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ (ch + (i & 0xff)), 0x85ebca6b) >>> 0
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`
}

export type AdePerspective = "stage" | "work" | "library"
export type StageMode = "3d" | "compare" | "review" | "tool"

export interface AdeLocation {
  readonly experience: string
  readonly perspective: AdePerspective
  readonly target?: string
  readonly stageMode?: StageMode
  readonly part?: string
  readonly flag?: string
  readonly proposal?: string
}

export function formatAdeUrl(loc: AdeLocation): string {
  const exp = encodeURIComponent(loc.experience)
  const path = `/${exp}/${loc.perspective}`
  const params = new URLSearchParams()
  if (loc.target) params.set("target", loc.target)
  if (loc.stageMode && loc.stageMode !== "3d") params.set("mode", loc.stageMode)
  if (loc.part) params.set("part", loc.part)
  if (loc.flag) params.set("flag", loc.flag)
  if (loc.proposal) params.set("proposal", loc.proposal)
  const qs = params.toString()
  return qs ? `${path}?${qs}` : path
}

export function buildAdeDeepLink(baseUrl: string, loc: AdeLocation): string {
  return `${baseUrl.replace(/\/+$/, "")}${formatAdeUrl(loc)}`
}

export function parseAdeUrl(rawUrl: string): AdeLocation {
  const parsed = new URL(rawUrl, "http://127.0.0.1:4173")
  const segments = parsed.pathname.split("/").filter(Boolean).map(decodeURIComponent)
  const experience = segments[0] ?? ""
  const persp = segments[1]
  const perspective: AdePerspective =
    persp === "stage" || persp === "work" || persp === "library" ? persp : "stage"
  const modeRaw = parsed.searchParams.get("mode")
  const stageMode: StageMode | undefined =
    modeRaw === "3d" || modeRaw === "compare" || modeRaw === "review" || modeRaw === "tool"
      ? modeRaw
      : undefined
  return {
    experience,
    perspective,
    ...(parsed.searchParams.get("target") ? { target: parsed.searchParams.get("target")! } : {}),
    ...(stageMode ? { stageMode } : {}),
    ...(parsed.searchParams.get("part") ? { part: parsed.searchParams.get("part")! } : {}),
    ...(parsed.searchParams.get("flag") ? { flag: parsed.searchParams.get("flag")! } : {}),
    ...(parsed.searchParams.get("proposal") ? { proposal: parsed.searchParams.get("proposal")! } : {}),
  }
}

export interface DisposableKilnCheckRecord {
  readonly check: "sim-checker"
  readonly target: string
  readonly passed: boolean
  readonly blueprintPath: string
  readonly blueprintDigest: string
  readonly toolDigest: string
  /** Reproduces Kiln TSK-79: baseline sim-checker does NOT include maker-kit in its own input digest. */
  readonly tracksMakerKit: boolean
  readonly makerKitDigest: string
  readonly shipDigest: string
  readonly ranAt: string
}

/**
 * Compute and serialize a disposable `.kiln/results/sim-checker/result.json`
 * matching `examples/drydock/drydock.ts`'s deterministic hashing contract.
 */
export function buildSimCheckerResult(spec: {
  readonly target: string
  readonly blueprintPath: string
  readonly blueprintText: string
  readonly toolText: string
  readonly makerKitPath: string
  readonly makerKitText: string
  readonly passed?: boolean
  readonly tracksMakerKit?: boolean
}): DisposableKilnCheckRecord {
  const tracksMakerKit = spec.tracksMakerKit ?? false
  const blueprintDigest = shortHash(`${spec.blueprintPath}\0${spec.blueprintText}`)
  const toolDigest = shortHash(`tools/sim-checker/check.ts\0${spec.toolText}`)
  const makerKitDigest = shortHash(`${spec.makerKitPath}\0${spec.makerKitText}`)
  const shipDigest = tracksMakerKit
    ? `ship-${shortHash(`${blueprintDigest}:${toolDigest}:${makerKitDigest}`)}`
    : `ship-${shortHash(`${blueprintDigest}:${toolDigest}`)}`
  return {
    check: "sim-checker",
    target: spec.target,
    passed: spec.passed ?? true,
    blueprintPath: spec.blueprintPath,
    blueprintDigest,
    toolDigest,
    tracksMakerKit,
    makerKitDigest,
    shipDigest,
    ranAt: new Date().toISOString(),
  }
}

export interface AdeDraftPin {
  readonly pinId: string
  readonly assetId: string
  readonly part: string
  readonly coords: readonly [number, number, number]
  readonly note: string
  readonly committed: false
  readonly updatedAt: string
}

export interface UnsavedResponseDraft {
  readonly itemId: string
  readonly targetRevision: string
  readonly choice: string
  readonly rationale: string
  readonly savedAt: string
}

export interface AdeFlag {
  readonly id: string
  readonly target: string
  readonly part: string
  readonly summary: string
  readonly status: "open" | "resolved"
}

export interface AdeLocalStoreState {
  readonly experience: string
  readonly pins: Record<string, AdeDraftPin>
  readonly drafts: Record<string, UnsavedResponseDraft>
  readonly flags: AdeFlag[]
  readonly openedLinks: string[]
}

/**
 * Local ADE state store kept OUTSIDE the Git repository (in a disposable temp
 * directory), mirroring ADE's local SQLite/anchor/draft state that a Git-only
 * agent cannot observe without ADE access.
 */
export class DisposableAdeStore {
  readonly filePath: string

  constructor(stateDir: string, experience = "drydock") {
    this.filePath = join(stateDir, "ade-store.json")
    if (!existsSync(this.filePath)) {
      const initial: AdeLocalStoreState = {
        experience,
        pins: {
          "pin-lance-radiator": {
            pinId: "pin-lance-radiator",
            assetId: "lance",
            part: "cooling-loop",
            coords: [12.4, 2.1, -3.8],
            note: "Initial cooling manifold anchor from ADE viewport",
            committed: false,
            updatedAt: new Date().toISOString(),
          },
        },
        drafts: {},
        flags: [
          {
            id: "FLG-lance-cooling",
            target: "lance",
            part: "cooling-loop",
            summary: "Confirm dual-train split hot loop cooling topology on Lance patrol corvette",
            status: "open",
          },
        ],
        openedLinks: [],
      }
      this.write(initial)
    }
  }

  read(): AdeLocalStoreState {
    return JSON.parse(readFileSync(this.filePath, "utf8")) as AdeLocalStoreState
  }

  private write(state: AdeLocalStoreState): void {
    mkdirSync(dirname(this.filePath), { recursive: true })
    writeFileSync(this.filePath, `${JSON.stringify(state, null, 2)}\n`, "utf8")
  }

  recordOpenLink(url: string): AdeLocation {
    const state = this.read()
    const loc = parseAdeUrl(url)
    state.openedLinks.push(url)
    this.write(state)
    return loc
  }

  moveDraftPin(pin: {
    readonly pinId: string
    readonly assetId: string
    readonly part: string
    readonly coords: readonly [number, number, number]
    readonly note: string
  }): AdeDraftPin {
    const state = this.read()
    const next: AdeDraftPin = {
      ...pin,
      committed: false,
      updatedAt: new Date().toISOString(),
    }
    state.pins[pin.pinId] = next
    this.write(state)
    return next
  }

  saveDraft(draft: Omit<UnsavedResponseDraft, "savedAt">): UnsavedResponseDraft {
    const state = this.read()
    const next: UnsavedResponseDraft = {
      ...draft,
      savedAt: new Date().toISOString(),
    }
    state.drafts[draft.itemId] = next
    this.write(state)
    return next
  }

  getDraft(itemId: string): UnsavedResponseDraft | undefined {
    return this.read().drafts[itemId]
  }

  clearDraft(itemId: string): void {
    const state = this.read()
    delete state.drafts[itemId]
    this.write(state)
  }

  resolveFlag(flagId: string): void {
    const state = this.read()
    for (let i = 0; i < state.flags.length; i++) {
      const f = state.flags[i]!
      if (f.id === flagId) {
        state.flags[i] = { ...f, status: "resolved" }
      }
    }
    this.write(state)
  }
}

export const SANITIZED_LANCE_BLUEPRINT_V1 = `// Sanitized disposable fixture representing a dual-train corvette cooling layout.
export const lanceShip = {
  id: "lance",
  hullClass: "corvette",
  makerKit: "src/ships/maker-kit/ironvane.ts",
  cooling: {
    vitalLoop: "dual-train-heat-exchanger",
    hotLoopSplit: 2,
    radiatorMarginKw: 42,
  },
}
`

export const SANITIZED_LANCE_BLUEPRINT_V2 = `// Sanitized disposable fixture: agent edit updating Lance radiator margin and bypass valve.
export const lanceShip = {
  id: "lance",
  hullClass: "corvette",
  makerKit: "src/ships/maker-kit/ironvane.ts",
  cooling: {
    vitalLoop: "dual-train-heat-exchanger",
    hotLoopSplit: 2,
    radiatorMarginKw: 58,
    crossFeedBypassValve: "CV-204",
  },
}
`

export const SANITIZED_MAKER_KIT_V1 = `// Sanitized disposable fixture: maker-kit heat exchanger parameters.
export const ironvaneKit = {
  exchangerEffectiveness: 0.84,
  nominalCoolantTempK: 345,
}
`

export const SANITIZED_MAKER_KIT_V2 = `// Sanitized disposable fixture: maker-kit edit (NOT tracked by Kiln baseline sim-checker, TSK-79).
export const ironvaneKit = {
  exchangerEffectiveness: 0.72,
  nominalCoolantTempK: 368,
}
`

export const SANITIZED_MAKER_KIT_V3 = `// Sanitized disposable fixture: subsequent maker-kit edit after audit repair (tracked when tracksMakerKit=true).
export const ironvaneKit = {
  exchangerEffectiveness: 0.68,
  nominalCoolantTempK: 374,
}
`

export const SANITIZED_SIM_CHECKER_V1 = `// Sanitized disposable sim-checker tool fixture.
export function checkShip(marginKw: number): boolean {
  return marginKw >= 30
}
`

export const SANITIZED_SIM_CHECKER_V2 = `// Sanitized disposable sim-checker tool fixture (updated threshold).
export function checkShip(marginKw: number): boolean {
  return marginKw >= 45
}
`
