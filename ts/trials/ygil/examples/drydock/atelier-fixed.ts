// Drydock (fixed lifecycle comparison):
// Code tasks work cleanly with `suitePassed`, but `@atelier/fixed` has no
// `project()`, no `decision()`, and no custom `ship` stages; design questions
// and ship certification must either live in an external Kiln engine or be
// crammed into engineering's review/merge stages via ad-hoc field guards.
import { engineering } from "@atelier/fixed"
import { suitePassed } from "./drydock"

export default engineering({
  preset: "latest",
  mergeRules: {
    add: [suitePassed],
  },
})
