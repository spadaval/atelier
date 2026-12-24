# Historical Architecture Experiments (`ts/trials/`)

> **Experiment archive — not the supported runtime.**
>
> Everything under `ts/trials/` is a historical prototype built during mission
> `atelier-ghx8` to compare fixed vs. programmable workflows and inform Sumeet's
> architecture decision at `atelier-75lp` (see
> [`.atelier/missions/atelier-ghx8/decisions.md`](../../.atelier/missions/atelier-ghx8/decisions.md)).
>
> For the **supported, editable workflow examples** built on the shipped
> `@atelier/workflows` package and real `atelier eval` CLI, see
> [`../examples/README.md`](../examples/README.md).

## Preserved Experiments

- [`u3i8/`](u3i8/comparison.md) — paired trial comparing a fixed engineering
  lifecycle against a programmable workflow prototype.
- [`19s9/`](19s9/comparison.md) — rewrite replay and grouped delivery trial
  against the paired trial engines (`engines/fixed.ts`, `engines/programmable.ts`).
- [`ygil/`](ygil/comparison.md) — six-profession prototype and simulated
  attention inbox using the custom trial CLI (`cli/main.ts`). Its write-up only:
  the code went with the plan go-ahead it exercised (atelier-6bt0).
- [`ewfq/`](ewfq/README.md) — in-memory API iteration testing separate
  `workflows`, `updates` write-check tables, and `operations` registries. On 14
  December 2026 (`atelier-75lp`), Sumeet chose the core typed workflow model and
  `atelier eval`, deferring the operations layer and omitting the generic
  mutation policy table.

The other trials remain intact so the recorded comparisons and measurements in
`decisions.md` and `notes.md` stay reproducible.
