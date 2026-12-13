// Atelier itself (programmable): latest preset + GitHub `ts` CI check on ts/** + requiredFor cutover blockers.
import { engineering } from "@atelier/engineering"
import { requireCheck } from "@atelier/github"
import { requiredForCutoverBlockers } from "./helpers"

export default engineering({
  preset: "latest",
  kinds: ["change", "cutover"],
  mergeRules: {
    add: [requireCheck("ts", { paths: ["ts/**"] })],
  },
  blockers: requiredForCutoverBlockers,
})
