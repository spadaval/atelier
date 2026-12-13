// Localization (fixed lifecycle comparison):
// Fixed ties freshness to branch `reviewedCommit`, not `fingerprint(source, text)`,
// and has no `decide`/`verify` actions for independent locale freshness against a shared source.
import { engineering } from "@atelier/fixed"
import { fixedLocaleAuthorityRule } from "./catalog"

export default engineering({
  preset: "default",
  reviewRules: {
    add: [fixedLocaleAuthorityRule],
  },
})
