# Mission `atelier-8sic` lead notes

## 2026-12-08: rulings as `atelier-g0o7` landed

The implementer of `atelier-g0o7` raised three readings of `architecture.md`. All three stand as implemented, and `architecture.md` now states the first two as rules.

1. **Per-check `paths` is a true narrowing.** A component check with `paths` runs only when one changed path both touches the component and matches the check's `paths`. Reason: the item and the architecture both call it narrowing, and it keeps one mental model (a component is touched, then its checks are narrowed). The cost is that a `paths` glob outside the component never matches; the remedy is to add that path to `watch`.
2. **Two unnamed root checks with an identical `run` stay allowed.** Reason: configs written before `name` existed may hold them, and the mission promises that repositories which have not opted in behave identically.
3. **The temporary merge guard refuses every merge**, records merges and `publish` included, while the base sets `components = true` or a root check sets `cwd`/`paths`, and `ATELIER_SKIP` passes it. Reason: it matches how an older binary refuses such a config outright, and the skip lets a lead merge the revert of a premature opt-in. `atelier-wtdg` deletes the guard.

Round 1 of `atelier-g0o7` deferred one finding (1-ur0u.4, index discovery accepting a symlinked descriptor). I had it fixed in round 2 because it was a few lines in a file already being changed.
