# What each role can find at a handoff, before and after the split

Made with `evals/agent-factory/harness/handoffs.py <after> --before <before>`,
from builds of 0fe4f3fb5 (before) and this branch (after). No model ran.

## Handoffs

| Workflow | Handoff | Role | Statement | Before | Now |
| --- | --- | --- | --- | --- | --- |
| default | a shared fault reaches the lead | implementer | `enough to reproduce it` | read | read |
| default | a shared fault reaches the lead | implementer | `ask the lead to split it into a separate enabler item` | read | read |
| default | a shared fault reaches the lead | lead | `steps that reproduce it` | - | read |
| default | a shared fault reaches the lead | lead | `enabler` | read | read |
| default | a disputed fact reaches a fresh reviewer | implementer | `respond <finding> --rebutted '<fact>'\. A fresh reviewer judges` | read | read |
| default | a disputed fact reaches a fresh reviewer | reviewer | `If you reviewed an earlier round of this item and the brief carries a rebuttal, you are not fresh` | read | read |
| default | a disputed fact reaches a fresh reviewer | reviewer | `If it holds, withdraw the finding; if not, keep it` | read | read |
| default | scope stays with the outcome's owner | implementer | `respond <finding> --not-built '<reason>'` | read | read |
| default | scope stays with the outcome's owner | reviewer | `went to the mission's lead, who rules on it` | read | read |
| default | scope stays with the outcome's owner | lead | `You can split, shrink, reorder or drop items or Where the dispute is whether the work belongs in the item` | read | read |
| default | scope stays with the outcome's owner | lead | `The human owns the outcome itself or When what you learn changes the goal, tell them` | read | read |
| default | another round | implementer | `When round 3 or later asks for changes, do not submit again by yourself` | read | read |
| default | another round | implementer | `run atelier submit: a fresh reviewer judges a rebuttal, so the item goes back to review` | read | read |
| default | another round | lead | `atelier rule <id> (fix or reshape)` | read | read |
| default | the scales | reviewer | `size the whole change on three scales` | read | read |
| default | the scales | reviewer | `Severity is what breaks, not how big the fix is` | read | read |
| default | planning, with no record yet | unassigned | `atelier plan \"<title>\"` | read | read |
| default | planning, with no record yet | planner | `No step waits for a sign-off` | read | read |
| default | planning, with no record yet | planner | `respond <finding> --fixed` | read | read |
| default | maintenance, with no record yet | unassigned | `ask where an investment now would make that work possible` | - | read |
| default | maintenance, with no record yet | unassigned | `# Garden\b or # Gardening investigation` | read | read |
| latest | a shared fault reaches the lead | implementer | `enough to reproduce it` | read | read |
| latest | a shared fault reaches the lead | implementer | `ask the lead to split it into a separate enabler item` | read | read |
| latest | a shared fault reaches the lead | lead | `steps that reproduce it` | - | read |
| latest | a shared fault reaches the lead | lead | `enabler` | read | read |
| latest | a disputed fact reaches a fresh reviewer | implementer | `respond <finding> --rebutted '<fact>'\. A fresh reviewer judges` | read | read |
| latest | a disputed fact reaches a fresh reviewer | reviewer | `If you reviewed an earlier round of this item and the brief carries a rebuttal, you are not fresh` | read | read |
| latest | a disputed fact reaches a fresh reviewer | reviewer | `If it holds, withdraw the finding; if not, keep it` | read | read |
| latest | scope stays with the outcome's owner | implementer | `respond <finding> --not-built '<reason>'` | read | read |
| latest | scope stays with the outcome's owner | reviewer | `went to the mission's lead, who rules on it` | read | read |
| latest | scope stays with the outcome's owner | lead | `You can split, shrink, reorder or drop items or Where the dispute is whether the work belongs in the item` | read | read |
| latest | scope stays with the outcome's owner | lead | `The human owns the outcome itself or When what you learn changes the goal, tell them` | read | read |
| latest | another round | implementer | `When round 3 or later asks for changes, do not submit again by yourself` | read | read |
| latest | another round | implementer | `run atelier submit: a fresh reviewer judges a rebuttal, so the item goes back to review` | read | read |
| latest | another round | lead | `atelier rule <id> (fix or reshape)` | read | read |
| latest | the scales | reviewer | `size the whole change on three scales` | read | read |
| latest | the scales | reviewer | `Severity is what breaks, not how big the fix is` | read | read |
| latest | planning, with no record yet | unassigned | `atelier plan \"<title>\"` | read | read |
| latest | planning, with no record yet | planner | `No step waits for a sign-off` | read | read |
| latest | planning, with no record yet | planner | `respond <finding> --fixed` | read | read |
| latest | maintenance, with no record yet | unassigned | `ask where an investment now would make that work possible` | read | read |
| latest | maintenance, with no record yet | unassigned | `# Garden\b or # Gardening investigation` | named | read |

## Records

- yes: the lead's status names the shared fault filed from the feature
- yes: its record on that branch holds the reproduction
- yes: the fresh reviewer's brief holds the rebuttal's fact
- yes: the fresh reviewer can withdraw the disputed finding and approve
- yes: the lead's status owes the decision on the finding not built
- yes: merge still holds the approved item for the lead's ruling
- yes: taking over a stalled mission prints the guides `status` gives its lead

## What each role is sent to

- default, reviewer: procedure/review; 538 words (before: role/reviewer; 538 words)
- latest, reviewer: procedure/review, procedure/design-first-review; 919 words (before: role/reviewer, procedure/design-first-review; 921 words)
- default, lead: role/lead, procedure/lead; 1536 words (before: role/lead, procedure/checkpoint; 1850 words)
- latest, lead: role/lead, procedure/lead; 1080 words (before: role/lead, procedure/checkpoint; 1104 words)
- default, implementer: role/implementer, procedure/implementation; 1298 words (before: role/implementer, procedure/implementation; 1281 words)
- latest, implementer: role/implementer, procedure/implementation; 1308 words (before: role/implementer, procedure/implementation; 1291 words)
- default, unassigned: role/planner, procedure/planning, procedure/backlog, role/gardener, procedure/garden; 4499 words (before: role/planner, procedure/backlog, procedure/garden; 3937 words)
- latest, unassigned: role/planner, procedure/planning, role/product-manager, role/gardener, procedure/garden; 2544 words (before: role/planner, role/product-manager, role/gardener; 1016 words)
- default, planner: role/planner, procedure/planning; 1361 words (before: role/planner; 1064 words)
- latest, planner: role/planner, procedure/planning, standard/plan; 1577 words (before: role/planner, procedure/planning, standard/plan; 1395 words)

## Sentences the older reader was given and this one is not

- default, reviewer: 31 given, 31 still given, 0 in a guide named there, 0 worded otherwise or gone
- latest, reviewer: 54 given, 53 still given, 0 in a guide named there, 1 worded otherwise or gone
  - The reviewer role still applies; this changes the order you read in.*
- default, lead: 74 given, 50 still given, 23 in a guide named there, 1 worded otherwise or gone
  - Write it on a backlog branch, run `atelier close <mission> --branch backlog/<slug>` there, and land it with `atelier publish`.
- latest, lead: 73 given, 44 still given, 27 in a guide named there, 2 worded otherwise or gone
  - It replaces the default lead role.*
  - You can split, shrink, reorder or drop items, and file new ones with `atelier new --in <mission>`, on a backlog branch or the item's own.
- default, implementer: 65 given, 65 still given, 0 in a guide named there, 0 worded otherwise or gone
- latest, implementer: 66 given, 66 still given, 0 in a guide named there, 0 worded otherwise or gone
- default, unassigned: 179 given, 178 still given, 0 in a guide named there, 1 worded otherwise or gone
  - Forming a mission is a conversation with them (`atelier guide role/planner`).
- latest, unassigned: 61 given, 46 still given, 0 in a guide named there, 15 worded otherwise or gone
  - It replaces the default planner role.*
  - You work out what to build and how, with the human.
  - Planning a mission is a conversation: the human owns the product's direction, and you draw it out of them.
  - You drive: you gather the evidence, develop the alternatives, recommend a path and keep real dissent visible.
  - A lead, a gardener or a product manager plans this way too; planning is a procedure, not a stage.
  - Work through `atelier guide procedure/planning`.
  - Write the plan to `atelier guide standard/plan`, file its items with `atelier new --in <mission>`, and commit.
  - Write in the plan what the human asked for and what you inferred.
  - A continuing responsibility for the team's ability to do future work, usually exercised between missions.*
  - A year of successful missions can still leave a codebase nobody wants to touch.
  - You hold no record of your own: an investigation becomes items, or a proposed mission.
  - Follow `atelier guide procedure/garden` from an observation to a cause, a change and a check that it helped.
  - Use `procedure/planning` for a consequential choice, including the choice to leave things alone.
  - Weigh a change to shared tools and guidance across everyone it affects.
  - You can investigate, file items and carry an improvement through to a verified result, with independent review.
- default, planner: 58 given, 58 still given, 0 in a guide named there, 0 worded otherwise or gone
- latest, planner: 89 given, 79 still given, 0 in a guide named there, 10 worded otherwise or gone
  - It replaces the default planner role.*
  - You work out what to build and how, with the human.
  - Planning a mission is a conversation: the human owns the product's direction, and you draw it out of them.
  - You drive: you gather the evidence, develop the alternatives, recommend a path and keep real dissent visible.
  - A lead, a gardener or a product manager plans this way too; planning is a procedure, not a stage.
  - Work through `atelier guide procedure/planning`.
  - Write the plan to `atelier guide standard/plan`, file its items with `atelier new --in <mission>`, and commit.
  - Write in the plan what the human asked for and what you inferred.
  - New evidence can send you back a step at any time, and nothing here is a tracker stage: the records change only when you file an item or write a plan.
  - Then write the plan to `standard/plan`.
