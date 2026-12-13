// Construction coordination project: specialists map to disciplines and structural
// must reply on the current drawing before a manager can designate an official answer.
import type { Project } from "../../workflow.ts"
import { requestForInformation } from "./site.ts"

export const specialists = {
  "specialist:mep": "mep",
  "specialist:structural": "structural",
} as const

export default {
  rfi: requestForInformation({
    specialists,
    requiredReplies: ["structural"],
  }),
} satisfies Project
