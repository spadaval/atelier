---
schema: atelier.item
schema_version: 3
id: atelier-oz72
title: Enable components = true in atelier/.atelier/config.toml after host and CI binary rollout
status: dropped
mission: null
labels: []
priority: medium
blocked_by:
- atelier-8zsg
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:19:29.257385876Z
---

## Goal

After mission `atelier-8sic` closes and the updated `atelier` binary is installed on the home and work hosts (and pinned CI revisions such as `astromech` are upgraded), enable `components = true` in `atelier/.atelier/config.toml` so `atelier` runs its dogfooded in-tree `atelier-component.toml` descriptors live on `master`.

What mission `atelier-8sic` learned for this step (its Result has the full upgrade order, and `CHANGELOG.md` `[0.11.0]` "Updating a host" is the reference):

- **Delete both root `[[merge_check]]` entries in the commit that sets `components = true`.** Each crate's descriptor already runs the same two commands (`cargo fmt -- --check` and `cargo metadata --locked`), narrowed to the paths that can break them, so the root copies would rerun them on every merge. The one thing they cover that the descriptors do not is a new crate added without a descriptor; CI's `rust` job still catches that. To keep the guard at merge time instead, keep the root entries with `paths = ["crates/**/*.rs", "**/Cargo.toml", "Cargo.lock", "rust-toolchain.toml"]` and drop the per-crate copies.
- **Change `AGENTS.md` in the same commit:** the sentence that `merge` "runs the merge checks in `config.toml`" and the bullet that says this repository has not set `components = true`.
- **After the flip, a `README.md` or `docs/` change runs no merge check** and makes no merged checkout, where today it runs both root checks.
- **Changing `.atelier/config.toml` needs fresh CI and runs every check**, so the flip is an ordinary item with a review.
- A branch may drop a component's checks by deleting, moving or renaming it; the merge and the brief say so (atelier-w3cd, `docs/design.md`).

## Done when

- [ ] Updated `atelier` binary from `atelier-8sic` (or its closing release) is installed on home and work hosts, and `atelier-desk` / pinned CI binaries reading `atelier` are upgraded so no older binary refuses `components = true`.
- [ ] `components = true` is added to `.atelier/config.toml` in `atelier` (and any redundant root `[[merge_check]]` migrated if superseded by component descriptors), verified with `atelier check`, `atelier affected`, and a live item merge.

## Scope

In: `.atelier/config.toml` (and host rollout verification).
Out: Replacing `scripts/ci-jobs.sh` in `.github/workflows/ci.yml` unless explicitly decided separately.

## After the cutover (2026-12-12)

Facts for whoever decides this; nothing here is decided. The Rust crates and their descriptors left with atelier-zsqd (the last commit with `crates/` is 694df136d), and atelier-nuag removed the two Cargo root checks. The root `[[merge_check]]` entries are now `cd ts && test -f bun.lock && bun install --frozen-lockfile` and `cd ts && bun install --frozen-lockfile && bun run typecheck`. The four descriptors left (`ts/`, `desk/`, `t3-extension/`, `evals/agent-factory/`) carry no merge checks, so the advice above to delete both root checks in the flip commit no longer holds: doing that now would leave this repository with no merge check at all. The Bun tool selects component checks the same way (`ts/packages/delivery/src/components.ts`).

## No longer waits on a person (2026-12-24, atelier-6bt0)

Setting `components = true` is one line that a revert undoes. Whoever takes this keeps both root checks, as the section above explains, and turns it on once the Rust binary on the work host no longer reads this repository, or finds that it reads the key.

## Report

Dropped: Declaring a component in atelier.ts is what turns components on since atelier-sff0, so there is no components key to enable (decisions.md of atelier-a7yt, 3).
