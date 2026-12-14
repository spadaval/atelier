// Kiln / Drydock: shared deliveries and engineering code coordination.
// Ship revisions and linked design questions live in ./ship.ts.
import { Schema as S } from "effect"
import { appendRequires, extendWorkflow } from "../../compose.ts"
import { engineering } from "../../engineering.ts"
import {
  defineWorkflow,
  NonBlankString,
  type Project,
  role,
  type WorkView,
} from "../../workflow.ts"
import { designQuestion, ship } from "./ship.ts"

export const DeliveryData = S.Struct({
  title: NonBlankString,
  workIds: S.Array(NonBlankString),
  suitePassed: S.Boolean,
  landedRevision: S.NullOr(NonBlankString),
})

export const delivery = defineWorkflow({
  schema: DeliveryData,
  statuses: ["open", "landed"],
  initial: "open",
  transitions: {
    land: {
      description: "Land a shared delivery once its integration suite passes.",
      from: ["open"],
      to: "landed",
      by: role("shipwright"),
      input: S.Struct({
        revision: NonBlankString,
        suitePassed: S.Boolean,
      }),
      validate: [
        ({ input }) => {
          if (!input.suitePassed) {
            return `Delivery cannot land while the Drydock integration suite is failing.`
          }
        },
      ],
      apply: ({ item, input }) => ({
        ...item.data,
        suitePassed: input.suitePassed,
        landedRevision: input.revision,
      }),
    },
  },
})

function linkedDeliveries(itemId: string, work: WorkView) {
  const linked = work.list(delivery).filter((d) => d.data.workIds.includes(itemId))
  const unlanded = linked
    .filter((d) => d.status !== "landed")
    .map((d) => `Linked delivery "${d.id}" is "${d.status}", not "landed".`)
  return { linked, unlanded }
}

export const code = extendWorkflow(engineering, {
  update: {
    complete: appendRequires(({ item, work }) => linkedDeliveries(item.id, work).unlanded),
  },
  add: {
    recordProgress: {
      description: "Record partial outcome against a landed delivery while keeping work open.",
      from: ["building", "in_review", "approved"],
      to: "open",
      by: engineering.transitions.complete.by,
      input: S.Struct({ outcome: NonBlankString }),
      requires: [
        ({ item, work }) => {
          const { linked, unlanded } = linkedDeliveries(item.id, work)
          if (linked.length === 0) return `Item "${item.id}" is not linked to any delivery.`
          return unlanded
        },
      ],
      apply: ({ item, input }) => ({ ...item.data, outcome: input.outcome }),
    },
  },
})

export default {
  code,
  delivery,
  ship,
  designQuestion,
} satisfies Project
