// Core's `Condition` as the Desk's API declares it (ts/packages/server/src/api/Condition.ts):
// its kind, who resolves it, whether it is a decision, core's words, and a
// refusal's reason. A condition's other fields stay in core.
import type { Condition } from "@atelier/core"
import type * as Api from "./api.ts"

export const apiCondition = (c: Condition): Api.Condition => ({
  kind: c.kind,
  resolver: c.resolver,
  decision: c.decision,
  message: c.message,
  ...(c.kind === "refused" ? { reason: c.reason } : {}),
})
