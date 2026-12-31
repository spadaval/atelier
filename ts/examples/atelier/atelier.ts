// Atelier project: reuses the shared engineering workflow and adds a required CI check.
// Child items declare `parentId` to block a parent/cutover item without editing the parent record;
// unrelated open siblings (`parentId: null`) stay open without blocking completion.
import { defineProject } from "atelier"
import { defineRule, extendWorkflow, type ReadContext } from "@atelier/workflows"
import {
  approve,
  claim,
  complete,
  engineering,
  newCodeItem,
  recordChecks,
  requestChanges,
  submit,
  unfinishedBlockers,
  unfinishedDependencies,
  type CheckResult,
  type CodeData,
} from "../shared/engineering.ts"

export const requireCheck = defineRule(
  function requireCheck(checkName: string) {
    return ({ item }: ReadContext<CodeData, string>): boolean =>
      item.data.checks.some((c) => c.name === checkName && c.passed)
  },
  ["checkName"],
)

const { approved, done } = engineering.states

export const code = extendWorkflow(engineering, {
  description:
    "Atelier engineering workflow requiring passing `ts` verification and derived child blockers before completion.",
  states: [
    {
      state: done,
      appendInvariants: requireCheck("ts"),
    },
  ],
  updateTransitions: [
    {
      from: approved,
      to: done,
      description:
        "Complete approved work once checks (including `ts`) pass and all blockers and children are done.",
      appendRequires: requireCheck("ts"),
    },
  ],
})

export default defineProject({ slug: "atelier", base: "master", workflows: { code } })

export {
  approve,
  claim,
  complete,
  newCodeItem,
  recordChecks,
  requestChanges,
  submit,
  unfinishedBlockers,
  unfinishedDependencies,
  type CheckResult,
  type CodeData,
}
