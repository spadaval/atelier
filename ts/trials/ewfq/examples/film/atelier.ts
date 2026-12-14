// Film production project: shot review with immutable takes and exact selection.
// Takes are domain facts inside one shot item; media binaries stay in studio storage.
import { Schema as S } from "effect"
import { defineModel, NonBlankString, type Project } from "../../workflow.ts"

const PositiveInt = S.Int.check(S.isGreaterThan(0))
const QcStatus = S.Literals(["passed", "pending", "failed"])

const TakeFields = {
  takeNumber: PositiveInt.annotate({ description: "Positive sequential take number unique within the shot." }),
  mediaUri: NonBlankString.annotate({ description: "Pointer to the take media asset in studio storage." }),
  mediaDigest: NonBlankString.annotate({ description: "Content digest identifying the exact media asset." }),
  qcStatus: QcStatus.annotate({ description: "Studio quality-control status for the take." }),
  notes: S.String.annotate({ description: "Artist or review notes attached to this take." }),
}

export const ShotData = S.Struct({
  shotCode: NonBlankString.annotate({ description: "Production shot identifier (e.g. SH042)." }),
  takes: S.Array(S.Struct({ ...TakeFields, artist: NonBlankString })).annotate({
    description: "Immutable history of submitted takes for this shot.",
  }),
  selection: S.NullOr(
    S.Struct({
      takeNumber: PositiveInt,
      mediaUri: NonBlankString,
      mediaDigest: NonBlankString,
      selectedBy: NonBlankString,
      rationale: NonBlankString,
    }),
  ).annotate({ description: "Supervisor's selected take metadata and rationale." }),
})

const SelectInput = S.Struct({
  takeNumber: PositiveInt.annotate({ description: "Take number chosen by the supervisor." }),
  rationale: NonBlankString.annotate({ description: "Editorial or creative rationale for selecting this take." }),
})

export const findTake = (data: typeof ShotData.Type, takeNumber: number) =>
  data.takes.find((t) => t.takeNumber === takeNumber)

const shotModel = defineModel({
  id: "shot",
  description: "Shot review tracking immutable take pointers and exact supervisor selection.",
  schema: ShotData,
  states: {
    review: { description: "Shot is accumulating takes and awaiting supervisor selection." },
    selected: { description: "Supervisor has selected an exact take for final delivery.", complete: true },
  },
  roles: {
    artist: { description: "Shot artist who submits new take pointers." },
    supervisor: { description: "Reviewing supervisor who selects the winning take with rationale." },
  },
  actions: {
    submitTake: {
      description: "Record a new take pointer without replacing prior takes.",
      input: S.Struct(TakeFields),
    },
    select: {
      description: "Select an exact take (including an earlier take) with rationale.",
      input: SelectInput,
    },
  },
})

const { review, selected } = shotModel.states
const { artist, supervisor } = shotModel.roles
const { submitTake, select } = shotModel.actions

export const shot = shotModel.workflow({
  initial: review,
  transitions: [
    {
      from: review,
      on: submitTake,
      to: review,
      by: artist,
      validate: ({ item, input }) => findTake(item.data, input.takeNumber) === undefined,
      apply: ({ item, actor, input }) => ({
        ...item.data,
        takes: [...item.data.takes, { ...input, artist: actor }],
      }),
    },
    {
      from: review,
      on: select,
      to: selected,
      by: supervisor,
      requires: ({ item }) => item.data.takes.length > 0,
      validate: ({ item, input }) => findTake(item.data, input.takeNumber) !== undefined,
      apply: ({ item, actor, input }) => {
        const chosen = findTake(item.data, input.takeNumber)!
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
      },
    },
  ],
})

export default { shot } satisfies Project
