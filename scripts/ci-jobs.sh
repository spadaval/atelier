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
# A path no job tests runs none of them: Markdown and records, other
# workflows, and scripts no job reads.
#
# desk (the Desk's app: typecheck, Vitest, build and Playwright on fixture
# responses) runs when a change touches desk/, and only then: a change to
# the Desk service's response types reaches it as a change to desk/src/api/.
#
# extension (the T3 Code extension's tests in t3-extension/, against the Bun
# Desk service and the Desk's app built from the same commit, and the test of
# its release script) runs when a change touches
# t3-extension/, scripts/t3-extension-release*, desk/, the Desk service
# ts/packages/desk, ts/packages/core, whose views that service serves as
# they are, ts/scripts/build.ts, which builds it, ts/package.json,
# ts/bun.lock and ts/.bun-version, the CI workflow or this script.
#
# frontend builds the pinned T3 web app with the Desk API types and the
# extension's home, mission and thread views. It also installs ts/ for the
# type checker and tests Desk browser permissions.
#
# ts (the TypeScript implementation in ts/: a frozen install, its typecheck,
# its tests, its build, `atelier check` on the records, and Pi's extension's
# tests) runs when a change touches ts/, what ts/ reads from outside it (the
# skill skills/agent-factory/ its build embeds, the Desk's API types
# desk/src/api/, which its Desk service owns, pi-extension/, every
# atelier-component.toml and scripts/ci-jobs.test.sh, which
# ts/packages/cli/test/dogfood.test.ts compares with each other),
# .atelier/config.toml, whose merge checks its tests run, the CI workflow or
# this script.
#
# evals (Agent Factory's eval fixtures and harness tests,
# evals/agent-factory/test.sh, against the Bun atelier built from ts/ in the
# same commit; no model is called) runs when a change touches evals/, ts/,
# the CI workflow or this script.
set -euo pipefail

base=${1:-}
head=${2:-HEAD}

needs_extension() {
  case $1 in
    t3-extension/* | scripts/t3-extension-release* | desk/* | .github/workflows/ci.yml | scripts/ci-jobs.sh) return 0 ;;
    ts/packages/desk/* | ts/packages/core/* | ts/scripts/build.ts | ts/package.json | ts/bun.lock | ts/.bun-version) return 0 ;;
    *) return 1 ;;
  esac
}

needs_frontend() {
  case $1 in
    t3-frontend/* | desk/src/api/* | t3-extension/src/home/* | t3-extension/src/mission/* | t3-extension/src/thread/*) return 0 ;;
    ts/packages/desk/* | ts/packages/*/package.json | ts/package.json | ts/bun.lock | ts/.bun-version) return 0 ;;
    .github/workflows/ci.yml | scripts/ci-jobs.sh) return 0 ;;
    *) return 1 ;;
  esac
}

needs_ts() {
  case $1 in
    ts/* | skills/agent-factory/* | desk/src/api/* | pi-extension/*) return 0 ;;
    atelier-component.toml | */atelier-component.toml | scripts/ci-jobs.test.sh) return 0 ;;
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
  echo "extension=true"
  echo "evals=true"
  echo "ts=true"
  echo "frontend=true"
  exit 0
fi

# --no-renames lists a renamed file under both names, so moving a file out
# of ts/ still counts as a change to ts/.
desk=false
extension=false
evals=false
ts=false
frontend=false
while IFS= read -r path; do
  if [ "$desk" = false ] && [[ $path == desk/* ]]; then
    echo "ci-jobs: desk runs for $path." >&2
    desk=true
  fi
  if [ "$extension" = false ] && needs_extension "$path"; then
    echo "ci-jobs: extension runs for $path." >&2
    extension=true
  fi
  if [ "$evals" = false ] && needs_evals "$path"; then
    echo "ci-jobs: evals runs for $path." >&2
    evals=true
  fi
  if [ "$ts" = false ] && needs_ts "$path"; then
    echo "ci-jobs: ts runs for $path." >&2
    ts=true
  fi
  if [ "$frontend" = false ] && needs_frontend "$path"; then
    echo "ci-jobs: frontend runs for $path." >&2
    frontend=true
  fi
done < <(git diff --no-renames --name-only "$base" "$head")
[ "$desk" = true ] || echo "ci-jobs: desk skipped; the change touches nothing in desk/." >&2
[ "$extension" = true ] || echo "ci-jobs: extension skipped; the change touches nothing it tests." >&2
[ "$evals" = true ] || echo "ci-jobs: evals skipped; the change touches nothing they test." >&2
[ "$ts" = true ] || echo "ci-jobs: ts skipped; the change touches nothing it tests." >&2
[ "$frontend" = true ] || echo "ci-jobs: frontend skipped; the change touches nothing it tests." >&2
echo "desk=$desk"
echo "extension=$extension"
echo "evals=$evals"
echo "ts=$ts"
echo "frontend=$frontend"
