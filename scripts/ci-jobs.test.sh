#!/usr/bin/env bash
# Tests scripts/ci-jobs.sh against scratch repositories. CI's `changes` job
# runs it before trusting the script's answer.
set -euo pipefail

script=$(cd "$(dirname "$0")" && pwd)/ci-jobs.sh
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
failed=0

g() { git -c user.name=ci -c user.email=ci@ci.invalid "$@"; }

# expect <evals> <ts> <case> <path>...: whether a commit touching the paths
# needs the evals and ts jobs.
# ts/packages/cli/test/dogfood.test.ts reads these lines and compares each
# with the components' descriptors.
expect() {
  local want="$1 $2" name=$3
  shift 3
  local repo="$scratch/$name"
  g init -q "$repo"
  mkdir -p "$repo/docs/strategies"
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

# check "<evals> <ts>" <case> <repo> <base>: the script answers evals=<evals>
# and ts=<ts>.
check() {
  local got want evals ts
  read -r evals ts <<< "$1"
  got=$(cd "$3" && "$script" "$4" HEAD 2>/dev/null | paste -sd' ' -)
  want="evals=$evals ts=$ts"
  if [ "$got" = "$want" ]; then
    echo "ok   $2"
  else
    echo "FAIL $2: want $want, got ${got:-nothing}"
    failed=1
  fi
}

expect false false markdown-at-root README.md
expect false false markdown-in-docs docs/adr/0001-x.md docs/strategies/y.md
expect false true server-document docs/architecture/server.md
expect false true agent-instructions AGENTS.md
expect false false item-markdown .atelier/items/a/item.md .atelier/items/a/reviews/01.md
expect false false item-artifacts .atelier/items/a/artifacts/shot.png .atelier/items/a/artifacts/.gitattributes
expect false false mission-markdown .atelier/missions/m/mission.md .atelier/missions/m/reviews/01.md
expect false false mission-artifacts .atelier/missions/m/artifacts/shot.png .atelier/missions/m/data.toml
expect false false markdown-and-records CONTEXT.md .atelier/items/a/item.md
expect false true project atelier.ts
expect false true config .atelier/config.toml
expect false true config-and-records .atelier/config.toml .atelier/items/a/item.md
expect false false workflow-policy .atelier/workflow.yaml
expect true true github-workflow .github/workflows/ci.yml
expect false false script scripts/x.sh
expect true true markdown-and-code README.md ts/packages/cli/src/main.ts
expect true true server-api-types ts/packages/server/src/api/MissionPage.ts
expect true true ts-server-api-index ts/packages/server/src/api.ts
expect true true ts-service ts/service/install.sh ts/service/atelier-server.service
expect true true ci-jobs-script scripts/ci-jobs.sh
expect false true ci-jobs-test scripts/ci-jobs.test.sh
expect false false other-workflow .github/workflows/v-release.yml
expect true true ts-package-manifest ts/packages/cli/package.json
expect true true ts-manifest ts/package.json
expect true true ts-bun-version ts/.bun-version
expect true true ts-server ts/packages/server/src/server.ts
expect true true ts-core ts/packages/core/src/view.ts
expect true true ts-lockfile ts/bun.lock
expect true true ts-cli ts/packages/cli/src/main.ts
expect true true ts-build ts/scripts/build.ts
expect true true ts-install ts/scripts/install.ts
expect true true ts-readme ts/README.md
expect true true ts-guidance ts/packages/workflow/guidance/default/roles/gardener.md ts/packages/workflow/guidance/latest/procedures/review.md
expect true true ts-parity-record ts/parity/fixture-baseline.json
expect false true pi-extension pi-extension/test.mjs
expect true true ts-descriptor ts/atelier-component.toml
expect true true evals-descriptor evals/agent-factory/atelier-component.toml
expect true false eval-scenario evals/agent-factory/scenarios/x/setup.sh evals/agent-factory/README.md

# Moving a file out of ts/ changes ts/.
repo="$scratch/rename"
g init -q "$repo"
mkdir -p "$repo/ts/a" "$repo/docs"
echo fixture > "$repo/ts/a/f.md"
g -C "$repo" add -A
g -C "$repo" commit -qm base
g -C "$repo" mv ts/a/f.md docs/f.md
g -C "$repo" commit -qm move
check "true true" rename-out-of-ts "$repo" HEAD^

# A descriptor added anywhere, at the root included, runs ts, whose tests read every one.
repo="$scratch/new-descriptor"
g init -q "$repo"
echo base > "$repo/README.md"
g -C "$repo" add -A
g -C "$repo" commit -qm base
echo 'schema_version = 3' > "$repo/atelier-component.toml"
mkdir -p "$repo/tools/x"
echo 'schema_version = 3' > "$repo/tools/x/atelier-component.toml"
g -C "$repo" add -A
g -C "$repo" commit -qm descriptors
check "false true" new-descriptors "$repo" HEAD^

check "true true" empty-base "$repo" ""
check "true true" zero-base "$repo" 0000000000000000000000000000000000000000
check "true true" missing-base "$repo" 1234567890abcdef1234567890abcdef12345678

exit "$failed"
