// Localization (programmable): per-locale translation approval bound to
// fingerprint(source, text) via `decision(...)`.
import { decision } from "@atelier/workflow"
import { fingerprint, localeReviewer, translation } from "./catalog"

export default decision({
  kind: "translation",
  subject: (item, ctx) => translation(item, ctx),
  revision: (t) => fingerprint(t.source, t.text),
  decideBy: (_item, t) => localeReviewer(t.locale),
})
