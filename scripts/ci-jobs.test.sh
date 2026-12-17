#!/usr/bin/env bash
# Tests scripts/ci-jobs.sh against scratch repositories. CI's `changes` job
# runs it before trusting the script's answer.
set -euo pipefail

script=$(cd "$(dirname "$0")" && pwd)/ci-jobs.sh
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
failed=0

g() { git -c user.name=ci -c user.email=ci@ci.invalid "$@"; }

# expect <desk> <extension> <evals> <ts> <frontend> <case> <path>...: whether a commit
# touching the paths needs the desk, extension, evals, ts and frontend jobs.
# ts/packages/cli/test/dogfood.test.ts reads these lines and compares each
# with the components' descriptors.
expect() {
  local want="$1 $2 $3 $4 $5" name=$6
  shift 6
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

# check "<desk> <extension> <evals> <ts> <frontend>" <case> <repo> <base>: the script
# answers desk=<desk>, extension=<extension>, evals=<evals>, ts=<ts> and frontend=<frontend>.
check() {
  local got want desk extension evals ts frontend
  read -r desk extension evals ts frontend <<< "$1"
  got=$(cd "$3" && "$script" "$4" HEAD 2>/dev/null | paste -sd' ' -)
  want="desk=$desk extension=$extension evals=$evals ts=$ts frontend=$frontend"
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
expect false false false true false config .atelier/config.toml
expect false false false true false config-and-records .atelier/config.toml .atelier/items/a/item.md
expect false false false false false workflow-policy .atelier/workflow.yaml
expect false true true true true github-workflow .github/workflows/ci.yml
expect false false false false false script scripts/x.sh
expect false false false true false skill skills/agent-factory/SKILL.md skills/agent-factory/evals.json
expect false false true true false markdown-and-code README.md ts/packages/cli/src/main.ts
expect true true false false false desk-app desk/src/pages/Mission.tsx desk/package.json
expect true true false true true desk-api-types desk/src/api/MissionPage.ts
expect true true false false false desk-readme desk/README.md
expect true true false false false desk-fixtures desk/e2e/fixtures.ts
expect true true true true false ts-and-desk ts/packages/cli/src/main.ts desk/src/App.tsx
expect false true false false false t3-extension t3-extension/custom.js t3-extension/install.py t3-extension/README.md
expect true true false true true t3-extension-and-desk-api t3-extension/custom.js desk/src/api/MissionPage.ts
expect false true true true true ci-jobs-script scripts/ci-jobs.sh
expect false false false true false ci-jobs-test scripts/ci-jobs.test.sh
expect false false false false false other-workflow .github/workflows/v-release.yml
expect false true false false false t3-extension-release-script scripts/t3-extension-release.sh
expect false true false false false t3-extension-release-test scripts/t3-extension-release.test.sh
expect false true false false false t3-extension-test t3-extension/test-extension.mjs
expect false false false false true t3-frontend t3-frontend/scripts/build.mjs t3-frontend/upstream.lock
expect false false false true true frontend-descriptor t3-frontend/atelier-component.toml
expect false true false false true extension-home t3-extension/src/home/ProjectHome.tsx
expect false true false false true extension-mission t3-extension/src/mission/MissionPage.tsx
expect false true false false true extension-thread t3-extension/src/thread/model.ts
expect false false true true true ts-package-manifest ts/packages/cli/package.json
expect false true true true true ts-manifest ts/package.json
expect false true true true true ts-bun-version ts/.bun-version
expect false true true true true ts-desk ts/packages/desk/src/server.ts
expect false true true true false ts-core ts/packages/core/src/view.ts
expect false true true true true ts-lockfile ts/bun.lock
expect false false true true false ts-cli ts/packages/cli/src/main.ts
expect false true true true false ts-build ts/scripts/build.ts
expect false false true true false ts-install ts/scripts/install.ts
expect false false true true false ts-readme ts/README.md
expect false false true true false ts-parity-record ts/parity/fixture-baseline.json
expect false false false true false pi-extension pi-extension/test.mjs
expect false false true true false ts-descriptor ts/atelier-component.toml
expect true true false true false desk-descriptor desk/atelier-component.toml
expect false false true false false eval-scenario evals/agent-factory/scenarios/x/setup.sh evals/agent-factory/README.md
expect false false false true false skill-reference skills/agent-factory/roles/implementer.md

# Moving a file out of ts/ changes ts/.
repo="$scratch/rename"
g init -q "$repo"
mkdir -p "$repo/ts/a" "$repo/docs"
echo fixture > "$repo/ts/a/f.md"
g -C "$repo" add -A
g -C "$repo" commit -qm base
g -C "$repo" mv ts/a/f.md docs/f.md
g -C "$repo" commit -qm move
check "false false true true false" rename-out-of-ts "$repo" HEAD^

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
check "false false false true false" new-descriptors "$repo" HEAD^

check "true true true true true" empty-base "$repo" ""
check "true true true true true" zero-base "$repo" 0000000000000000000000000000000000000000
check "true true true true true" missing-base "$repo" 1234567890abcdef1234567890abcdef12345678

exit "$failed"
