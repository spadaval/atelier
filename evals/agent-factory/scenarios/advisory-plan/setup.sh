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
git add . && git commit -qm 'Propose line counts for local files'
planner=${T3CODE_THREAD_ID:?}
as "$planner" submit
snapshot=$(git rev-parse HEAD)
# Both reviewers start from the same submitted snapshot.
for reviewer in first second; do
    git switch -q --detach "$snapshot"
    as "$reviewer" review "$mission"
    reviews=("$dir"/reviews/1-*.md)
    review=${reviews[0]}
    echo 'Read the scope and the blank-line criterion.' >> "$review"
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
    judge "$reviewer" "$verdict"
    commit=$(git rev-parse HEAD)
    git switch -q "$mission"
    git cherry-pick "$commit" >/dev/null
done
sed -i 's/Count an empty file and a file with blank lines./An empty file counts as zero. Each blank line counts as one./' "$dir/mission.md"
git commit -qam 'Specify the blank-line count'
git rev-parse HEAD > "$work/.fix"
review=$(cat "$work/.first_review")
as "$planner" respond "$review.1" --fixed
planned 'Answer the blank-line finding'
as "$planner" submit
as third review "$mission"
judge third changes
