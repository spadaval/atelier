---
schema: atelier.item
schema_version: 3
id: atelier-w3cd
title: Decide whether a branch may drop a component's merge checks by deleting, moving or renaming it
status: done
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-09T02:57:42.034902640Z
---

## Goal

A human decides whether a work branch should be able to stop a component's merge checks from running on its own merge. Today it can, in three ways, and the shaping brief for mission `atelier-8sic` said it could not.

The brief (`.atelier/missions/atelier-8sic/shaping-brief.md`, direction 1) promised: "`merge` reads component descriptors from `base_tip` (plus newly added components on the branch) so work branches cannot weaken or delete existing checks." What shipped in 0.11.0 holds that promise only for an edit in place: when the merged tree keeps a component under the same name in the same directory, the base tip's descriptor decides its checks. A branch that deletes the descriptor, moves the component to another directory, or renames it in place runs the branch's descriptor's checks or none. A reviewer of `atelier-8zsg` showed it in a scratch repository: renaming a component replaced a failing base check with a passing one, and the merge went through.

Why it shipped this way:

- The agreed plan already had it for deletes and moves (`architecture.md` section 4: skip a removed base descriptor's checks "since its directory/cwd may be gone"). The base's descriptor names a directory and commands that may not exist in the merged tree, so running it can fail for no fault of the change.
- The lead extended it to a rename in place while landing `atelier-wtdg` (`notes.md`), because keeping the base's copy under the old name and the branch's under the new one refused honest renames as two components in one directory.
- The drop is never silent. `atelier status`, `atelier merge` and the merge commit message say "the merged tree no longer holds component `<name>` at <descriptor>", `atelier affected` prints a `Not run:` line, and the review brief's policy-edit notice shows the descriptor edit to the reviewer. The reviewer is the control, which matches the mission's choice of guidance over mechanical gates.

What it costs: a reviewer who misses the notice approves a change whose own checks were removed by that change. A root `[[merge_check]]` in `.atelier/config.toml` has no such gap, since the base tip's `config.toml` always decides.

The options, for the human:

1. **Keep it as shipped.** Trusted agents, a visible notice and a reviewer. Nothing to do but close this item.
2. **Refuse the merge** when a base component with merge checks is gone from the merged tree, unless `ATELIER_SKIP` names it. This turns the notice into a gate the lead can pass with a recorded reason. It is small: `Selection.gone` already lists these components.
3. **Run the base's checks anyway** for a renamed or moved component, from its new directory. This needs a way to tell a move from a delete plus an unrelated add, which the name-and-directory identity rule was written to avoid.

The lead of `atelier-8sic` recommends option 1 for repositories like this one and would take option 2 if any repository's components carry checks that guard against the agents themselves.

## Done when

- [ ] A human has chosen one of the options above, or another, and the choice is recorded in `docs/design.md`'s Decisions table.
- [ ] If the choice changes behaviour, an item is filed for it; if not, `docs/product.md`'s three-case paragraph is confirmed to say what was chosen.

## Scope

In: the decision, its row in `docs/design.md`, and a follow-up item if one is needed.
Out: implementing a changed rule, which the follow-up item would hold.

## After the cutover (2026-12-12)

Facts for whoever decides this; the decision stays open. The Bun tool keeps the rule as shipped: `merging` in `ts/packages/delivery/src/components.ts` runs the base tip's descriptor for a component kept by name and directory, and a base component the merged tree no longer holds by name is `gone`, its checks not run; `merge`, its commit message and `affected` say so (`ts/packages/delivery/src/merge.ts`, `ts/packages/cli/src/components.ts`), and the review brief still flags an edit to a descriptor or its review documents. This repository has `components` off, its four descriptors carry no merge checks, and its two root checks are Bun commands in `.atelier/config.toml`, so today the gap guards nothing here. The Rust code the text above cites left with `crates/` (last at 694df136d).

## Report

Kept as shipped, option 1: a branch may drop a component's checks, and the merge, its commit and the review brief say which did not run. Recorded in docs/design.md's Decisions by atelier-6bt0. No follow-up is needed.
