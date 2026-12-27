# Documentation Map

- [Product specification](product.md): what Atelier is for, its words, the
  lifecycle of an item and a mission, the commands, the records, review,
  merge, hooks and the scorecard.
- [Design record](design.md): how the tool is built, what was tried and
  removed, and the decisions that govern it. It replaced the ADRs.
- The Desk, the human's tool: its [product intent](product/desk.md) and
  [its API](architecture/desk.md).
- [atelier-server](architecture/server.md): the server behind the Desk and T3
  Code's frontend, its configuration, running it as a service, and moving a
  host from `atelier-desk`.
- [Agent Factory](../skills/agent-factory/SKILL.md): how agents decide, by
  role. `atelier guide` serves it from `ts/packages/workflow/guidance/`, and the
  installed skill sends agents there. Its beliefs and authoring rules live in
  [the Agent Factory constitution](product/agent-factory.md).
- [Agent Factory's evals](../evals/agent-factory/README.md): the scenarios
  that judge the skill, and their recorded results.
- [Upgrade notes](upgrade.md): moving a host from the Rust tool to the Bun
  build and back, the known limits, and what was rehearsed and what was not.
- [Differences from the Rust tool](rust-differences.md): every behaviour the
  Bun build changed on purpose.
- [Engineering standards](architecture/quality/standards.md).
- [The scorecard baseline, November 2026](architecture/quality/scorecard-baseline-2026-11.md):
  the scorecard measured before the redesign, with its method and data. It
  is history and describes the old tool.

A mission's own documents are in its directory under `.atelier/missions/`.
