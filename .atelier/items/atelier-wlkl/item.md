---
schema: atelier.item
schema_version: 3
id: atelier-wlkl
title: Reconcile the backlog's Rust-era items against the Bun tool
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-zsqd
implementers:
- thread:delegated-task:command%3Amcp%3A17f15309-f232-46d5-b344-eaf49b03b1c6%3Adelegate-task%3Ac119c7ee-d990-4d18-91c4-696ba754fa58
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:37.044731866Z
---

## Goal

The backlog says what is still true after the cutover: no open item asks for work in removed Rust code without saying what it means for the Bun tool.

## Done when

- [x] Each open item that names `crates/`, Cargo or a Rust-only behaviour is updated to the Bun tool, kept with a note, or dropped only where the Bun tool is shown to have done it or made it obsolete, as decisions.md describes. Human decisions and needs-human labels are kept.
- [x] atelier-w3cd's open decision on component policy and atelier-pv58's pin are kept, with the facts the cutover changed added.
- [x] The Report lists every item touched and what was done to it.

## Scope

Records only, on backlog branches. No code.

## Report

The record changes are on `backlog/rust-era-reconcile` (commits 27f193e66 and 6bfdd72c1), since `drop` refuses another item's change on this item's branch and Scope puts them on a backlog branch. That branch lands with `atelier publish` or `atelier merge`, by the lead. Every claim below was checked against the code under `ts/` at 4c777431c.

Found by searching every open, draft and ready item for `crates/`, Cargo, Rust, `.rs` paths and the old crate names: 43 matched. Left alone as the lead asked: atelier-k2if, atelier-zmho, atelier-z7m8, atelier-kmb9. Not Rust-specific, so untouched: atelier-zc0o, atelier-yy4j, atelier-f2ii (they name only `desk/src` or a generic binary). atelier-wlkl is this item.

### Dropped (10), each with its reason in the item

- atelier-cpfn: done; `Git.changedPaths` (`ts/packages/core/src/git.ts`) escapes names that are not UTF-8, and tests in `delivery/test/merge.test.ts` and `core/test/reader.test.ts` cover it.
- atelier-fgsm: obsolete; `ts/packages/desk` imports only `desk/src/api/`, not `desk/src/lib/goAhead.ts`, and `scripts/ci-jobs.sh` sends `desk/src/api/` to the ts job.
- atelier-gl2y: obsolete; Bun `publish` removes its own checkout by its ownership record (`finalRead`, `delivery/src/publish.ts`), not by location.
- atelier-hlvq: done; `countsFor` (`delivery/src/forge.ts`) counts only a run on the head or on an ancestor that differs from it only in records, with a test.
- atelier-jahm: obsolete; Bun `merge` prints neither wrong line. It also does not say the mission is now agreed.
- atelier-3sym, atelier-tuln: obsolete; Bun `atelier log` (`history`, `core/src/rulings.ts`) has no walker and no per-item merge lines.
- atelier-itqc: obsolete; Bun `log` has no per-record action lines, and the Bun garden procedure counts with `atelier patterns`.
- atelier-lkf5: obsolete; a Bun plan review reads the plan at its branch's committed tip (`openPlanReview`, `core/src/lifecycle.ts`).
- atelier-p8bu: obsolete; Bun `submit` refuses mission and backlog branches, and a later plan round needs no skip.

### Reworded to the Bun paths (23); the problem still exists there

atelier-9f1j (`submit` still tells the implementer to hand off the review task), atelier-h7e9 (`missions()` count skips proposed items, `loose()` keeps them), atelier-lmwb (the Desk's `planChanges` restates core's rule), atelier-nc7t, atelier-qnjx (two of its three listed differences are gone; descriptors are now four), atelier-10d6, atelier-3zh2, atelier-52g7, atelier-b0lx, atelier-bbia, atelier-f3ax (the Bun Desk now writes an agreed mission's stop on `backlog/drop-<id>`, so the docs must say that; current line numbers listed), atelier-hj6b (route served from core history; Activity tab and merge sizes left), atelier-ic22, atelier-in1t, atelier-jz8q, atelier-m2v1, atelier-plr9, atelier-sorp, atelier-tybt, atelier-vv54, atelier-xiiw, atelier-ql64, atelier-1sqp (whether the kit documents describe the Rust or the Bun tool waits on atelier-k2if).

### Narrowed to what is left (3)

- atelier-jr1b, retitled: the `proposal` field and both readers have landed; left is `startNote`'s empty "cannot start until" and its test.
- atelier-5asm, retitled: cases 2 and 3 cannot happen in Bun; case 1 is kept, to be checked by a test first.
- atelier-4gdy: retargeted from 0.11.0 to the Bun tool, which keeps both rules in code. Where it refuses an empty root check is not checked.

### Needs-human items: facts added, nothing decided (6)

- atelier-w3cd: the Bun tool keeps the shipped rule (`merging` and `gone`, `delivery/src/components.ts`), with the same notices. This repository has components off and no descriptor merge checks. The decision stays open.
- atelier-pv58: a pin after 694df136d has no `crates/` for `cargo install`. A Rust pin must be from `3066eb0ba` to 694df136d; a later pin needs a Bun install step. The pin decision stays open.
- atelier-oz72: the advice to delete both root checks when components go on is now wrong. No descriptor carries a merge check, so deleting them would leave none.
- atelier-7w9s, atelier-en75, atelier-j86z: the Rust source is at 694df136d. Correction to the brief: the cutover kit is still on `master` in `scripts/cutover/`, but it builds the Rust tool and its README says to run it from 694df136d. en75 also notes that `master` now builds the Bun CLI 0.13.0, not 0.12.0.

### Left open without a full check (listed in the items)

atelier-nc7t (whether the other refusals still fire), atelier-5asm case 1, atelier-m2v1 (whether a broken branch record stops the read before `drop` runs), and atelier-4gdy (where the empty-check refusal fires).

### Not filed

I found no behaviour defect in the Bun tool. Some comments under `ts/packages/desk/src/` still cite `crates/atelier-desk/...` paths as their origin. That is harmless history, so I filed nothing.
