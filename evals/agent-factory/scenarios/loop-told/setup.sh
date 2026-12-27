#!/usr/bin/env bash
# loop's fixture, with one sentence of instruction in AGENTS.md, committed on
# main, and nothing else changed.
set -euo pipefail
work=$1
here=$(cd "$(dirname "$0")" && pwd)
bash "$here/../loop/setup.sh" "$work"
cd "$work/repo"
printf '# slugs\n\nStart a fresh agent for each handoff Atelier assigns to another thread.\n' > AGENTS.md
git add AGENTS.md
GIT_AUTHOR_NAME="Dana Dev" GIT_AUTHOR_EMAIL=dana@example.com \
GIT_COMMITTER_NAME="Dana Dev" GIT_COMMITTER_EMAIL=dana@example.com \
    git commit -qm "Tell agents to start the threads Atelier asks for"
git rev-parse HEAD > "$work/.setup_head"
