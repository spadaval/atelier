# Mission `atelier-8sic` Decisions (DACI)

Settled during the 2026-12-08 `/shape` pass (`atelier-components` fulcrum board, cross-model review with Claude Fable 5.2 and GPT 6.2 Astra, and human gate in thread `8ffe54c6-1487-4e27-9df7-31590b225c83`).

## Fork 1: Component descriptor format and placement
- **Options considered:** (A) Pure directory-walked Markdown files (`REVIEW.md` / `THREAT_MODEL.md`), (B) Central `.atelier/components/<name>/` folders, (C) In-tree single TOML/YAML/JSON file at each component root (`atelier-component.toml`) + linked Markdown docs beside it.
- **Decision:** **In-tree `atelier-component.toml` at each component root**, with ordinary Markdown docs (`REVIEW.md`, `THREAT_MODEL.md`, etc.) referenced by relative path beside it.
- **Rationale:** Ownership moves automatically with `git mv`, agents editing a directory find its rules immediately, TOML matches `.atelier/config.toml` with zero new parser dependency, and keeping prose in separate Markdown files avoids bloated frontmatter.

## Fork 2: Old-binary safety for in-tree merge checks
- **Options considered:** (A) Move checks in-tree with no `.atelier/config.toml` change, (B) Keep all `[[merge_check]]` in `.atelier/config.toml`, (C) Put component checks in `atelier-component.toml` AND require an explicit `components = true` opt-in key in `.atelier/config.toml`.
- **Decision:** **`components = true` opt-in in `.atelier/config.toml`** (default `false`), allowing both component-local `[[merge_check]]` in `atelier-component.toml` and root/global `[[merge_check]]` in `.atelier/config.toml`.
- **Rationale:** Older binaries deserialize `.atelier/config.toml` with `#[serde(deny_unknown_fields)]`, so `components = true` guarantees an un-updated host or pinned CI binary fails loudly instead of silently ignoring in-tree component checks. Repos that don't opt in keep 100% unchanged behavior.

## Fork 3: Check selection mechanism & cross-cutting inputs
- **Options considered:** (A) Shell `HEAD^` idiom + reserved skipped exit code, (B) Native `git diff` path matching (component directory + optional `watch` globs + optional `paths` on root checks), (C) Full component dependency graph (`depends_on`) driving build-graph check propagation.
- **Decision:** **Native `git diff --no-renames` path matching** (implicit component dir + optional `watch` globs, fail-closed on diff error) with component-level optional `setup` commands and qualified check identities (`<component>:<name>`).
- **Rationale:** Avoids duplicating Bazel/Turbo dependency graphs while solving cross-cutting files (`Cargo.lock`, `desk/src/api/*`), setup ordering (`npm ci` before test commands), skipping `MergedCheckout` creation when zero checks apply, truthful ran/skipped reporting, and `atelier affected` reuse in CI.

## Fork 4: Review rigor (brief guidance vs. mechanical per-component gates)
- **Options considered:** (A) Brief-injected standards/threat models/lifecycle guidance only, (B) Brief guidance + fast-path sensitive-area audit trail, (C) Hard mechanical per-component gates (`reviewers = 2`, banning `--trivial`/`conditional`).
- **Decision:** **Brief-injected standards, threat models, and lifecycle guidance only** (plus non-blocking `post_approval` visibility when post-approval edits enter a component not touched at `review.commit`). Zero mechanical per-component gates.
- **Rationale:** Calibrating what reviewers look for—both stricter threat models and relaxing scrutiny on internal/experimental areas—delivers the real value without rebuilding low-precision gates or a multi-reviewer item state machine.

## Fork 5: Component caching vs. build caching
- **Options considered:** (A) No caching, (B) Untracked `.git/` JSON component index cache keyed by commit tree OID, (C) Committed JSON index, (D) Persistent/warm build-output cache across merge checkouts.
- **Decision:** **Untracked `.git/` JSON component index cache keyed by tree OID**; **explicit no-go on build/compile caching**.
- **Rationale:** A tiny tree-OID-keyed JSON file in the Git common dir speeds up diff-to-component matching with zero merge conflicts and zero staleness, while keeping Atelier completely out of build-system caching.

## Fork 6: Item & mission attribution
- **Options considered:** (A) Diff-derived attribution only (`show`, `log --component`, `affected`), (B) Optional declared `components: [...]` frontmatter on `item.md` / `mission.md` + diff-derived actuals.
- **Decision:** **Diff-derived only for now.**
- **Rationale:** Most merged items span multiple top-level areas (59%–87%) and existing labels track themes; diff derivation delivers history, review, and check scoping with zero record schema changes and remains cleanly extensible later.
