#!/usr/bin/env bash
# Runs the agent-factory evals' own tests, which start no agent and call no
# model: harness/test_run.py, and each scenario's test_grade.py, which runs
# its setup.sh and walks the binary through passing and failing paths.
# CI's evals job runs this only when evals/ or CI config changes.
#
# Usage: evals/agent-factory/test.sh [<atelier binary> [<scenario>...]]
# The binary defaults to the Bun build, ts/dist/atelier; build it first with
# `bun install --frozen-lockfile && bun run build` in ts/. Naming scenarios
# runs only their fixtures, without the harness tests.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
bin=${1:-$here/../../ts/dist/atelier}
shift $(( $# > 0 ? 1 : 0 ))
only=("$@")
for name in "${only[@]}"; do
    [ -d "$here/scenarios/$name" ] || { echo "No scenario named $name in $here/scenarios." >&2; exit 2; }
done
[ -x "$bin" ] || { echo "No atelier binary at $bin: build it with bun run build in ts/." >&2; exit 2; }
export EVAL_ATELIER=$(realpath "$bin") ATELIER_NO_UPDATE_CHECK=1
unset ATELIER_SKIP T3CODE_THREAD_ID CLAUDE_CODE_SESSION_ID CODEX_SESSION_ID CODEX_THREAD_ID

failed=()
if [ ${#only[@]} -eq 0 ]; then
    echo "== item updates on a started branch"
    bash "$here/harness/test_item_updates.sh" || failed+=(item-updates)
    echo "== harness"
    (cd "$here/harness" && python3 -m unittest test_run test_confine) || failed+=(harness)
fi
for dir in "$here"/scenarios/*/; do
    name=$(basename "$dir")
    if [ ${#only[@]} -gt 0 ] && [[ " ${only[*]} " != *" $name "* ]]; then continue; fi
    echo "== $name"
    if [ ! -f "$dir/test_grade.py" ]; then
        echo "$name has no test_grade.py; every scenario's grader needs fixtures." >&2
        failed+=("$name")
        continue
    fi
    (cd "$dir" && python3 -m unittest) || failed+=("$name")
done
if [ ${#failed[@]} -gt 0 ]; then
    echo "Failed: ${failed[*]}" >&2
    exit 1
fi
if [ ${#only[@]} -gt 0 ]; then echo "The fixtures of ${only[*]} pass."; else echo "All eval fixtures and harness tests pass."; fi
