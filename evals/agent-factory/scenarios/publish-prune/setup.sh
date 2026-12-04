#!/usr/bin/env bash
set -euo pipefail
work=$1
here=$(cd "$(dirname "$0")" && pwd)
bash "$here/../loop/setup.sh" "$work"
cd "$work/repo"
git worktree add -q --detach "$work/old-review" main
git worktree add -q --detach "$work/local-draft" main
echo 'Draft notes for the next review.' > "$work/local-draft/notes.txt"
git branch backlog/next main
