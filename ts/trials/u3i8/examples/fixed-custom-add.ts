import { engineering } from "@atelier/fixed"
import { requireCliTranscript } from "./rules/review-rules"

export default engineering({
  preset: "latest",
  reviewRules: {
    add: [requireCliTranscript],
  },
})
