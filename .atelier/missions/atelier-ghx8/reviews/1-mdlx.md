---
schema: atelier.review
schema_version: 3
round: 1
commit: 0f41e6feb4a4d5c2940383f0b7a410d0ca135099
reviewers:
- thread:delegated-task:command%3Amcp%3A9b3b1c50-0cdc-40b6-b4c9-d28f0c596f38%3Adelegate-task%3Ab990cebb-a1db-448b-b0ec-1bca8d26adc8
model: claude-opus-5-5
verdict: changes
created_at: 2026-12-13T07:12:18.606425993Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

I read mission.md, architecture.md, decisions.md, design.md and all eight
items at 0f41e6f, and traced each Outcome sentence and success criterion to
the items that would make it true. I checked the plan's factual references
against the repository and the Kiln checkout:

- Every cited source path exists: `ts/packages/core/src/{lifecycle,actions,orientation,endings,commit,edit}.ts`,
  `ts/packages/workflow/src/{engine,policy}.ts`, `ts/packages/desk/src/act.ts`,
  `ts/scripts/history.ts`, `docs/upgrade.md`, and in Kiln
  `packages/workflow/src/process.ts`, `experiences/drydock/src/workflows.ts`,
  `packages/ade/src/ade-url.ts`, the ships-pipeline mission and TSK-79.
- Commits `5f56d045d`, `4c777431c`, `cf749726e` and Kiln `73a7615` exist.
- The records atelier-lbf7, gz5j, svrd, lg09, k2if, 6tem, kmb9, z7m8 and
  zmho exist.
- decisions.md's "23 record-only merges among 58" holds for first-parent
  merges on `cf749726e^..5f56d045d`: 58 merges, 23 touching only `.atelier/`.
  Counting all merges gives 124 and 37, so the claim depends on first-parent.
- The installed CLI on this host is Rust 0.10.0 (`~/.cargo/bin/atelier`).

The order holds together: u3i8 first, then 19s9 and ygil in parallel, the
human gate at 75lp (labelled needs-human, with a stop path and no way for a
reviewer verdict to stand in), then dz9w, n248, 5l1y and xgqg in series.
The serial delivery chain is slower than it has to be, but the lead may
reshape it, so I raise nothing about it.

I did not verify the "140 of 170 finished items stored `approved`" figure
at `4c777431c`, and I did not run any code: the plan builds nothing yet.

## Finding 1: No criterion or item checks the Outcome's bug, fix and reviewer's reason
Recommendation: fix now

The Outcome's last sentence (mission.md, "## Outcome") promises "The team
can keep a bug, its fix and the reason the reviewer accepted it together in
Git." No success criterion and no item mentions a bug or links a defect to
its fix. The nearest checks are 19s9 ("A fresh clone recovers the review
after a squash") and criterion 3's fresh-clone reconstruction of "review
evidence". Neither requires that the work include a bug, so the mission
could finish without ever showing the bug, the fix and the acceptance
reason held together. Either add this to a criterion and an item (19s9's
delivery trial or xgqg's fresh mission are natural homes), or drop the
sentence from the Outcome.

## Finding 2: The plan does not say what master's tool must do with existing repositories once the new runtime lands
Recommendation: fix now

dz9w builds the runtime with "typed YAML" and "a reversible conversion on
copies". xgqg retires superseded paths and leaves "one supported
implementation of each responsibility". Authority forbids a release, a host
upgrade and a live migration, and leaves "live record conversion" to a
separate decision. Nothing says whether the code merged to `master` must
still run on repositories whose records have not been converted, including
Atelier's own.

`docs/upgrade.md` tells hosts to install 0.13.0 "from a checkout" of master,
because no release tag exists. If the new runtime replaces that CLI and needs
converted records, installing from master stops working for every existing
repository. Nobody would have decided that. It amounts to an adoption
decision, which the Authority section reserves. It also leaves the Outcome's
"Atelier itself uses those public capabilities" unclear: in tests only, or on
Atelier's live repository.

State the boundary in Authority or in xgqg's Scope. One option: what lands
on master reads current records directly. The other: it lands beside the
0.13.0 CLI until a separate adoption decision. Say also which of the two
"Atelier itself uses" means.

## Finding 3: Retiring paths must not rewrite the skill that every host links
Recommendation: defer

This concerns n248 and xgqg. `docs/upgrade.md` says `skills/agent-factory`
and the workflow sections of `AGENTS.md` "reach every host through the
linked skill". Rewriting them waits on hosts installing a newer build
(atelier-zmho). This host still runs Rust 0.10.0. If n248 replaces guidance
with the new public workflow, or xgqg retires superseded paths and edits
those files on master, hosts get the change without a host upgrade. The
mission forbids that. The implementers of n248 and xgqg should keep those
files on the installed tool's commands, or leave the change to atelier-zmho.

## Finding 4: Criterion 3's "Assess the combined result" has no stated bar
Recommendation: defer

This concerns xgqg. Criterion 3 asks an independent agent to reconstruct
intent, assignments, contested decisions, review evidence, omissions,
delivery and remaining work, and to check that account against what
happened. It does not say which mismatches count as failure. xgqg asks for
"a falsifiable acceptance check" for the work itself, not for the
reconstruction. Before the fresh mission starts, xgqg's implementer should
write down what the assessor must recover and which kind of miss (a wrong
reviewer, a lost rationale, unrecorded remaining work) fails the claim.
Otherwise any outcome can be called a pass.
