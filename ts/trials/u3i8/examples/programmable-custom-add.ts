import { engineering } from "@atelier/engineering"
import { requireCliTranscript } from "./rules/review-rules"

export default engineering({
  preset: "latest",
  reviewRules: {
    add: [requireCliTranscript],
  },
})
