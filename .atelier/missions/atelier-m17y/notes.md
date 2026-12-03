# Mission `atelier-m17y` Lead Notes

## 2026-12-03 — Leadership Claim & Plan-Review Deferred Findings

- Claimed leadership of `atelier-m17y` on `backlog/lead-atelier-m17y`.
- **Plan review `2-ewrj.md` Finding 7 (deferred):** Updated `Done when` on `atelier-t7ry` and `atelier-7mw8` to require running local `./evals/agent-factory/test.sh` against the built binary, matching `atelier-ds10` and `atelier-8y7q`, because CI's `evals` job only runs when `evals/` or CI workflow files change.
- **Plan review `2-ewrj.md` Finding 8 (deferred):** Noted for sequencing, the closing rollout item, and `## Result`: on this host, `~/.claude/skills/agent-factory` and `~/.agents/skills/agent-factory` symlink directly to `/home/supadava/projects/atelier/skills/agent-factory` on `master`. Merging `atelier-7mw8` (and pulling `master`) therefore publishes the updated skill here immediately while the installed binary remains `0.8.0`. Expect skill/binary divergence on this host between `atelier-7mw8`'s merge and the post-mission binary install, and record `atelier-7mw8`'s merge as the skill-publication step in the host rollout order.
