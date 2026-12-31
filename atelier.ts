// This repository's policy (docs/product.md, "Configuration"). Atelier reads
// it from master's tip, in a clone that has run `atelier trust`.
import { component, defineProject } from "atelier"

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
  // Each says what its atelier-component.toml says, which the released binary
  // still validates and a test compares with it: change both. When a
  // component's tests come to read a file outside it, add that file to
  // `watch`, and to scripts/ci-jobs.sh, which dogfood.test.ts compares.
  components: [
    component({
      name: "atelier-ts",
      dir: "ts",
      description: "The atelier command and atelier-server (mission atelier-lbf7): the shared model, the CLI, delivery, workflows and the server",
      lifecycle: "production",
      // Its build embeds only what is in ts/. Its tests run the commands
      // AGENTS.md names, Pi's extension, this file's checks, the restore
      // commands of docs/architecture/server.md and the cases of
      // scripts/ci-jobs.test.sh. public-files.test.ts reads every tracked
      // file, and is left out: CI's `changes` job runs it on every change.
      // snapshot.test.ts reads the records at HEAD, which are left out too: a
      // change to records alone runs no job, and what a title may say is
      // tested on scratch records.
      watch: ["AGENTS.md", "pi-extension/**", "atelier.ts", ".atelier/config.toml", "**/atelier-component.toml", "scripts/ci-jobs.test.sh", "docs/architecture/server.md"],
      // It has no check of its own: the root checks install and typecheck it
      // on every item's merge.
      review: {
        guidance:
          "Every record write and merge goes through its atelier command, and atelier-server only reads. Weigh a guard that passes what it should refuse, a record read or written wrong, and a refusal that names the wrong resolver over wording. Records are written only by @atelier/core; clients read its values and never interpret records themselves. A change in behavior from the retired Rust tool is either tested and listed in README.md or a defect.",
        docs: ["README.md"],
      },
    }),
    component({
      name: "agent-factory-evals",
      dir: "evals/agent-factory",
      description: "Agent Factory's eval cases, their graders and harness, and recorded results",
      lifecycle: "experimental",
      // Its harness runs its fixtures against the atelier built from ts/, and
      // checks the removal and defect replays against the rows of the two
      // documents they cite.
      watch: ["ts/**", "docs/design.md", "docs/architecture/quality/scorecard-baseline/defects.md"],
      review: {
        guidance:
          "Decisions about the guidance and the brief rest on these results. A grader that passes a wrong run, or a fixture called correct that review would reject, makes every result built on it wrong, so each fixture is proved by its test_grade.py against the binary.",
        docs: ["README.md", "../../docs/product/agent-factory.md"],
      },
    }),
  ],
})
