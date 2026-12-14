// Film production project: shot review with immutable takes and exact selection.
// Takes are domain facts inside one shot item; media binaries stay in studio storage.
import { Schema as S } from "effect"
import { defineWorkflow, NonBlankString, type Project, role } from "../../workflow.ts"

const PositiveInt = S.Int.check(S.isGreaterThan(0))
const QcStatus = S.Literals(["passed", "pending", "failed"])

const TakeFields = {
  takeNumber: PositiveInt,
  mediaUri: NonBlankString,
  mediaDigest: NonBlankString,
  qcStatus: QcStatus,
  notes: S.String,
}

export const ShotData = S.Struct({
  shotCode: NonBlankString,
  takes: S.Array(S.Struct({ ...TakeFields, artist: NonBlankString })),
  selection: S.NullOr(
    S.Struct({
      takeNumber: PositiveInt,
      mediaUri: NonBlankString,
      mediaDigest: NonBlankString,
      selectedBy: NonBlankString,
      rationale: NonBlankString,
    }),
  ),
})

const findTake = (data: typeof ShotData.Type, takeNumber: number) =>
  data.takes.find((t) => t.takeNumber === takeNumber)

export const shot = defineWorkflow({
  schema: ShotData,
  statuses: ["review", "selected"],
  initial: "review",
  transitions: {
    submitTake: {
      description: "Artist records a new take pointer (media stays in studio storage).",
      from: ["review"],
      by: role("artist"),
      input: S.Struct(TakeFields),
      validate: [
        ({ item, input }) => {
          if (findTake(item.data, input.takeNumber)) {
            return `Take ${input.takeNumber} already exists on shot "${item.data.shotCode}"; duplicate take numbers are refused.`
          }
        },
      ],
      apply: ({ item, actor, input }) => ({
        ...item.data,
        takes: [...item.data.takes, { ...input, artist: actor }],
      }),
    },
    select: {
      description: "Supervisor selects an exact take (even an earlier one) with rationale.",
      from: ["review"],
      to: "selected",
      by: role("supervisor"),
      input: S.Struct({
        takeNumber: PositiveInt,
        rationale: NonBlankString,
      }),
      requires: [
        ({ item }) => {
          if (item.data.takes.length === 0) {
            return `Shot "${item.data.shotCode}" has no submitted takes yet.`
          }
        },
      ],
      validate: [
        ({ item, input }) => {
          if (!findTake(item.data, input.takeNumber)) {
            const available = item.data.takes.map((t) => t.takeNumber).join(", ")
            return `Take ${input.takeNumber} does not exist on shot "${item.data.shotCode}" (available: ${available || "none"}).`
          }
        },
      ],
      apply: ({ item, actor, input }) => {
        const chosen = findTake(item.data, input.takeNumber)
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
      },
    },
  },
})

export default { shot } satisfies Project
