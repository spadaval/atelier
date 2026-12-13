// Construction coordination (changed rule): require a structural discipline reply before designate/close.
import { rfiWorkflow } from "./site"

export default rfiWorkflow({ requiredDiscipline: "structural" })
