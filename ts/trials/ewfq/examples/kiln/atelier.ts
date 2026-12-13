// Kiln / Drydock: extends engineering for shared deliveries alongside ship and design workflows.
import { appendRequires, extendWorkflow } from "../../compose.ts"
import { engineering } from "../../engineering.ts"
import type { Project } from "../../workflow.ts"
import {
  delivery,
  DeliveryProgressInput,
  designQuestion,
  hasLandedDelivery,
  linkedDeliveryLanded,
  recordDeliveryProgress,
  ship,
} from "./drydock.ts"

export default {
  code: extendWorkflow(engineering, {
    update: {
      complete: appendRequires(linkedDeliveryLanded),
    },
    add: {
      recordProgress: {
        description: "Record partial outcome against a landed delivery while keeping work open.",
        from: ["building", "in_review", "approved"],
        to: "open",
        by: engineering.transitions.complete.by,
        input: DeliveryProgressInput,
        requires: [hasLandedDelivery],
        apply: recordDeliveryProgress,
      },
    },
  }),
  delivery,
  ship,
  designQuestion,
} satisfies Project
