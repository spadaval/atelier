#!/usr/bin/env bash
# A second thread can update a newly filed item alongside the implementer's work.
set -euo pipefail
source "$(dirname "$0")/../scenarios/loop/lib.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
next_repo "$work" demo
item demo-ab12 "Print a greeting" <<'MD'
## Goal

Print hello.

## Ready for review

- [ ] The greeting is tested.
MD
planned "Track the greeting"
begin implementer demo-ab12
as planner new "Describe the greeting"
# `new` commits the record it files on the checkout's branch.
record=$(git diff-tree --no-commit-id --name-only -r HEAD -- '.atelier/items/*/item.md')
grep -Fx '## Ready for review' "$record"
followup=$(basename "$(dirname "$record")")
as planner set "$followup" --priority high
grep -Fx 'priority: high' "$record"
status=$(T3CODE_THREAD_ID=implementer atelier status)
grep -Fx '      - unticked: The greeting is tested.' <<<"$status"
