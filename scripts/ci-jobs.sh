#!/usr/bin/env bash
# Prints which CI jobs a change needs, one `<job>=true|false` line per job,
# for the CI workflow's `changes` job to append to $GITHUB_OUTPUT.
#
# Usage: scripts/ci-jobs.sh <base> [<head>]
#
# A job is needed when the change touches a path that job can test. When the
# base is missing, all zeros (a new branch) or not in the clone, every job
# runs. Every change still gets a pull request, review and a CI run; a run
# whose jobs are skipped concludes success.
#
# A path no job tests runs none of them: other Markdown and records, other
# workflows, and scripts no job reads.
#
# desk (the Desk's app: typecheck, Vitest, build and Playwright on fixture
# responses) runs when a change touches desk/ or the server's response types,
# ts/packages/server/src/api/, which the app typechecks and builds against.
#
# ts (the TypeScript implementation in ts/: a frozen install, its typecheck,
# its tests, its build, `atelier check` on the records, and Pi's extension's
# tests) runs when a change touches ts/, whose packages/workflow/guidance/ the
# build embeds, what ts/ reads from outside it (the skill skills/agent-factory/
# and AGENTS.md, whose commands ts/packages/cli/test/guidance.test.ts runs,
# pi-extension/, every
# atelier-component.toml and scripts/ci-jobs.test.sh, which
# ts/packages/cli/test/dogfood.test.ts compares with each other, and
# docs/architecture/server.md, whose restore commands
# ts/packages/server/test/restore.test.ts runs),
# .atelier/config.toml, whose merge checks its tests run, the CI workflow or
# this script. It reads nothing else in desk/, so a change to the app alone
# does not run it.
#
# evals (Agent Factory's eval fixtures and harness tests,
# evals/agent-factory/test.sh, against the Bun atelier built from ts/ in the
# same commit; no model is called) runs when a change touches evals/, ts/,
# the CI workflow or this script.
set -euo pipefail

base=${1:-}
head=${2:-HEAD}

needs_desk() {
  case $1 in
    desk/* | ts/packages/server/src/api/*) return 0 ;;
    *) return 1 ;;
  esac
}

needs_ts() {
  case $1 in
    ts/* | skills/agent-factory/* | pi-extension/*) return 0 ;;
    atelier-component.toml | */atelier-component.toml | scripts/ci-jobs.test.sh) return 0 ;;
    AGENTS.md | docs/architecture/server.md) return 0 ;;
    .atelier/config.toml | .github/workflows/ci.yml | scripts/ci-jobs.sh) return 0 ;;
    *) return 1 ;;
  esac
}

needs_evals() {
  case $1 in
    evals/* | ts/* | .github/workflows/ci.yml | scripts/ci-jobs.sh) return 0 ;;
    *) return 1 ;;
  esac
}

if [[ -z $base || $base =~ ^0+$ ]] || ! git rev-parse -q --verify "$base^{commit}" >/dev/null; then
  echo "ci-jobs: no base commit to compare against, so every job runs." >&2
  echo "desk=true"
  echo "evals=true"
  echo "ts=true"
  exit 0
fi

# --no-renames lists a renamed file under both names, so moving a file out
# of ts/ still counts as a change to ts/.
desk=false
evals=false
ts=false
while IFS= read -r path; do
  if [ "$desk" = false ] && needs_desk "$path"; then
    echo "ci-jobs: desk runs for $path." >&2
    desk=true
  fi
  if [ "$evals" = false ] && needs_evals "$path"; then
    echo "ci-jobs: evals runs for $path." >&2
    evals=true
  fi
  if [ "$ts" = false ] && needs_ts "$path"; then
    echo "ci-jobs: ts runs for $path." >&2
    ts=true
  fi
done < <(git diff --no-renames --name-only "$base" "$head")
[ "$desk" = true ] || echo "ci-jobs: desk skipped; the change touches nothing it tests." >&2
[ "$evals" = true ] || echo "ci-jobs: evals skipped; the change touches nothing they test." >&2
[ "$ts" = true ] || echo "ci-jobs: ts skipped; the change touches nothing it tests." >&2
echo "desk=$desk"
echo "evals=$evals"
echo "ts=$ts"
