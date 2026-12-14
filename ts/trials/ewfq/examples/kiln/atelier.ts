// Kiln / Drydock: shared deliveries and engineering code coordination.
// Ship revisions and linked design questions live in ./ship.ts.
import { Schema as S } from "effect"
import { extendWorkflow } from "../../compose.ts"
import { type CodeData, engineering, engineeringOperations } from "../../engineering.ts"
import {
  defineModel,
  NonBlankString,
  onlyChanges,
  operation,
  type Project,
  type ReadContext,
  type WorkView,
} from "../../workflow.ts"
import { acceptRevision, decide, designQuestion, editMakerKit, ship } from "./ship.ts"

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
type Delivery = typeof DeliveryData.Type

const LandedDeliveryData = S.Struct({
  ...DeliveryData.fields,
  landedRevision: NonBlankString,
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
      check: onlyChanges<Delivery>("suitePassed", "landedRevision"),
    },
  ],
})

export const land = operation({
  description: "Land the shared delivery once its integration suite passes.",
  state: deliveryModel.states.open,
  by: deliveryModel.roles.shipwright,
  input: LandInput,
  run: ({ item, input }) =>
    item.transition(deliveryModel.states.landed, {
      suitePassed: input.suitePassed,
      landedRevision: input.revision,
    }),
})

const linkedDeliveries = (itemId: string, work: WorkView) =>
  work.list(delivery).filter((d) => d.data.workIds.includes(itemId))

const unlandedDeliveries = (itemId: string, work: WorkView) =>
  linkedDeliveries(itemId, work).filter((d) => d.status !== "landed")

const hasLinkedDelivery = ({ item, work }: ReadContext<CodeData, string>): boolean =>
  linkedDeliveries(item.id, work).length > 0

const allLinkedDeliveriesLanded = ({ item, work }: ReadContext<CodeData, string>): boolean =>
  unlandedDeliveries(item.id, work).length === 0

const recordedPartialOutcome = ({ next }: { readonly next: { readonly data: CodeData } }): boolean =>
  next.data.outcome !== null

const reopenRequires = [hasLinkedDelivery, allLinkedDeliveriesLanded] as const
const reopenChecks = [onlyChanges<CodeData>("outcome"), recordedPartialOutcome] as const

const { open, building, in_review, approved, done } = engineering.states
const { agent } = engineering.roles

export const code = extendWorkflow(engineering, {
  description: "Kiln engineering workflow gating completion on linked Drydock deliveries.",
  update: [
    {
      from: approved,
      to: done,
      appendRequires: allLinkedDeliveriesLanded,
    },
  ],
  add: ({ states }) => [
    {
      from: states.building,
      to: states.open,
      description: "Return building work to open after recording partial progress on a landed delivery.",
      by: agent,
      requires: reopenRequires,
      check: reopenChecks,
    },
    {
      from: states.in_review,
      to: states.open,
      description: "Return in-review work to open after recording partial progress on a landed delivery.",
      by: agent,
      requires: reopenRequires,
      check: reopenChecks,
    },
    {
      from: states.approved,
      to: states.open,
      description: "Return approved work to open after recording partial progress on a landed delivery.",
      by: agent,
      requires: reopenRequires,
      check: reopenChecks,
    },
  ],
})

const ProgressInput = S.Struct({
  outcome: NonBlankString.annotate({ description: "Summary of the partial progress delivered." }),
})

export const recordProgress = operation({
  description: "Record partial outcome against a landed delivery while returning work to open.",
  states: [building, in_review, approved],
  by: agent,
  input: ProgressInput,
  run: ({ item, input }) => item.transition(open, { outcome: input.outcome }),
})

export default {
  workflows: { code, delivery, ship, designQuestion },
  operations: {
    ...engineeringOperations,
    recordProgress,
    land,
    acceptRevision,
    editMakerKit,
    decide,
  },
} satisfies Project
