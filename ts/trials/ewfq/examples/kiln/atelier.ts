// Kiln / Drydock: imported engineering workflow alongside Kiln's own workflows.
// Policy edits use plain object and array spread — no builders, presets, or merge rules.
import { type CodeData, type CodeStatus, engineering } from "../../engineering.ts"
import type { Project, Workflow } from "../../workflow.ts"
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
  code: {
    ...engineering,
    transitions: {
      ...engineering.transitions,
      // Real policy edit via spread: code linked to a delivery cannot complete until it lands.
      complete: {
        ...engineering.transitions.complete,
        requires: [...engineering.transitions.complete.requires, linkedDeliveryLanded],
      },
      // Additional transition via spread: record partial delivery outcome without closing.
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
  } satisfies Workflow<CodeData, CodeStatus>,
  delivery,
  ship,
  designQuestion,
} satisfies Project
