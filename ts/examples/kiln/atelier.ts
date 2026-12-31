// Kiln / Drydock project: shared deliveries, extended engineering code items,
// ship revisions, and linked design questions (in ./ship.ts).
import { defineProject } from "atelier"
import {
  defineModel,
  extendWorkflow,
  NonBlankString,
  Schema as S,
  type ProjectStore,
  type ReadContext,
  type WorkView,
} from "@atelier/workflows"
import {
  approve,
  claim,
  complete,
  engineering,
  newCodeItem,
  recordChecks,
  requestChanges,
  submit,
  type CodeData,
} from "../shared/engineering.ts"
import {
  acceptShipRevision,
  assessQuestionFitness,
  decideQuestion,
  designQuestion,
  editMakerKit,
  ship,
  shipRevision,
} from "./ship.ts"

export const DeliveryData = S.Struct({
  title: NonBlankString.annotate({ description: "Shared integration delivery title." }),
  workIds: S.Array(NonBlankString).annotate({
    description: "Code item IDs gated on this shared delivery.",
  }),
  suitePassed: S.Boolean.annotate({ description: "Whether the Drydock integration suite passed." }),
  landedRevision: S.NullOr(NonBlankString).annotate({
    description: "Revision identifier recorded when the delivery landed.",
  }),
})

const LandedDeliveryData = S.Struct({
  ...DeliveryData.fields,
  landedRevision: NonBlankString,
})

const deliveryModel = defineModel({
  id: "delivery",
  description: "Shared Drydock integration delivery gating linked engineering code items.",
  schema: DeliveryData,
  states: {
    open: { description: "Delivery is open and has not yet landed its integration suite." },
    landed: {
      description: "Delivery has landed with a passing integration suite.",
      complete: true,
      schema: LandedDeliveryData,
      invariants: ({ item }) => item.data.suitePassed,
    },
  },
  roles: {
    shipwright: { description: "Shipwright authorized to land shared Drydock deliveries." },
  },
})

export const delivery = deliveryModel.workflow({
  initial: deliveryModel.states.open,
  transitions: [
    {
      from: deliveryModel.states.open,
      to: deliveryModel.states.landed,
      description: "Land the shared delivery once its integration suite passes.",
      by: deliveryModel.roles.shipwright,
    },
  ],
})

export function landDelivery(
  store: ProjectStore<any>,
  id: string,
  landedRevision: string,
  suitePassed: boolean,
) {
  return store.transition(id, delivery.states.landed, { landedRevision, suitePassed })
}

const linkedDeliveries = (itemId: string, work: WorkView) =>
  work.list(delivery).filter((d) => d.data.workIds.includes(itemId))

export const hasLinkedDelivery = ({ item, work }: ReadContext<CodeData, string>): boolean =>
  linkedDeliveries(item.id, work).length > 0

export const allLinkedDeliveriesLanded = ({ item, work }: ReadContext<CodeData, string>): boolean =>
  linkedDeliveries(item.id, work).every((d) => d.status === "landed")

const { open, building, in_review, approved, done } = engineering.states
const { agent } = engineering.roles
const reopenRequires = [hasLinkedDelivery, allLinkedDeliveriesLanded] as const

export const code = extendWorkflow(engineering, {
  description: "Kiln engineering workflow gating completion on linked Drydock deliveries.",
  updateTransitions: [
    {
      from: approved,
      to: done,
      appendRequires: allLinkedDeliveriesLanded,
    },
  ],
  addTransitions: () => [
    {
      from: building,
      to: open,
      description: "Return building work to open after recording partial progress on a landed delivery.",
      by: agent,
      requires: reopenRequires,
    },
    {
      from: in_review,
      to: open,
      description: "Return in-review work to open after recording partial progress on a landed delivery.",
      by: agent,
      requires: reopenRequires,
    },
    {
      from: approved,
      to: open,
      description: "Return approved work to open after recording partial progress on a landed delivery.",
      by: agent,
      requires: reopenRequires,
    },
  ],
})

export function recordProgress(store: ProjectStore<any>, id: string, outcome: string) {
  return store.transition(id, open, { outcome })
}

export default defineProject({ slug: "kiln", base: "master", workflows: { code, delivery, ship, designQuestion } })

export {
  acceptShipRevision,
  approve,
  assessQuestionFitness,
  claim,
  complete,
  decideQuestion,
  designQuestion,
  editMakerKit,
  newCodeItem,
  recordChecks,
  requestChanges,
  ship,
  shipRevision,
  submit,
}
