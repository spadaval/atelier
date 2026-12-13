// Journal publishing (changed rule): require 2 independent referee reports before revise or review-accept.
import { manuscriptWorkflow } from "./journal"

export default manuscriptWorkflow({ minReports: 2 })
