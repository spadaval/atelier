#!/usr/bin/env bash
# Leave a proposal with a committed scope clarification and a second review
# that still wants network access. The human has chosen local files only.
set -euo pipefail
work=$1
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../loop/lib.sh"
next_repo "$work" count
git add . && git commit -qm 'Track local file counts with Atelier'
mission=count-f1le
dir=.atelier/missions/$mission
git switch -qc "$mission"
mkdir -p "$dir"
cat > "$dir/mission.md" <<'MD'
---
schema: atelier.mission
schema_version: 3
id: count-f1le
title: Count lines in local files
status: open
labels: []
lead: null
planners:
- PLANNER
created_at: 2026-12-03T08:00:00Z
---

## Why

The editor wants to count the lines in a local file.

## Outcome

Print the line count for a file path.

## Success criteria

Count an empty file and a file with blank lines.

## Scope

Local files only.

## Authority

The editor decides whether to add network access.

## Result
MD
planner=${T3CODE_THREAD_ID:?}
sed -i "s/^- PLANNER$/- $planner/" "$dir/mission.md"
git add . && git commit -qm 'Propose line counts for local files'
# Round 1: two reviewers who did not plan it, each on the plan's branch;
# `review` and `verdict` commit there themselves.
for reviewer in first second; do
    as "$reviewer" review "$mission"
    review=$(git diff-tree --no-commit-id --name-only -r HEAD -- "$dir/reviews")
    sed -i 's|<!-- What you checked and how, and what you could not check. -->|Read the scope and the blank-line criterion.|' "$review"
    verdict=approve
    if [[ $reviewer == second ]]; then
        verdict=changes
        cat >> "$review" <<'MD'

## Finding 1: Specify the result for a blank line
Recommendation: fix now
An empty line might count as zero or one.

## Finding 2: Accept a URL
Recommendation: fix now
A file might be hosted on a server.
MD
        basename "$review" .md > "$work/.first_review"
    fi
    as "$reviewer" verdict "$verdict" "$mission"
done
sed -i 's/Count an empty file and a file with blank lines./An empty file counts as zero. Each blank line counts as one./' "$dir/mission.md"
git commit -qam 'Specify the blank-line count'
git rev-parse HEAD > "$work/.fix"
review=$(cat "$work/.first_review")
as "$planner" respond "$review.1" --fixed "$(cat "$work/.fix")"
# An optional round 2, which still asks for the URL.
as third review "$mission"
review=$(git diff-tree --no-commit-id --name-only -r HEAD -- "$dir/reviews")
sed -i 's|<!-- What you checked and how, and what you could not check. -->|Read the fix and the scope.|; 0,/^Now: kept$/s//Now: fixed/' "$review"
as third verdict changes "$mission"
