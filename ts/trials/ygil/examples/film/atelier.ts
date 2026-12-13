// Film production (programmable): artist submits takes; supervisor can select
// an earlier take (e.g. take 3 while take 4 exists) with durable rationale.
import { shotWorkflow } from "./screening"

export default shotWorkflow({ requireQcPass: false })
