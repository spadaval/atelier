# Mission `atelier-m17y` Lead Notes

## 2026-12-03 — Leadership Claim & Plan-Review Deferred Findings

- Claimed leadership of `atelier-m17y` on `backlog/lead-atelier-m17y`.
- **Plan review `2-ewrj.md` Finding 7 (deferred):** Updated `Done when` on `atelier-t7ry` and `atelier-7mw8` to require running local `./evals/agent-factory/test.sh` against the built binary, matching `atelier-ds10` and `atelier-8y7q`, because CI's `evals` job only runs when `evals/` or CI workflow files change.
- **Plan review `2-ewrj.md` Finding 8 (deferred):** Noted for sequencing, the closing rollout item, and `## Result`: on this host, `~/.claude/skills/agent-factory` and `~/.agents/skills/agent-factory` symlink directly to `/home/supadava/projects/atelier/skills/agent-factory` on `master`. Merging `atelier-7mw8` (and pulling `master`) therefore publishes the updated skill here immediately while the installed binary remains `0.8.0`. Expect skill/binary divergence on this host between `atelier-7mw8`'s merge and the post-mission binary install, and record `atelier-7mw8`'s merge as the skill-publication step in the host rollout order.

## 2026-12-03 — Mission Close & End-to-End Verification

- All 6 planned delivery items (`atelier-ds10`, `atelier-8y7q`, `atelier-t7ry`, `atelier-nct8`, `atelier-7mw8`, `atelier-ck4r`) and the closing `0.9.0` version-bump / `CHANGELOG.md` rollout item (`atelier-j3sx`) merged cleanly (9 rounds across 7 items, 1.3 rounds/item, 0 new findings in later rounds).
- Independent read-only end-to-end verification at `05fcbd6dea094ea6ce7cabad2a704a6fd27f14aa` passed all Rust (509 passed), Desk (63 unit + 138 Playwright), T3 extension (7 suites + 14 release-script cases), and offline eval (590 passed, 4 skipped, 0 failed) suites, and flagged that `~/.cargo/bin/atelier` was externally rebuilt at 20:39 ahead of the installed Desk (`405282844`, which returns HTTP 500 on `verdict: conditional`). Recorded in `mission.md` `## Result` for immediate human action before any conditional verdict lands.
