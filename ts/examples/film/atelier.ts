// Film production project: shot review with append-by-convention takes and exact take selection.
// Media stays in studio tools; records store take pointers, digests, and supervisor rationale.
// Snapshot invariants check unique take numbers and matching selection pointers; `submitTake`
// appends by convention, while raw `store.update` calls can still rewrite take history.
import { defineProject } from "atelier"
import {
  defineModel,
  NonBlankString,
  Schema as S,
  type ProjectStore,
} from "@atelier/workflows"

const PositiveInt = S.Int.check(S.isGreaterThan(0))
const QcStatus = S.Literals(["passed", "pending", "failed"])

const TakeRecord = S.Struct({
  takeNumber: PositiveInt.annotate({ description: "Positive take number unique within the shot." }),
  mediaUri: NonBlankString.annotate({ description: "Pointer to the take media asset in studio storage." }),
  mediaDigest: NonBlankString.annotate({ description: "Content digest identifying the exact media asset." }),
  qcStatus: QcStatus.annotate({ description: "Studio quality-control status for the take." }),
  notes: S.String.annotate({ description: "Artist or review notes attached to this take." }),
  artist: NonBlankString.annotate({ description: "Artist who submitted this take." }),
})

const SelectionSchema = S.Struct({
  takeNumber: PositiveInt,
  mediaUri: NonBlankString,
  mediaDigest: NonBlankString,
  selectedBy: NonBlankString,
  rationale: NonBlankString,
})

export const ShotData = S.Struct({
  shotCode: NonBlankString.annotate({ description: "Production shot identifier (e.g. SH042)." }),
  takes: S.Array(TakeRecord).annotate({
    description:
      "Submitted take pointers for this shot (submitTake appends by convention; uniqueTakeNumbers checks snapshot uniqueness).",
  }),
  selection: S.NullOr(SelectionSchema).annotate({
    description: "Supervisor's selected take metadata and rationale.",
  }),
})
export type Shot = typeof ShotData.Type

const SelectedShotData = S.Struct({ ...ShotData.fields, selection: SelectionSchema })

export const findTake = (data: Shot, takeNumber: number) =>
  data.takes.find((t) => t.takeNumber === takeNumber)

export function uniqueTakeNumbers({ item }: { readonly item: { readonly data: Shot } }): boolean {
  return new Set(item.data.takes.map((t) => t.takeNumber)).size === item.data.takes.length
}

export function selectionMatchesExistingTake({
  item,
}: {
  readonly item: { readonly data: Shot }
}): boolean {
  if (item.data.selection === null) return false
  const chosen = findTake(item.data, item.data.selection.takeNumber)
  return (
    chosen !== undefined &&
    chosen.mediaUri === item.data.selection.mediaUri &&
    chosen.mediaDigest === item.data.selection.mediaDigest
  )
}

const shotModel = defineModel({
  id: "shot",
  description: "Shot review tracking uniquely numbered take pointers and exact supervisor selection.",
  schema: ShotData,
  states: {
    review: {
      description: "Shot is accumulating takes and awaiting supervisor selection.",
      invariants: [uniqueTakeNumbers, ({ item }) => item.data.selection === null],
    },
    selected: {
      description: "Supervisor has selected an exact take for final delivery.",
      complete: true,
      schema: SelectedShotData,
      invariants: [uniqueTakeNumbers, selectionMatchesExistingTake],
    },
  },
  roles: {
    artist: { description: "Shot artist who submits new take pointers." },
    supervisor: { description: "Reviewing supervisor who selects the winning take with rationale." },
  },
})

const { review, selected } = shotModel.states
const { supervisor } = shotModel.roles

export const shot = shotModel.workflow({
  initial: review,
  transitions: [
    {
      from: review,
      to: selected,
      description: "Supervisor selects an exact take (including an earlier take) with rationale.",
      by: supervisor,
      requires: ({ item }) => item.data.takes.length > 0,
    },
  ],
})

export default defineProject({ slug: "film", base: "master", workflows: { shot } })

// Helper convention: appends a take while in `review` for an `artist` actor.
// Raw `store.update` calls enforce only schema and snapshot invariants (`uniqueTakeNumbers`,
// `selectionMatchesExistingTake`) and can rewrite take history.
export function submitTake(
  store: ProjectStore<any>,
  id: string,
  take: Omit<typeof TakeRecord.Type, "artist">,
) {
  const current = store.read(shot, id)
  if (!current) throw new Error(`Shot "${id}" does not exist.`)
  if (current.status !== "review") {
    throw new Error(`Shot "${id}" must be in review to submit takes (currently ${current.status}).`)
  }
  if (store.actor !== "artist" && !store.actor.startsWith("artist:")) {
    throw new Error(`Actor "${store.actor}" does not hold the artist role.`)
  }
  return store.update(id, { takes: [...current.data.takes, { ...take, artist: store.actor }] })
}

export function selectTake(
  store: ProjectStore<any>,
  id: string,
  takeNumber: number,
  rationale: string,
) {
  const current = store.read(shot, id)
  if (!current) throw new Error(`Shot "${id}" does not exist.`)
  const chosen = findTake(current.data, takeNumber)
  return store.transition(id, selected, {
    selection: {
      takeNumber,
      mediaUri: chosen?.mediaUri ?? "missing",
      mediaDigest: chosen?.mediaDigest ?? "missing",
      selectedBy: store.actor,
      rationale,
    },
  })
}
