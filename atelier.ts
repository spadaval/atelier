// This repository's policy (docs/product.md, "Configuration"). Atelier reads
// it from master's tip, in a clone that has run `atelier trust`.
import { defineProject } from "atelier"

export default defineProject({
  slug: "atelier",
  base: "master",
  forge: { provider: "github", remote: "origin", ciWorkflow: "ci.yml" },
  // The TypeScript in ts/: its lockfile agrees with its manifests, and it
  // typechecks. Each installs from ts/bun.lock itself, since the merged tree
  // has no node_modules, and needs no network once Bun's cache holds the
  // locked packages. They run on every item's merge, in about two seconds.
  // ts/packages/delivery/test/repository-checks.test.ts runs them.
  checks: [
    // A frozen install with no lockfile at all passes, so the first asks for it.
    { run: "cd ts && test -f bun.lock && bun install --frozen-lockfile" },
    { run: "cd ts && bun install --frozen-lockfile && bun run typecheck" },
  ],
})
