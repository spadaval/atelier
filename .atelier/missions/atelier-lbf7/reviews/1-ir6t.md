---
schema: atelier.review
schema_version: 3
round: 1
commit: e49a5d1e959a6510f32c7bc81b7414b0a332f9f0
reviewers:
- thread:delegated-task:command%3Amcp%3Ad287ca6e-aac7-47e2-9a22-170662f725ce%3Adelegate-task%3A808577d6-ce8b-4530-87b7-9c3c8b1fcac3
model: claude-opus-5-5
verdict: changes
created_at: 2026-12-12T03:54:42.416774836Z
---

## Summary

I read mission.md, decisions.md and the six items at e49a5d1. I checked them against the repository at that commit: the Cargo workspace (three crates), the Desk service's routes in `crates/atelier-desk/src/server.rs`, the six `atelier-component.toml` descriptors, `.atelier/config.toml`'s merge checks, the clients (`desk/`, `t3-extension/`, `pi-extension/`), and the open work `atelier list` shows on master, including the agreed missions atelier-to83 and atelier-osel.

The Outcome follows from the Why, and the criteria can mostly be checked by a test or a demonstration. The six items cover the criteria between them. Two things stop the plan as written from reaching its Outcome cleanly: it says nothing about the work already in flight on the Rust implementation, and two items are ordered ahead of the operations they need.

I could not check what the human asked for on 2026-12-11 beyond what decisions.md records; I found no transcript or brief in the repository. I did not try any of the scratch-experiment figures (457 items, 374 verdicts).

## Finding 1: The plan does not say what happens to the Rust work still in flight, so the parity target moves and known bugs can be lost
Recommendation: fix now

The Scope says "Keep existing tools usable while the replacement develops", and criterion 1 and atelier-9i5w compare the new reader "against the current tool". But the current tool is still changing. On master, atelier-osel (the T3 extension's native pages) is agreed with 11 items approved and one ready, and it removes Desk pages that atelier-9gat must reproduce. atelier-to83's atelier-ql64 is still open and moves five repositories to the branch model, which changes the "real v3 histories" criterion 1 reads. About 45 more open items describe bugs or features in the Rust CLI or Desk, for example atelier-hlvq (merge judges CI on the wrong commit), atelier-jk0s (ID collisions across unmerged branches) and atelier-cpfn (non-UTF-8 file names in merge).

Nothing in the mission or its items says whether these continue in Rust, become requirements or fixtures for the rewrite, or are closed when atelier-k2if retires Rust. If they keep landing in Rust, every comparison in 9i5w, 8ich and 2463 chases a moving baseline. If they are left alone, k2if leaves dozens of items that name deleted code, and the rewrite can silently reintroduce the bugs they record. Both conflict with the Authority's "continuity of intent".

Fix: add a short rule to the Scope or decisions.md. For example: osel and ql64 finish first (or are named as parallel, with 9gat owning the Desk pages osel leaves); from a named point the Rust tool takes only fixes needed to keep it usable; open Rust bug items become fixtures in the item that owns the behaviour; and k2if closes or rewrites whatever is left.

## Finding 2: atelier-svrd and atelier-9gat need operations from atelier-8ich and atelier-2463 but are blocked only by atelier-9i5w
Recommendation: fix now

atelier-8ich's third Done-when line says it supplies "the commands and typed operations needed by the delivery and workflow items". So svrd (the workflow item) depends on 8ich, but its `blocked_by` names only atelier-9i5w. svrd's own Done-when also needs lifecycle operations: "review before seeing author detail" and "mission checkpoints" exercise review and mission state that 8ich builds.

atelier-9gat has to "preserve supported human actions". The Desk's one action today, `POST /api/action` stop (`crates/atelier-desk/src/server.rs:100-125`), writes a drop to a clone, pushes it and re-reads the pull request through `gh`. That is a lifecycle write (8ich) plus forge work (2463). 9gat is blocked only by 9i5w, so as ordered it either waits informally or builds its own write and forge path. The Authority warns against exactly that kind of duplicate.

Fix: add atelier-8ich to svrd's blockers, and to 9gat's either 8ich and 2463 or a stated split. For example, 9gat ports the read views first and the stop action follows 2463. If the lead wants them in parallel on purpose, say so in decisions.md and name who owns the shared operation.

## Finding 3: Retiring the Rust components meets the open human decision atelier-w3cd and the base's cargo merge checks
Recommendation: defer

This concerns atelier-k2if. It deletes `crates/atelier-cli`, `crates/atelier-core` and `crates/atelier-desk`, each with an `atelier-component.toml`, and the root `.atelier/config.toml` runs `cargo fmt -- --check` and `cargo metadata --locked` as merge checks. Whether a branch may drop a component's merge checks by deleting it is the open needs-human item atelier-w3cd. k2if's "Verify the old tool can land this change without weakening checks" makes the change depend on how w3cd is answered. The lead should raise w3cd with the human before k2if starts, as the Authority's "surface consequential tradeoffs while they can still change" asks. k2if may also need to land in two steps: first add the TypeScript checks, then remove the cargo ones.

## Finding 4: Clients and pinned consumers outside Desk and T3 are not named
Recommendation: defer

This concerns atelier-k2if and atelier-8ich. `pi-extension/` runs `atelier status` and sends delegation calls to `handoff-guard` in the shape of Codex's `PreToolUse` event. The Codex and Claude Code session hooks do the same. Only "hooks" in k2if covers these. astromech's CI installs Atelier at a pinned commit (atelier-pv58) and so builds the Rust CLI. Once k2if lands, any pin past it needs a different install step. The Authority rightly forbids touching astromech, but k2if's upgrade instructions should cover a CI that installs from a commit. The plan does not need to change.

## Finding 5: "Consequential decisions" in criterion 2 has no stated test
Recommendation: defer

Criterion 2 ends "Verify the user can see and act on consequential decisions". It does not say which decisions count, so a reviewer cannot tell when it is met. The mission's own lists suggest an answer: plan approval, requests for changes, unresolved objections, needs-human items, and the stop action. atelier-9gat or atelier-8ich should list these and test each one.
