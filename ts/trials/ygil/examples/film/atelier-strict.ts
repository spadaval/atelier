// Film production (changed rule): require QC pass on the chosen take before select.
import { shotWorkflow } from "./screening"

export default shotWorkflow({ requireQcPass: true })
