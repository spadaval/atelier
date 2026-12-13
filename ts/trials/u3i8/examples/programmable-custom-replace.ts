import { engineering } from "@atelier/engineering"
import { soloLocalReview } from "./rules/review-rules"

export default engineering({
  preset: "default",
  reviewRules: {
    replace: [soloLocalReview],
  },
})
