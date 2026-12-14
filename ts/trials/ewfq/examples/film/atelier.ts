// Film production project: shot review with immutable takes and exact selection.
// Takes are domain facts added via in-state updates; media binaries stay in studio storage.
import { Schema as S } from "effect"
import {
  appendsEntry,
  defineModel,
  NonBlankString,
  onlyChanges,
  operation,
  type Project,
} from "../../workflow.ts"

const PositiveInt = S.Int.check(S.isGreaterThan(0))
const QcStatus = S.Literals(["passed", "pending", "failed"])

const TakeFields = {
  takeNumber: PositiveInt.annotate({ description: "Positive sequential take number unique within the shot." }),
  mediaUri: NonBlankString.annotate({ description: "Pointer to the take media asset in studio storage." }),
  mediaDigest: NonBlankString.annotate({ description: "Content digest identifying the exact media asset." }),
  qcStatus: QcStatus.annotate({ description: "Studio quality-control status for the take." }),
  notes: S.String.annotate({ description: "Artist or review notes attached to this take." }),
}
const TakeInput = S.Struct(TakeFields)

const SelectionSchema = S.Struct({
  takeNumber: PositiveInt,
  mediaUri: NonBlankString,
  mediaDigest: NonBlankString,
  selectedBy: NonBlankString,
  rationale: NonBlankString,
})

export const ShotData = S.Struct({
  shotCode: NonBlankString.annotate({ description: "Production shot identifier (e.g. SH042)." }),
  takes: S.Array(S.Struct({ ...TakeFields, artist: NonBlankString })).annotate({
    description: "Immutable history of submitted takes for this shot.",
  }),
  selection: S.NullOr(SelectionSchema).annotate({
    description: "Supervisor's selected take metadata and rationale.",
  }),
})
type Shot = typeof ShotData.Type

const SelectedShotData = S.Struct({ ...ShotData.fields, selection: SelectionSchema })

const SelectInput = S.Struct({
  takeNumber: PositiveInt.annotate({ description: "Take number chosen by the supervisor." }),
  rationale: NonBlankString.annotate({ description: "Editorial or creative rationale for selecting this take." }),
})

export const findTake = (data: Shot, takeNumber: number) =>
  data.takes.find((t) => t.takeNumber === takeNumber)

export const uniqueTakeNumbers = ({ item }: { readonly item: { readonly data: Shot } }): boolean =>
  new Set(item.data.takes.map((t) => t.takeNumber)).size === item.data.takes.length

export const selectionMatchesExistingTake = ({
  item,
}: {
  readonly item: { readonly data: Shot }
}): boolean => {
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
  description: "Shot review tracking immutable take pointers and exact supervisor selection.",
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
const { artist, supervisor } = shotModel.roles

export const shot = shotModel.workflow({
  initial: review,
  updates: [
    {
      state: review,
      description: "Artist appends a new take pointer without replacing prior takes.",
      by: artist,
      check: [
        onlyChanges<Shot>("takes"),
        appendsEntry<Shot, "takes">("takes", ({ actor, added }) => added.artist === actor),
      ],
    },
  ],
  transitions: [
    {
      from: review,
      to: selected,
      description: "Supervisor selects an exact take (including an earlier take) with rationale.",
      by: supervisor,
      requires: ({ item }) => item.data.takes.length > 0,
      check: [
        onlyChanges<Shot>("selection"),
        ({ next, actor }) => next.data.selection?.selectedBy === actor,
      ],
    },
  ],
})

export const submitTake = operation({
  description: "Record a new take pointer without replacing prior takes.",
  state: review,
  by: artist,
  input: TakeInput,
  run: ({ item, actor, input }) =>
    item.update({ takes: [...item.data.takes, { ...input, artist: actor }] }),
})

export const select = operation({
  description: "Select an exact take (including an earlier take) with rationale.",
  state: review,
  by: supervisor,
  input: SelectInput,
  validate: ({ item, input }) => findTake(item.data, input.takeNumber) !== undefined,
  run: ({ item, actor, input }) => {
    const chosen = findTake(item.data, input.takeNumber)!
    return item.transition(selected, {
      selection: {
        takeNumber: chosen.takeNumber,
        mediaUri: chosen.mediaUri,
        mediaDigest: chosen.mediaDigest,
        selectedBy: actor,
        rationale: input.rationale,
      },
    })
  },
})

export default {
  workflows: { shot },
  operations: { submitTake, select },
} satisfies Project
