#!/usr/bin/env bash
# Tests scripts/ci-jobs.sh against scratch repositories. CI's `changes` job
# runs it before trusting the script's answer.
set -euo pipefail

script=$(cd "$(dirname "$0")" && pwd)/ci-jobs.sh
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
failed=0

g() { git -c user.name=ci -c user.email=ci@ci.invalid "$@"; }

# expect <rust> <desk> <extension> <evals> <ts> <case> <path>...: whether a
# commit touching the paths needs the rust, desk, extension, evals and ts
# jobs.
expect() {
  local want="$1 $2 $3 $4 $5" name=$6
  shift 6
  local repo="$scratch/$name"
  g init -q "$repo"
  mkdir -p "$repo/crates/a/tests/fixtures" "$repo/docs/strategies"
  echo base > "$repo/crates/a/tests/fixtures/old.md"
  echo base > "$repo/README.md"
  g -C "$repo" add -A
  g -C "$repo" commit -qm base
  for path in "$@"; do
    mkdir -p "$repo/$(dirname "$path")"
    echo change >> "$repo/$path"
  done
  g -C "$repo" add -A
  g -C "$repo" commit -qm change
  check "$want" "$name" "$repo" HEAD^
}

# check "<rust> <desk> <extension> <evals> <ts>" <case> <repo> <base>: the
# script answers rust=<rust>, desk=<desk>, extension=<extension>,
# evals=<evals> and ts=<ts>.
check() {
  local got want rust desk extension evals ts
  read -r rust desk extension evals ts <<< "$1"
  got=$(cd "$3" && "$script" "$4" HEAD 2>/dev/null | paste -sd' ')
  want="rust=$rust desk=$desk extension=$extension evals=$evals ts=$ts"
  if [ "$got" = "$want" ]; then
    echo "ok   $2"
  else
    echo "FAIL $2: want $want, got ${got:-nothing}"
    failed=1
  fi
}

expect false false false false false markdown-at-root README.md
expect false false false false false markdown-in-docs docs/adr/0001-x.md docs/strategies/y.md
expect false false false false false item-markdown .atelier/items/a/item.md .atelier/items/a/reviews/01.md
expect false false false false false item-artifacts .atelier/items/a/artifacts/shot.png .atelier/items/a/artifacts/.gitattributes
expect false false false false false mission-markdown .atelier/missions/m/mission.md .atelier/missions/m/reviews/01.md
expect false false false false false mission-artifacts .atelier/missions/m/artifacts/shot.png .atelier/missions/m/data.toml
expect false false false false false markdown-and-records CONTEXT.md .atelier/items/a/item.md
expect true false false false true config .atelier/config.toml
expect true false false false true config-and-records .atelier/config.toml .atelier/items/a/item.md
expect true false false false true markdown-under-crates crates/a/tests/fixtures/new.md
expect true false false false true rust-source crates/a/src/lib.rs
expect true false true false true lockfile Cargo.lock
expect true false false false false workflow-policy .atelier/workflow.yaml
expect true false true true true github-workflow .github/workflows/ci.yml
expect true false false false false script scripts/x.sh
expect true false false false true skill skills/agent-factory/SKILL.md skills/agent-factory/evals.json
expect true false true false true markdown-and-code README.md Cargo.toml
expect false true true false false desk-app desk/src/pages/Mission.tsx desk/package.json
expect true true true false true desk-api-types desk/src/api/MissionPage.ts
expect false true true false true desk-served-types desk/src/served.ts
expect false true true false false desk-readme desk/README.md
expect false true true false false desk-fixtures desk/e2e/fixtures.ts
expect true true true false true rust-and-desk crates/a/src/lib.rs desk/src/App.tsx
expect true false true false true toolchain rust-toolchain.toml
expect false false true false false t3-extension t3-extension/custom.js t3-extension/install.py t3-extension/README.md
expect true true true false true t3-extension-and-desk-api t3-extension/custom.js desk/src/api/MissionPage.ts
expect true false true false true desk-server crates/atelier-desk/src/api.rs
expect true false false false true core-alone crates/atelier-core/src/repo.rs
expect true false false false true nested-cargo-toml crates/a/Cargo.toml
expect true false true false true workspace-cargo-toml Cargo.toml
expect true false true true true ci-jobs-script scripts/ci-jobs.sh
expect true false false false false ci-jobs-test scripts/ci-jobs.test.sh
expect true false false false false other-workflow .github/workflows/v-release.yml
expect true false true false false t3-extension-release-script scripts/t3-extension-release.sh
expect true false true false false t3-extension-release-test scripts/t3-extension-release.test.sh
expect false false true false false t3-extension-test t3-extension/test-extension.mjs
expect true false false false true cli crates/atelier-cli/src/main.rs
expect false false true false true ts-desk ts/packages/desk/src/server.ts
expect false false true false true ts-core ts/packages/core/src/view.ts
expect false false true false true ts-lockfile ts/bun.lock
expect false false false false true ts-cli ts/packages/cli/src/main.ts
expect false false true false true ts-build ts/scripts/build.ts
expect false false false false true ts-install ts/scripts/install.ts
expect false false false false true ts-readme ts/README.md
expect false false false false true pi-extension pi-extension/test.mjs
expect true false false false true ts-descriptor ts/atelier-component.toml
expect true true true false false desk-descriptor desk/atelier-component.toml
expect false false false true false eval-scenario evals/agent-factory/scenarios/x/setup.sh evals/agent-factory/README.md
expect false false false false true skill-reference skills/agent-factory/roles/implementer.md

# Moving a fixture out of crates/ changes crates/.
repo="$scratch/rename"
g init -q "$repo"
mkdir -p "$repo/crates/a" "$repo/docs"
echo fixture > "$repo/crates/a/f.md"
g -C "$repo" add -A
g -C "$repo" commit -qm base
g -C "$repo" mv crates/a/f.md docs/f.md
g -C "$repo" commit -qm move
check "true false false false true" rename-out-of-crates "$repo" HEAD^

check "true true true true true" empty-base "$repo" ""
check "true true true true true" zero-base "$repo" 0000000000000000000000000000000000000000
check "true true true true true" missing-base "$repo" 1234567890abcdef1234567890abcdef12345678

exit "$failed"
