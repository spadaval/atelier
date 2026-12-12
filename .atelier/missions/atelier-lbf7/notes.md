# Lead notes

## 2026-12-12, after atelier-8ich

- Plan authorization is a human go-ahead recorded apart from agent review. The Rust rule let two agent verdicts and a merge stand for it. The mission says the human authorizes commitments and agent approval cannot confer human authority. The human can reverse this before cutover.
- `lead` does not check the go-ahead itself. A mission becomes agreed only by merging its branch, so atelier-2463 enforces `authorizePlan` at that merge. One gate is easier to reason about than two.
- atelier-8ich took five review rounds. Rounds 3 to 5 were submitted without a lead ruling, against the round cap. Each round's findings were distinct defects fixed with a regression test, and round 5 confirmed the last, so I let the result stand. The cause was scope: the item carried every lifecycle operation in one change. Later items are briefed to submit narrower slices, and the operations 8ich left are split into atelier-gz5j.
- atelier-gz5j blocks atelier-9gat and atelier-k2if, because the Desk's stop action and the cutover both need drops and the lead's override.
- Round-1 plan reviewers can read each other's committed review file on the mission branch. atelier-svrd's review-before-author-detail procedure should account for it.
