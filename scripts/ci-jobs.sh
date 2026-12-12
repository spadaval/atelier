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
# rust (the workspace's lints, build and tests, and `atelier check` on the
# records) reads everything except .atelier/items, missions and runtime (the
# records and their artifacts), Markdown outside crates/, the Desk's app
# desk/, the T3 Code extension t3-extension/, the evals in evals/, the
# TypeScript replacement ts/ and Pi's extension pi-extension/, which no Rust
# reads but for their component descriptors.
# It does read every atelier-component.toml, wherever it is:
# crates/atelier-cli/tests/dogfood_components.rs compares each with this
# script.
# It does read desk/src/api/, the app's types generated from atelier-desk's,
# which a test there compares.
#
# desk (the Desk's app: typecheck, Vitest, build and Playwright on fixture
# responses) runs when a change touches desk/, and only then: it builds no
# Rust, and a change to atelier-desk's types reaches it as a change to
# desk/src/api/.
#
# extension (the T3 Code extension's tests in t3-extension/, against an
# atelier-desk and its app built from the same commit, and the test of its
# release script) runs when a change touches t3-extension/,
# scripts/t3-extension-release*, desk/, crates/atelier-desk/, the workspace's
# Cargo.toml, Cargo.lock or rust-toolchain.toml, the CI workflow or this
# script. Not for crates/atelier-core alone: the fields the extension reads
# are defined in atelier-desk, and the rust job tests the core. The tests
# also run against the TypeScript Desk service, ts/packages/desk, so the
# job runs too for it, for ts/packages/core, whose views that service
# serves as they are, for ts/scripts/build.ts, which builds it, and for
# ts/package.json, ts/bun.lock and ts/.bun-version.
#
# ts (the TypeScript replacement in ts/, mission atelier-lbf7: a frozen
# install, its typecheck, its tests, its build, and Pi's extension's tests)
# runs when a change touches ts/, what ts/ reads from outside it (the skill
# skills/agent-factory/ its build embeds, the Desk's API types desk/src/api/
# and desk/src/served.ts, the fields only its Desk service sends,
# pi-extension/), what its parity test compares it with (the Rust atelier
# built from crates/, the workspace's Cargo.toml, Cargo.lock and
# rust-toolchain.toml), .atelier/config.toml, whose merge checks its tests
# run, the CI workflow or this script.
#
# evals (Agent Factory's eval fixtures and harness tests,
# evals/agent-factory/test.sh, against an atelier built from the same
# commit; no model is called) runs only when a change touches evals/, the CI
# workflow or this script.
set -euo pipefail

base=${1:-}
head=${2:-HEAD}

needs_extension() {
  case $1 in
    t3-extension/* | scripts/t3-extension-release* | desk/* | crates/atelier-desk/* | Cargo.toml | Cargo.lock | rust-toolchain.toml | .github/workflows/ci.yml | scripts/ci-jobs.sh) return 0 ;;
    ts/packages/desk/* | ts/packages/core/* | ts/scripts/build.ts | ts/package.json | ts/bun.lock | ts/.bun-version) return 0 ;;
    *) return 1 ;;
  esac
}

needs_ts() {
  case $1 in
    ts/* | skills/agent-factory/* | desk/src/api/* | desk/src/served.ts | pi-extension/*) return 0 ;;
    crates/* | Cargo.toml | Cargo.lock | rust-toolchain.toml) return 0 ;;
    .atelier/config.toml | .github/workflows/ci.yml | scripts/ci-jobs.sh) return 0 ;;
    *) return 1 ;;
  esac
}

needs_evals() {
  case $1 in
    evals/* | .github/workflows/ci.yml | scripts/ci-jobs.sh) return 0 ;;
    *) return 1 ;;
  esac
}

needs_rust() {
  case $1 in
    desk/src/api/* | atelier-component.toml | */atelier-component.toml) return 0 ;;
    .atelier/items/* | .atelier/missions/* | .atelier/runtime/* | desk/* | t3-extension/* | evals/* | ts/* | pi-extension/*) return 1 ;;
    crates/*) return 0 ;;
    *.md) return 1 ;;
    *) return 0 ;;
  esac
}

if [[ -z $base || $base =~ ^0+$ ]] || ! git rev-parse -q --verify "$base^{commit}" >/dev/null; then
  echo "ci-jobs: no base commit to compare against, so every job runs." >&2
  echo "rust=true"
  echo "desk=true"
  echo "extension=true"
  echo "evals=true"
  echo "ts=true"
  exit 0
fi

# --no-renames lists a renamed file under both names, so moving a fixture
# out of crates/ still counts as a change to crates/.
rust=false
desk=false
extension=false
evals=false
ts=false
while IFS= read -r path; do
  if [ "$rust" = false ] && needs_rust "$path"; then
    echo "ci-jobs: rust runs for $path." >&2
    rust=true
  fi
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
done < <(git diff --no-renames --name-only "$base" "$head")
[ "$rust" = true ] || echo "ci-jobs: rust skipped; the change touches nothing it tests." >&2
[ "$desk" = true ] || echo "ci-jobs: desk skipped; the change touches nothing in desk/." >&2
[ "$extension" = true ] || echo "ci-jobs: extension skipped; the change touches nothing it tests." >&2
[ "$evals" = true ] || echo "ci-jobs: evals skipped; the change touches nothing they test." >&2
[ "$ts" = true ] || echo "ci-jobs: ts skipped; the change touches nothing it tests." >&2
echo "rust=$rust"
echo "desk=$desk"
echo "extension=$extension"
echo "evals=$evals"
echo "ts=$ts"
