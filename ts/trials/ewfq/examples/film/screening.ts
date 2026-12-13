// Film production helpers (Flow Production Tracking-inspired shot review).
// Takes are domain facts inside one shot item; media binaries stay in studio storage.
import { Schema as S } from "effect"
import {
  type ApplyContext,
  NonBlankString,
  type ReadContext,
} from "../../workflow.ts"

export const PositiveInt = S.Int.check(S.isGreaterThan(0))

export const ShotTake = S.Struct({
  takeNumber: PositiveInt,
  artist: NonBlankString,
  mediaUri: NonBlankString,
  mediaDigest: NonBlankString,
  qcStatus: S.Literals(["passed", "pending", "failed"]),
  notes: S.String,
})
export type ShotTake = typeof ShotTake.Type

export const ShotSelection = S.Struct({
  takeNumber: PositiveInt,
  mediaUri: NonBlankString,
  mediaDigest: NonBlankString,
  selectedBy: NonBlankString,
  rationale: NonBlankString,
})
export type ShotSelection = typeof ShotSelection.Type

export const ShotData = S.Struct({
  shotCode: NonBlankString,
  takes: S.Array(ShotTake),
  selection: S.NullOr(ShotSelection),
})
export type ShotData = typeof ShotData.Type

export const SHOT_STATUSES = ["review", "selected"] as const
export type ShotStatus = (typeof SHOT_STATUSES)[number]

export const SubmitTakeInput = S.Struct({
  takeNumber: PositiveInt,
  mediaUri: NonBlankString,
  mediaDigest: NonBlankString,
  qcStatus: S.Literals(["passed", "pending", "failed"]),
  notes: S.String,
})
export type SubmitTakeInput = typeof SubmitTakeInput.Type

export const SelectTakeInput = S.Struct({
  takeNumber: PositiveInt,
  rationale: NonBlankString,
})
export type SelectTakeInput = typeof SelectTakeInput.Type

export function hasAnyTake({ item }: ReadContext<ShotData, ShotStatus>) {
  if (item.data.takes.length === 0) {
    return `Shot "${item.data.shotCode}" has no submitted takes yet.`
  }
}

export function uniqueTakeNumber({
  item,
  input,
}: ApplyContext<ShotData, ShotStatus, SubmitTakeInput>) {
  if (item.data.takes.some((t) => t.takeNumber === input.takeNumber)) {
    return `Take ${input.takeNumber} already exists on shot "${item.data.shotCode}"; duplicate take numbers are refused.`
  }
}

export function takeExists({
  item,
  input,
}: ApplyContext<ShotData, ShotStatus, SelectTakeInput>) {
  if (!item.data.takes.some((t) => t.takeNumber === input.takeNumber)) {
    const available = item.data.takes.map((t) => t.takeNumber).join(", ")
    return `Take ${input.takeNumber} does not exist on shot "${item.data.shotCode}" (available: ${available || "none"}).`
  }
}

/** Optional policy rule: require selected take to have passed studio QC. */
export function takePassedQc({
  item,
  input,
}: ApplyContext<ShotData, ShotStatus, SelectTakeInput>) {
  const match = item.data.takes.find((t) => t.takeNumber === input.takeNumber)
  if (!match) return undefined
  if (match.qcStatus !== "passed") {
    return `Take ${match.takeNumber} has qcStatus "${match.qcStatus}"; policy requires "passed".`
  }
}

export function addTake({
  item,
  actor,
  input,
}: ApplyContext<ShotData, ShotStatus, SubmitTakeInput>): ShotData {
  return {
    ...item.data,
    takes: [
      ...item.data.takes,
      {
        takeNumber: input.takeNumber,
        artist: actor,
        mediaUri: input.mediaUri,
        mediaDigest: input.mediaDigest,
        qcStatus: input.qcStatus,
        notes: input.notes,
      },
    ],
  }
}

export function chooseTake({
  item,
  actor,
  input,
}: ApplyContext<ShotData, ShotStatus, SelectTakeInput>): ShotData {
  const chosen = item.data.takes.find((t) => t.takeNumber === input.takeNumber)
  if (!chosen) {
    throw new Error(`Take ${input.takeNumber} not found on shot "${item.data.shotCode}".`)
  }
  return {
    ...item.data,
    selection: {
      takeNumber: chosen.takeNumber,
      mediaUri: chosen.mediaUri,
      mediaDigest: chosen.mediaDigest,
      selectedBy: actor,
      rationale: input.rationale,
    },
  }
}

// Pure helper functions and schemas live above; `atelier.ts` defines the shot workflow.
