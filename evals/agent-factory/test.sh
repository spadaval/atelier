#!/usr/bin/env bash
# Runs the agent-factory evals' own tests, which start no agent and call no
# model: harness/test_run.py, harness/test_handoffs.py, and each scenario's test_grade.py, which runs
# its setup.sh and walks the binary through passing and failing paths.
# CI's evals jobs each run one part of it, for the changes scripts/ci-jobs.sh
# names.
#
# Usage: evals/agent-factory/test.sh [<atelier binary> [<scenario>... | --part <k>/<n>]]
# The binary defaults to the Bun build, ts/dist/atelier; build it first with
# `bun install --frozen-lockfile && bun run build` in ts/. Naming scenarios
# runs only their fixtures, without the harness tests. --part 2/4 runs the
# second of four parts: every fourth scenario directory, starting from the
# second. The harness tests are in part 1. A new scenario falls into a part
# by its place in the listing, so the parts together always run everything.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
bin=${1:-$here/../../ts/dist/atelier}
shift $(( $# > 0 ? 1 : 0 ))
part=1 parts=1
if [ "${1:-}" = --part ]; then
    if [ $# -ne 2 ] || ! [[ $2 =~ ^([1-9][0-9]?)/([1-9][0-9]?)$ ]] || (( BASH_REMATCH[1] > BASH_REMATCH[2] )); then
        echo "--part takes <k>/<n> alone, with k from 1 to n, such as --part 2/4." >&2
        exit 2
    fi
    part=${BASH_REMATCH[1]} parts=${BASH_REMATCH[2]}
    shift 2
fi
only=("$@")
for name in "${only[@]}"; do
    [ -d "$here/scenarios/$name" ] || { echo "No scenario named $name in $here/scenarios." >&2; exit 2; }
done
[ -x "$bin" ] || { echo "No atelier binary at $bin: build it with bun run build in ts/." >&2; exit 2; }
export EVAL_ATELIER=$(realpath "$bin") ATELIER_NO_UPDATE_CHECK=1
unset ATELIER_SKIP T3CODE_THREAD_ID CLAUDE_CODE_SESSION_ID CODEX_SESSION_ID CODEX_THREAD_ID

failed=()
if [ ${#only[@]} -eq 0 ] && [ "$part" -eq 1 ]; then
    echo "== item updates on a started branch"
    bash "$here/harness/test_item_updates.sh" || failed+=(item-updates)
    echo "== harness"
    (cd "$here/harness" && python3 -m unittest test_run test_confine test_handoffs) || failed+=(harness)
fi
place=0
for dir in "$here"/scenarios/*/; do
    name=$(basename "$dir")
    place=$((place + 1))
    if (( (place - part) % parts != 0 )); then continue; fi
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
if [ ${#only[@]} -gt 0 ]; then echo "The fixtures of ${only[*]} pass."; elif [ "$parts" -gt 1 ]; then echo "Part $part of $parts of the eval tests passes."; else echo "All eval fixtures and harness tests pass."; fi
