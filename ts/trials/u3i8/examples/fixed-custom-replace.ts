import { engineering } from "@atelier/fixed"
import { soloLocalReview } from "./rules/review-rules"

export default engineering({
  preset: "default",
  reviewRules: {
    replace: [soloLocalReview],
  },
})
