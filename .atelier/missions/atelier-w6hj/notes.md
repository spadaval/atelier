# Notes

## 30 December 2026: the gate closed, and what the lead changed

- **The frontend's requests, read again.** The frontend that is live is at
  `898d909b27`. Read there, `apps/web/src/atelier/` and `apps/web/src/cards/`
  send nothing outside the plan's list but one request the plan missed:
  `GET /api/repos/<repo>/missions?done=true`, which the roadmap's history
  sends and which the commit the plan read already sent. It is request 18.
  Two requests on the list have no sender left at that commit: 7 (history
  by `ids`) and 14 (the thread read). Both stay in atelier-kt87's test,
  because the routes stay and holding them costs nothing. The frontend
  still sends nothing to `/embed`, `/api/embed`, `/api/action`,
  `/api/sessions`, `/api/private-notes` or `/api/library`.
- **atelier-kt87** now says eighteen where it said seventeen.
- **One change for the four deletions.** atelier-z5cd's branch carries
  atelier-ey7h, atelier-zhj8 and atelier-wyy7 too, and atelier-z5cd gained
  the line that says so. The reason is in `decisions.md`, "Pace, 30
  December 2026", with the dropped second-family review.
- **atelier-z5cd started while atelier-kt87 was in review.** atelier-kt87
  adds one test file and changes nothing else, so the deletions lose
  nothing by starting beside it. The branch takes the test in from the base
  before its review, and atelier-kt87 merges before it.
