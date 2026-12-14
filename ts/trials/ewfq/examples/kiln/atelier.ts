// Kiln / Drydock: shared deliveries and engineering code coordination.
// Ship revisions and linked design questions live in ./ship.ts.
import { Schema as S } from "effect"
import { extendWorkflow } from "../../compose.ts"
import { type CodeData, type CodeStatus, engineering } from "../../engineering.ts"
import {
  defineModel,
  NonBlankString,
  type Project,
  type ReadContext,
  type WorkView,
} from "../../workflow.ts"
import { designQuestion, ship } from "./ship.ts"

export const DeliveryData = S.Struct({
  title: NonBlankString.annotate({ description: "Shared integration delivery title." }),
  workIds: S.Array(NonBlankString).annotate({
    description: "Code item IDs whose completion is gated on this shared delivery.",
  }),
  suitePassed: S.Boolean.annotate({ description: "Whether the Drydock integration suite passed." }),
  landedRevision: S.NullOr(NonBlankString).annotate({
    description: "Revision identifier recorded when the delivery landed.",
  }),
})

const LandInput = S.Struct({
  revision: NonBlankString.annotate({ description: "Integration revision being landed." }),
  suitePassed: S.Boolean.annotate({ description: "Drydock integration suite pass status." }),
})

const deliveryModel = defineModel({
  id: "delivery",
  description: "Shared Drydock integration delivery gating linked engineering code items.",
  schema: DeliveryData,
  states: {
    open: { description: "Delivery is open and has not yet landed its integration suite." },
    landed: { description: "Delivery has landed with a passing integration suite.", complete: true },
  },
  roles: {
    shipwright: { description: "Shipwright authorized to land shared Drydock deliveries." },
  },
  actions: {
    land: {
      description: "Land the shared delivery once its integration suite passes.",
      input: LandInput,
    },
  },
})

export const delivery = deliveryModel.workflow({
  initial: deliveryModel.states.open,
  transitions: [
    {
      from: deliveryModel.states.open,
      on: deliveryModel.actions.land,
      to: deliveryModel.states.landed,
      by: deliveryModel.roles.shipwright,
      validate: ({ input }) => input.suitePassed,
      apply: ({ item, input }) => ({
        ...item.data,
        suitePassed: input.suitePassed,
        landedRevision: input.revision,
      }),
    },
  ],
})

const linkedDeliveries = (itemId: string, work: WorkView) =>
  work.list(delivery).filter((d) => d.data.workIds.includes(itemId))

const unlandedDeliveries = (itemId: string, work: WorkView) =>
  linkedDeliveries(itemId, work).filter((d) => d.status !== "landed")

const hasLinkedDelivery = ({ item, work }: ReadContext<CodeData, CodeStatus>): boolean =>
  linkedDeliveries(item.id, work).length > 0

const allLinkedDeliveriesLanded = ({ item, work }: ReadContext<CodeData, CodeStatus>): boolean =>
  unlandedDeliveries(item.id, work).length === 0

const { open, building, in_review, approved } = engineering.states
const { agent } = engineering.roles
const { complete } = engineering.actions

export const code = extendWorkflow(engineering, {
  description: "Kiln engineering workflow gating completion on linked Drydock deliveries.",
  actions: {
    recordProgress: {
      description: "Record partial outcome against a landed delivery while returning work to open.",
      input: S.Struct({
        outcome: NonBlankString.annotate({ description: "Summary of the partial progress delivered." }),
      }),
    },
  },
  update: [
    {
      from: approved,
      on: complete,
      appendRequires: allLinkedDeliveriesLanded,
    },
  ],
  add: ({ actions: { recordProgress }, transitions }) =>
    transitions([
      {
        from: building,
        on: recordProgress,
        to: open,
        by: agent,
        requires: [hasLinkedDelivery, allLinkedDeliveriesLanded],
        apply: ({ item, input }) => ({ ...item.data, outcome: input.outcome }),
      },
      {
        from: in_review,
        on: recordProgress,
        to: open,
        by: agent,
        requires: [hasLinkedDelivery, allLinkedDeliveriesLanded],
        apply: ({ item, input }) => ({ ...item.data, outcome: input.outcome }),
      },
      {
        from: approved,
        on: recordProgress,
        to: open,
        by: agent,
        requires: [hasLinkedDelivery, allLinkedDeliveriesLanded],
        apply: ({ item, input }) => ({ ...item.data, outcome: input.outcome }),
      },
    ]),
})

export default {
  code,
  delivery,
  ship,
  designQuestion,
} satisfies Project
