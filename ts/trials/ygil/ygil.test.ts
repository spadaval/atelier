// Automated tests for trial `atelier-ygil`:
// - External strict `tsc --noEmit` typechecks (positive + negative) against public SDK imports only
// - ADE deep-link codec round-trips
// - Routing error vs missing capability contrast
// - End-to-end verification of all 6 projects (programmable vs fixed, changed rules,
//   refused/stale actions, Drydock linked asset vs project-defined ship, grouped delivery)
//   and the full Attention trial (real Atelier Desk + compiled CLI + disposable Kiln ADE
//   + Git-only agent recovery without ADE).
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { Fixture } from "../../packages/core/test/fixture.ts"
import { CompiledTrialCli } from "../runner/cli-harness.ts"
import { TrialRepo } from "../runner/git-fixture.ts"
import { typecheckExternalFixture } from "../runner/typecheck.ts"
import { readFileAt } from "../runtime/git.ts"
import { itemYamlPath, serializeYaml } from "../runtime/records.ts"
import { recoverPlanAuthorizationFromClone } from "./inbox.ts"
import {
  SANITIZED_LANCE_BLUEPRINT_V1,
  SANITIZED_LANCE_BLUEPRINT_V2,
  SANITIZED_MAKER_KIT_V1,
  SANITIZED_MAKER_KIT_V2,
  SANITIZED_MAKER_KIT_V3,
  SANITIZED_SIM_CHECKER_V1,
  buildAdeDeepLink,
  buildSimCheckerResult,
  parseAdeUrl,
} from "./kiln-ade.ts"
import { formatYgilReport, runAllExternalTypechecks, runYgilTrial } from "./run.ts"

const readExample = (rel: string) => readFileSync(join(import.meta.dir, "examples", rel), "utf8")

describe("external fixture typechecking for all six projects", () => {
  test(
    "all 20 consuming examples typecheck cleanly outside the source tree against public imports only",
    () => {
      const outcomes = runAllExternalTypechecks()
      expect(outcomes).toHaveLength(20)
      for (const tc of outcomes) {
        expect(tc.ok, `${tc.fixtureName} failed typecheck:\n${tc.diagnostics}`).toBe(true)
      }
    },
    30_000,
  )

  test("negative external typechecks reject private imports and malformed decision/project definitions", () => {
    const badPrivateImport = typecheckExternalFixture({
      name: "neg-private-runtime-import",
      files: {
        "atelier.ts": `import { loadPolicy } from "../runtime/loader.ts"\nexport default loadPolicy\n`,
      },
    })
    expect(badPrivateImport.ok).toBe(false)

    const badDecisionMissingDecideBy = typecheckExternalFixture({
      name: "neg-decision-missing-decideBy",
      files: {
        "atelier.ts": `import { decision } from "@atelier/workflow"
export default decision({
  kind: "translation",
  subject: () => ({ rev: "1" }),
  revision: (s) => s.rev,
})
`,
      },
    })
    expect(badDecisionMissingDecideBy.ok).toBe(false)

    const badGithubCheckArg = typecheckExternalFixture({
      name: "neg-github-check-bad-paths",
      files: {
        "atelier.ts": `import { engineering } from "@atelier/engineering"
import { requireCheck } from "@atelier/github"
export default engineering({
  mergeRules: { add: [requireCheck("ts", { paths: "ts/**" })] },
})
`,
      },
    })
    expect(badGithubCheckArg.ok).toBe(false)
  })
})

describe("disposable Kiln ADE URL codec", () => {
  test("round-trips Kiln ADE deep links matching packages/ade/src/ade-url.ts", () => {
    const url = buildAdeDeepLink("http://127.0.0.1:4173", {
      experience: "drydock",
      perspective: "stage",
      target: "lance",
      stageMode: "review",
      part: "cooling-loop",
      flag: "FLG-lance-cooling",
      proposal: "ship-16ee553c9ffd10de",
    })
    expect(url).toBe(
      "http://127.0.0.1:4173/drydock/stage?target=lance&mode=review&part=cooling-loop&flag=FLG-lance-cooling&proposal=ship-16ee553c9ffd10de",
    )
    const parsed = parseAdeUrl(url)
    expect(parsed).toEqual({
      experience: "drydock",
      perspective: "stage",
      target: "lance",
      stageMode: "review",
      part: "cooling-loop",
      flag: "FLG-lance-cooling",
      proposal: "ship-16ee553c9ffd10de",
    })
  })
})

describe("round-1 finding regressions (freshness, maker-kit audit, film takes, independent plan recovery)", () => {
  let cli: CompiledTrialCli

  beforeAll(() => {
    cli = CompiledTrialCli.build()
  })

  afterAll(() => {
    cli.dispose()
  })

  function cliJson<T = Record<string, unknown>>(
    repoDir: string,
    args: readonly string[],
    actor = "agent:test",
  ): { readonly code: number; readonly json: T } {
    const res = cli.exec<T>(repoDir, args, { actor, json: true })
    if (!res.json) {
      throw new Error(`Expected JSON output for ${args.join(" ")}, got code=${res.code} stdout=${res.stdout} stderr=${res.stderr}`)
    }
    return { code: res.code, json: res.json }
  }

  test("Finding 1: linked decisions see accepted-base edits cross-branch in both discovery and execution (Drydock & Localization)", () => {
    const simV1 = buildSimCheckerResult({
      target: "lance",
      blueprintPath: "src/ships/fleet/lance.ts",
      blueprintText: SANITIZED_LANCE_BLUEPRINT_V1,
      toolText: SANITIZED_SIM_CHECKER_V1,
      makerKitPath: "src/ships/maker-kit/ironvane.ts",
      makerKitText: SANITIZED_MAKER_KIT_V1,
      passed: true,
      tracksMakerKit: false,
    })
    const simV2 = buildSimCheckerResult({
      target: "lance",
      blueprintPath: "src/ships/fleet/lance.ts",
      blueprintText: SANITIZED_LANCE_BLUEPRINT_V2,
      toolText: SANITIZED_SIM_CHECKER_V1,
      makerKitPath: "src/ships/maker-kit/ironvane.ts",
      makerKitText: SANITIZED_MAKER_KIT_V1,
      passed: true,
      tracksMakerKit: false,
    })
    const drydockRepo = TrialRepo.create(
      "f1-drydock",
      {
        "atelier.ts": readExample("drydock/atelier-linked.ts"),
        "drydock.ts": readExample("drydock/drydock.ts"),
        "src/ships/fleet/lance.ts": SANITIZED_LANCE_BLUEPRINT_V1,
        "src/ships/maker-kit/ironvane.ts": SANITIZED_MAKER_KIT_V1,
        "tools/sim-checker/check.ts": SANITIZED_SIM_CHECKER_V1,
        ".kiln/results/sim-checker/result.json": `${JSON.stringify(simV1, null, 2)}\n`,
        [itemYamlPath("lance-cooling")]: serializeYaml({
          id: "lance-cooling",
          kind: "design-question",
          stage: "open",
          title: "Lance cooling",
          goal: "Approve Lance cooling.",
          fields: {
            assetId: "lance",
            blueprint: "src/ships/fleet/lance.ts",
            makerKit: "src/ships/maker-kit/ironvane.ts",
            recordedMakerKitDigest: simV1.makerKitDigest,
          },
        }),
      },
      "atelier-ygil-f1-drydock-",
    )
    try {
      const owner = drydockRepo.clone("owner")
      const coder = drydockRepo.clone("coder")
      cliJson(owner.dir, ["trust"])

      // Decide and push `lance-cooling` at V1 on its own branch
      const dec1 = cliJson(
        owner.dir,
        [
          "act",
          "lance-cooling",
          "decide",
          "--input",
          JSON.stringify({ revision: simV1.shipDigest, choice: "approve-v1", rationale: "V1 ok." }),
        ],
        "design-owner:sumeet",
      )
      expect(dec1.code).toBe(0)
      owner.push("lance-cooling")

      // Separate code delivery commits V2 + matching sim-checker on `master` and pushes
      coder.commit(
        {
          "src/ships/fleet/lance.ts": SANITIZED_LANCE_BLUEPRINT_V2,
          ".kiln/results/sim-checker/result.json": `${JSON.stringify(simV2, null, 2)}\n`,
        },
        "Deliver Lance V2 on master",
      )
      coder.push("master")
      owner.fetch()

      // Without merging or deleting `lance-cooling`, BOTH discovery and execution see stale V1 against accepted V2!
      const disc = cliJson<{
        readonly readSources?: { readonly decisionRecord: string; readonly acceptedBaseFiles: string }
        readonly actions: readonly { readonly action: string; readonly allowed: boolean; readonly reasons: readonly string[]; readonly guidance: readonly string[] }[]
      }>(owner.dir, ["actions", "lance-cooling"], "design-owner:sumeet")
      expect(disc.code).toBe(0)
      expect(disc.json.readSources?.decisionRecord).toContain("lance-cooling")
      expect(disc.json.readSources?.acceptedBaseFiles).toContain("accepted-base:")
      const verifyOffer = disc.json.actions.find((a) => a.action === "verify")
      expect(verifyOffer?.allowed).toBe(false)
      expect(verifyOffer?.reasons.some((r) => r.includes("stale"))).toBe(true)
      const decideGuidance = disc.json.actions.find((a) => a.action === "decide")?.guidance ?? []
      expect(decideGuidance.some((g) => g.includes(simV2.shipDigest))).toBe(true)
      expect(decideGuidance.some((g) => g.startsWith("Subject source: accepted-base @ "))).toBe(true)

      const verifyExec = cliJson<{ readonly ok: boolean; readonly reasons: readonly string[] }>(
        owner.dir,
        ["act", "lance-cooling", "verify"],
        "agent:shipwright",
      )
      expect(verifyExec.code).not.toBe(0)
      expect(verifyExec.json.reasons.some((r) => r.includes("stale"))).toBe(true)

      // Historical inspection (`--at <v1DecisionCommit>`) stays pinned to the requested revision!
      const v1DecisionCommit = owner.gitText("rev-parse", "lance-cooling")
      const histDisc = cliJson<{
        readonly change: { readonly baseCommit: string; readonly acceptedBaseCommit: string }
        readonly readSources?: { readonly acceptedBaseFiles: string }
        readonly actions: readonly { readonly action: string; readonly allowed: boolean }[]
      }>(owner.dir, ["actions", "lance-cooling", "--at", v1DecisionCommit], "design-owner:sumeet")
      expect(histDisc.code).toBe(0)
      expect(histDisc.json.change.baseCommit).toBe(v1DecisionCommit)
      expect(histDisc.json.change.acceptedBaseCommit).toBe(v1DecisionCommit)
      expect(histDisc.json.readSources?.acceptedBaseFiles).toContain("historical-revision:")
      expect(histDisc.json.actions.find((a) => a.action === "verify")?.allowed).toBe(true)

      // New V2 judgment pushed on `lance-cooling` becomes visible to the next actor (`coder`) after fetch!
      const dec2 = cliJson(
        owner.dir,
        [
          "act",
          "lance-cooling",
          "decide",
          "--input",
          JSON.stringify({ revision: simV2.shipDigest, choice: "approve-v2", rationale: "V2 approved." }),
        ],
        "design-owner:sumeet",
      )
      expect(dec2.code).toBe(0)
      owner.push("lance-cooling")
      cliJson(coder.dir, ["trust"])
      coder.fetch()
      const nextActorDisc = cliJson<{
        readonly actions: readonly { readonly action: string; readonly allowed: boolean }[]
      }>(coder.dir, ["actions", "lance-cooling"], "agent:next")
      expect(nextActorDisc.code).toBe(0)
      expect(nextActorDisc.json.actions.find((a) => a.action === "verify")?.allowed).toBe(true)
    } finally {
      drydockRepo.dispose()
    }

    // Localization cross-branch check: keep `tr-checkout-fr` and `tr-checkout-ja` on separate branches (no delete/merge)!
    const l10nRepo = TrialRepo.create(
      "f1-l10n",
      {
        "atelier.ts": readExample("localization/atelier.ts"),
        "catalog.ts": readExample("localization/catalog.ts"),
        "locales/source.json": JSON.stringify({ "checkout.submit": "Submit {count} items" }),
        "locales/fr-FR.json": JSON.stringify({ "checkout.submit": "Envoyer {count} articles" }),
        [itemYamlPath("tr-checkout-fr")]: serializeYaml({
          id: "tr-checkout-fr",
          kind: "translation",
          stage: "open",
          title: "fr",
          goal: "fr",
          fields: { stringKey: "checkout.submit", locale: "fr-FR" },
        }),
      },
      "atelier-ygil-f1-l10n-",
    )
    try {
      const reviewer = l10nRepo.clone("reviewer")
      const writer = l10nRepo.clone("writer")
      cliJson(reviewer.dir, ["trust"])
      const initial = cliJson<{ readonly actions: readonly { readonly action: string; readonly guidance: readonly string[] }[] }>(
        reviewer.dir,
        ["actions", "tr-checkout-fr"],
        "reviewer:fr-FR",
      )
      const rev1 =
        initial.json.actions
          .find((a) => a.action === "decide")
          ?.guidance.find((g) => g.startsWith("Current subject revision: "))
          ?.replace("Current subject revision: ", "") ?? ""
      const dec = cliJson(
        reviewer.dir,
        ["act", "tr-checkout-fr", "decide", "--input", JSON.stringify({ revision: rev1, choice: "approve", rationale: "ok" })],
        "reviewer:fr-FR",
      )
      expect(dec.code).toBe(0)
      reviewer.push("tr-checkout-fr")

      writer.commit({ "locales/source.json": JSON.stringify({ "checkout.submit": "Confirm {count} items" }) }, "Update source on master")
      writer.push("master")
      reviewer.fetch()

      const disc = cliJson<{ readonly actions: readonly { readonly action: string; readonly allowed: boolean }[] }>(
        reviewer.dir,
        ["actions", "tr-checkout-fr"],
        "reviewer:fr-FR",
      )
      expect(disc.json.actions.find((a) => a.action === "verify")?.allowed).toBe(false)
      const ver = cliJson(reviewer.dir, ["act", "tr-checkout-fr", "verify"], "reviewer:fr-FR")
      expect(ver.code).not.toBe(0)
    } finally {
      l10nRepo.dispose()
    }
  })

  test("Finding 2: audited maker-kit check invalidates subsequent maker-kit edits and updates ship digest while keeping TSK-79 unknown", () => {
    const simV1Audited = buildSimCheckerResult({
      target: "lance",
      blueprintPath: "src/ships/fleet/lance.ts",
      blueprintText: SANITIZED_LANCE_BLUEPRINT_V1,
      toolText: SANITIZED_SIM_CHECKER_V1,
      makerKitPath: "src/ships/maker-kit/ironvane.ts",
      makerKitText: SANITIZED_MAKER_KIT_V1,
      passed: true,
      tracksMakerKit: true,
    })
    const simV2Audited = buildSimCheckerResult({
      target: "lance",
      blueprintPath: "src/ships/fleet/lance.ts",
      blueprintText: SANITIZED_LANCE_BLUEPRINT_V1,
      toolText: SANITIZED_SIM_CHECKER_V1,
      makerKitPath: "src/ships/maker-kit/ironvane.ts",
      makerKitText: SANITIZED_MAKER_KIT_V2,
      passed: true,
      tracksMakerKit: true,
    })
    expect(simV2Audited.shipDigest).not.toBe(simV1Audited.shipDigest)

    const repo = TrialRepo.create(
      "f2-audit",
      {
        "atelier.ts": readExample("drydock/atelier-ship-strict.ts"),
        "drydock.ts": readExample("drydock/drydock.ts"),
        "src/ships/fleet/lance.ts": SANITIZED_LANCE_BLUEPRINT_V1,
        "src/ships/maker-kit/ironvane.ts": SANITIZED_MAKER_KIT_V1,
        "tools/sim-checker/check.ts": SANITIZED_SIM_CHECKER_V1,
        ".kiln/results/sim-checker/result.json": `${JSON.stringify(simV1Audited, null, 2)}\n`,
        [itemYamlPath("lance-ship")]: serializeYaml({
          id: "lance-ship",
          kind: "ship",
          stage: "lighting",
          title: "Lance ship",
          goal: "Certify Lance",
          fields: {
            blueprint: "src/ships/fleet/lance.ts",
            hullClass: "corvette",
            makerKit: "src/ships/maker-kit/ironvane.ts",
            recordedMakerKitDigest: simV1Audited.makerKitDigest,
          },
        }),
        [itemYamlPath("lance-cooling")]: serializeYaml({
          id: "lance-cooling",
          kind: "design-question",
          stage: "open",
          title: "Lance cooling",
          goal: "Approve Lance cooling",
          fields: {
            assetId: "lance",
            blueprint: "src/ships/fleet/lance.ts",
            makerKit: "src/ships/maker-kit/ironvane.ts",
            recordedMakerKitDigest: simV1Audited.makerKitDigest,
          },
        }),
      },
      "atelier-ygil-f2-",
    )
    try {
      const dev = repo.clone("dev")
      cliJson(dev.dir, ["trust"])

      // Decide on audited V1
      const d1 = cliJson(
        dev.dir,
        ["act", "lance-cooling", "decide", "--input", JSON.stringify({ revision: simV1Audited.shipDigest, choice: "approve-v1", rationale: "Audited V1 ok." })],
        "design-owner:sumeet",
      )
      expect(d1.code).toBe(0)

      // Exact probe from Finding 2: result.json still has tracksMakerKit=true on V1, live maker kit edits to V2!
      dev.gitText("checkout", "-q", "-b", "lance-ship", "master")
      dev.commit({ "src/ships/maker-kit/ironvane.ts": SANITIZED_MAKER_KIT_V2 }, "Edit maker kit V1 -> V2 on lance-ship")
      const certRefused = cliJson<{ readonly reasons: readonly string[] }>(
        dev.dir,
        ["act", "lance-ship", "certify", "--input", JSON.stringify({ digest: simV1Audited.shipDigest, rationale: "Stale audited kit." })],
        "design-owner:sumeet",
      )
      expect(certRefused.code).not.toBe(0)
      expect(certRefused.json.reasons.some((r) => r.includes("stale check") && r.includes("kiln:sim-checker"))).toBe(true)

      // Also on master: edit maker kit V1 -> V2 without rerunning sim-checker -> verify and premature decide refused!
      dev.gitText("checkout", "-q", "master")
      dev.commit({ "src/ships/maker-kit/ironvane.ts": SANITIZED_MAKER_KIT_V2 }, "Edit maker kit V1 -> V2 on master")
      dev.push("master")
      dev.fetch()
      const verifyStaleCheck = cliJson<{ readonly reasons: readonly string[] }>(
        dev.dir,
        ["act", "lance-cooling", "verify"],
        "agent:shipwright",
      )
      expect(verifyStaleCheck.code).not.toBe(0)
      expect(verifyStaleCheck.json.reasons.some((r) => r.includes("kiln:sim-checker") || r.includes("stale"))).toBe(true)

      // Rerun audited sim-checker on V2 -> revision changed, so V1 decision is STILL refused!
      dev.commit({ ".kiln/results/sim-checker/result.json": `${JSON.stringify(simV2Audited, null, 2)}\n` }, "Rerun audited sim-checker on V2")
      dev.push("master")
      dev.fetch()
      const verifyStillStale = cliJson(dev.dir, ["act", "lance-cooling", "verify"], "agent:shipwright")
      expect(verifyStillStale.code).not.toBe(0)
      const d2 = cliJson(
        dev.dir,
        ["act", "lance-cooling", "decide", "--input", JSON.stringify({ revision: simV2Audited.shipDigest, choice: "approve-v2", rationale: "Audited V2 ok." })],
        "design-owner:sumeet",
      )
      expect(d2.code).toBe(0)
      const verifyV2Fresh = cliJson(dev.dir, ["act", "lance-cooling", "verify"], "agent:shipwright")
      expect(verifyV2Fresh.code).toBe(0)

      // Untracked TSK-79 case (`tracksMakerKit: false`) stays separately marked `unknown`!
      const simV2Untracked = buildSimCheckerResult({
        target: "lance",
        blueprintPath: "src/ships/fleet/lance.ts",
        blueprintText: SANITIZED_LANCE_BLUEPRINT_V1,
        toolText: SANITIZED_SIM_CHECKER_V1,
        makerKitPath: "src/ships/maker-kit/ironvane.ts",
        makerKitText: SANITIZED_MAKER_KIT_V2,
        passed: true,
        tracksMakerKit: false,
      })
      dev.gitText("checkout", "-q", "master")
      dev.commit(
        {
          ".kiln/results/sim-checker/result.json": `${JSON.stringify(simV2Untracked, null, 2)}\n`,
          "src/ships/maker-kit/ironvane.ts": SANITIZED_MAKER_KIT_V3,
        },
        "Untracked check (TSK-79) with maker kit edit V2 -> V3",
      )
      dev.push("master")
      dev.fetch()
      const verifyUnknown = cliJson<{ readonly reasons: readonly string[] }>(
        dev.dir,
        ["act", "lance-cooling", "verify"],
        "agent:shipwright",
      )
      expect(verifyUnknown.code).not.toBe(0)
      expect(verifyUnknown.json.reasons.some((r) => r.includes("unknown"))).toBe(true)
    } finally {
      repo.dispose()
    }
  })

  test("Finding 3: film take submissions refuse duplicates/non-positive numbers and avoid collisions on mixed explicit/auto numbering", () => {
    const repo = TrialRepo.create(
      "f3-film",
      {
        "atelier.ts": readExample("film/atelier.ts"),
        "screening.ts": readExample("film/screening.ts"),
        [itemYamlPath("shot-1")]: serializeYaml({
          id: "shot-1",
          kind: "shot",
          stage: "review",
          title: "Shot 1",
          goal: "Select unambiguous take",
        }),
      },
      "atelier-ygil-f3-",
    )
    try {
      const studio = repo.clone("studio")
      cliJson(studio.dir, ["trust"])

      // Explicit take 3 first
      const t3 = cliJson(
        studio.dir,
        [
          "act",
          "shot-1",
          "submit",
          "--input",
          JSON.stringify({
            takeNumber: 3,
            mediaUri: "studio://take-3-v1.exr",
            mediaDigest: "dig-3-v1",
            qcStatus: "passed",
            notes: "Original take 3",
          }),
        ],
        "artist:maya",
      )
      expect(t3.code).toBe(0)

      // Duplicate take 3 must be refused and must NOT overwrite take-003.yaml!
      const dup = cliJson<{ readonly reasons: readonly string[] }>(
        studio.dir,
        [
          "act",
          "shot-1",
          "submit",
          "--input",
          JSON.stringify({
            takeNumber: 3,
            mediaUri: "studio://take-3-v2.exr",
            mediaDigest: "dig-3-v2",
            qcStatus: "passed",
            notes: "Duplicate attempt",
          }),
        ],
        "artist:maya",
      )
      expect(dup.code).not.toBe(0)
      expect(dup.json.reasons.some((r) => r.includes("already exists"))).toBe(true)

      // Non-positive and non-integer take numbers must be refused
      for (const bad of [0, -2, 1.5, "3"]) {
        const r = cliJson(
          studio.dir,
          [
            "act",
            "shot-1",
            "submit",
            "--input",
            JSON.stringify({
              takeNumber: bad,
              mediaUri: "studio://bad.exr",
              mediaDigest: "dig-bad",
              notes: "Bad take number",
            }),
          ],
          "artist:maya",
        )
        expect(r.code).not.toBe(0)
      }

      // Omitted takeNumber after explicit take 3 allocates 4 (no collision!)
      expect(
        cliJson(
          studio.dir,
          ["act", "shot-1", "submit", "--input", JSON.stringify({ mediaUri: "studio://take-4.exr", mediaDigest: "dig-4", notes: "Auto 4" })],
          "artist:maya",
        ).code,
      ).toBe(0)
      // Explicit unused take 1 accepted, then omitted takeNumber allocates 5 (max(3,4,1) + 1)
      expect(
        cliJson(
          studio.dir,
          ["act", "shot-1", "submit", "--input", JSON.stringify({ takeNumber: 1, mediaUri: "studio://take-1.exr", mediaDigest: "dig-1", notes: "Backfill 1" })],
          "artist:maya",
        ).code,
      ).toBe(0)
      expect(
        cliJson(
          studio.dir,
          ["act", "shot-1", "submit", "--input", JSON.stringify({ mediaUri: "studio://take-5.exr", mediaDigest: "dig-5", notes: "Auto 5" })],
          "artist:maya",
        ).code,
      ).toBe(0)

      // Select take 3 and verify selected metadata matches preserved take-003.yaml sidecar
      const sel = cliJson(
        studio.dir,
        ["act", "shot-1", "select", "--input", JSON.stringify({ takeNumber: 3, rationale: "Take 3 v1 wins." })],
        "supervisor:karen",
      )
      expect(sel.code).toBe(0)

      const shown = cliJson<{
        readonly item: { readonly fields: Record<string, unknown> }
        readonly located: { readonly commit: string }
      }>(studio.dir, ["show", "shot-1"])
      const takes = shown.json.item.fields.takes as readonly { readonly takeNumber: number }[]
      expect(takes.map((t) => t.takeNumber)).toEqual([3, 4, 1, 5])
      const take3Sidecar = Bun.YAML.parse(
        readFileAt(studio.dir, shown.json.located.commit, ".atelier/items/shot-1/takes/take-003.yaml")!,
      ) as Record<string, unknown>
      const selectionSidecar = Bun.YAML.parse(
        readFileAt(studio.dir, shown.json.located.commit, ".atelier/items/shot-1/selection.yaml")!,
      ) as Record<string, unknown>
      expect(shown.json.item.fields.selectedMediaUri).toBe("studio://take-3-v1.exr")
      expect(take3Sidecar.mediaUri).toBe("studio://take-3-v1.exr")
      expect(take3Sidecar.mediaDigest).toBe("dig-3-v1")
      expect(selectionSidecar.mediaUri).toBe(take3Sidecar.mediaUri)
      expect(selectionSidecar.mediaDigest).toBe(take3Sidecar.mediaDigest)
      expect(selectionSidecar.takeFile).toBe(".atelier/items/shot-1/takes/take-003.yaml")
    } finally {
      repo.dispose()
    }
  })

  test("Finding 4: independent Git-only plan recovery rejects missing, malformed, and stale/non-covering authorizations", async () => {
    const f = Fixture.withOrigin()
    try {
      const planBody = `## Why\n\nTest recovery.\n\n## Outcome\n\nAccurate recovery.\n\n## Success criteria\n\n- Works.\n\n## Scope\n\nDisposable.\n\n## Authority\n\nHuman.\n`
      // 1. Missing authorization
      f.onBranch("t-missing", (x) => {
        x.mission("t-missing", { body: planBody })
      })
      f.git("push", "-q", "origin", "t-missing")
      f.git("fetch", "-q", "origin")
      const missingRes = await recoverPlanAuthorizationFromClone(f.dir, "t-missing")
      expect(missingRes.ok).toBe(false)
      expect(missingRes.authorizedCommit).toBeNull()
      expect(missingRes.validCount).toBe(0)

      // 2. Malformed/invalid authorization line
      f.onBranch("t-invalid", (x) => {
        x.mission("t-invalid", {
          body: `${planBody}\n## Authorization\n\n- Go-ahead: looks good to me\n`,
        })
      })
      f.git("push", "-q", "origin", "t-invalid")
      f.git("fetch", "-q", "origin")
      const invalidRes = await recoverPlanAuthorizationFromClone(f.dir, "t-invalid")
      expect(invalidRes.ok).toBe(false)
      expect(invalidRes.authorizedCommit).toBeNull()
      expect(invalidRes.invalidLines.length).toBe(1)

      // 3. Well-formed authorization pointing at a commit whose Scope later changed (stale / non-covering)
      const oldCommit = f.onBranch("t-stale", (x) => {
        x.mission("t-stale", { body: planBody })
      })
      f.git("checkout", "-q", "t-stale")
      f.mission("t-stale", {
        body: `${planBody.replace("Disposable.", "Expanded scope after go-ahead.")}\n## Authorization\n\n- Go-ahead from human for the plan at ${oldCommit}, 2026-12-13T08:00:00Z: Proceed.\n`,
      }).commit("Edit scope after go-ahead")
      f.git("push", "-q", "origin", "t-stale")
      f.git("fetch", "-q", "origin")
      const staleRes = await recoverPlanAuthorizationFromClone(f.dir, "t-stale")
      expect(staleRes.ok).toBe(false)
      expect(staleRes.authorizedCommit).toBeNull()
      expect(staleRes.validCount).toBe(1)
    } finally {
      f.dispose()
    }
  })
})

describe("single-command trial runner end-to-end (six projects + attention trial)", () => {
  test(
    "exercises all six projects (programmable vs fixed), Drydock variants, routing vs capability, and the attention trial",
    async () => {
      const report = await runYgilTrial()

      expect(report.typechecks.every((t) => t.ok)).toBe(true)
      expect(report.projects).toHaveLength(6)
      for (const p of report.projects) {
        expect(p.passed, `${p.project} failed`).toBe(true)
        // Every project must demonstrate at least one refused or stale action
        expect(p.programmableSteps.some((s) => !s.ok), `${p.project} had no refused step`).toBe(true)
      }

      // 1. Atelier itself: cutover file untouched, requiredFor vs all-siblings contrast, fixed matches
      const self = report.projects[0]!
      expect(self.highlights.k2ifFileUntouched).toBe(true)
      expect(self.highlights.requiredForBlockersBeforeMerge).toEqual(["atelier-6tem"])
      expect(self.highlights.requiredForBlockersAfter6temMerged).toEqual([])
      expect(self.highlights.allSiblingsBlockersAfter6temMerged).toEqual(["atelier-follow"])
      expect(self.highlights.fixedCutoverBlockersMatch).toEqual(["atelier-6tem"])

      // 2. Drydock: routing error vs missing capability, cross-branch freshness, post-audit maker-kit invalidation, grouped delivery
      const drydock = report.projects[1]!
      expect(drydock.highlights.routingErrorUnregisteredKind).toBe("routing-error")
      expect(drydock.highlights.routingErrorWrongAction).toBe("routing-error")
      expect(drydock.highlights.fixedMissingCapabilityDecide).toBe("missing-capability")
      expect(drydock.highlights.fixedMissingCapabilityShip).toBe("missing-capability")
      expect(drydock.highlights.crossBranchLinkedFreshness).toEqual({
        discoveryReportedStale: true,
        executionRefusedStale: true,
        unknownDiscoveryReported: true,
        unknownExecutionRefused: true,
      })
      const postAudit = drydock.highlights.postAuditMakerKitInvalidation as Record<string, unknown>
      expect(postAudit.auditedRevisionChangedOnKitEdit).toBe(true)
      expect(postAudit.oldCheckRefused).toBe(true)
      expect(postAudit.oldDecisionRefusedAfterRerun).toBe(true)
      expect(postAudit.newDecisionVerifiedFresh).toBe(true)
      expect(drydock.highlights.unrelatedTasksUntouched).toBe(true)
      expect(drydock.highlights.groupedDeliveryStages).toEqual({
        "tsk-70": "done",
        "tsk-71": "done",
        "tsk-72": "open",
        "tsk-77": "open",
        "tsk-79": "open",
      })
      expect(drydock.highlights.nonStrictAllowedCertifyOnUnknown).toBe(true)
      expect(drydock.highlights.shipCertifiedAfterAudit).toBe(true)

      // 3. Journal: both paths from same r2 commit with distinct decision letter sidecars
      const journal = report.projects[2]!
      expect((journal.highlights.pathADecisionLetters as readonly string[]).length).toBe(2)
      expect((journal.highlights.pathBDecisionLetters as readonly string[]).length).toBe(3)
      expect(journal.fixedComparison.refusedOrMissing.some((r) => r.errorKind === "missing-capability")).toBe(true)

      // 4. Construction: prior official answers preserved across rev-A and rev-B
      const rfi = report.projects[3]!
      expect((rfi.highlights.priorOfficialAnswersPreserved as readonly unknown[]).length).toBe(2)
      expect(rfi.fixedComparison.refusedOrMissing.some((r) => r.action === "reopen" && r.errorKind === "missing-capability")).toBe(true)

      // 5. Localization: separate decision branches; fr-FR edit leaves ja-JP fresh; shared source edit stales both; old judgments preserved
      const l10n = report.projects[4]!
      expect(l10n.highlights.decisionBranchesKeptSeparate).toBe(true)
      expect(l10n.highlights.afterFrEdit).toEqual({ frFR: "stale", jaJP: "fresh" })
      expect(l10n.highlights.afterSharedSourceEdit).toEqual({ frFR: "stale", jaJP: "stale" })
      expect(l10n.highlights.oldFrJudgmentsPreserved).toBe(2)

      // 6. Film: supervisor selects earlier take 3 while take 4 exists; duplicates refused; sidecar matches selection; zero media binaries in Git
      const film = report.projects[5]!
      expect(film.highlights.selectedTakeNumber).toBe(3)
      expect(film.highlights.latestTakeNumber).toBe(4)
      expect(film.highlights.selectedMediaUri).toBe("studio://sq03/sh042/take-003.exr")
      expect(film.highlights.selectedMatchesTakeSidecar).toBe(true)
      expect(film.highlights.duplicateTakeRefused).toBe(true)
      expect(film.highlights.mediaBinariesInGitCount).toBe(0)

      // Attention trial (unified inbox with real Atelier Desk + compiled CLI + simulated Kiln ADE)
      const attn = report.attention
      expect(attn.inboxInitial.map((i) => i.id).sort()).toEqual(["lance-cooling", "t-p9"])
      expect(attn.adeLinkOpened.parsed.target).toBe("lance")
      expect(attn.movedDraftPin.committed).toBe(false)
      expect(attn.lanceRaceRefusal.status).toBe(409)
      expect(attn.lanceRaceRefusal.conflict).toBe(true)
      expect(attn.lanceRaceRefusal.draftPreserved).toBe(true)
      expect(attn.lanceRaceRefusal.uncommittedPinsPreserved).toBe(true)
      expect(attn.lanceCliStaleRefusal.code).not.toBe(0)
      expect(attn.planRaceRefusal.status).toBe(409)
      expect(attn.planRaceRefusal.conflict).toBe(true)
      expect(attn.planRaceRefusal.draftPreserved).toBe(true)
      expect(attn.lanceDirectDecision.ok).toBe(true)
      expect(attn.lanceDirectDecision.channel).toBe("direct")
      expect(attn.lanceRelayedFollowup.ok).toBe(true)
      expect(attn.lanceRelayedFollowup.channel).toBe("relayed")
      expect(attn.lanceRelayedFollowup.relayedBy).toBe("agent:lead")
      expect(attn.planAuthorization.ok).toBe(true)
      expect(attn.localIdentitySpoofDemo.deskAcceptedLoopbackHeaderWithoutHumanProof).toBe(true)
      expect(attn.localIdentitySpoofDemo.cliAcceptedActorFlagWithoutHumanProof).toBe(true)
      expect(attn.interruptions.totalBundled).toBeLessThan(attn.interruptions.unbundledSeparateToolsEstimate)
      expect(attn.clientClassification.simulatedAde.length).toBeGreaterThanOrEqual(1)
      expect(attn.clientClassification.realClientsOnCopies.some((s) => s.includes("/ade/open"))).toBe(false)

      // Git-only agent recovery without ADE (independent core `checkGoAhead` parser/verifier)
      const rec = attn.agentRecoveryWithoutAde
      expect(rec.adeStoreAccessible).toBe(false)
      expect(rec.recovered.lanceQuestion.selectedChoice).toBe("approve-split-loop-with-cv204")
      expect(rec.recovered.lanceQuestion.channelsRecorded).toEqual(["direct", "relayed"])
      expect(rec.recovered.planAuthorization.authorizedCommit).toMatch(/^[0-9a-f]{40}$/)
      expect(rec.recovered.planAuthorization.authorizedBy).toBe("human")
      expect(rec.recovered.planAuthorization.matchesSubmittedTarget).toBe(true)
      expect(rec.recovered.planAuthorization.direction).toContain("Reviewed revised t-p9 notes")
      expect(rec.negativeRecoveryChecks.missingAuthorizationRejected).toBe(true)
      expect(rec.invisibleWithoutAde.length).toBeGreaterThanOrEqual(3)
      expect(rec.uncertainties.authority.length).toBeGreaterThanOrEqual(2)
      expect(rec.uncertainties.evidence.length).toBeGreaterThanOrEqual(2)
      expect(rec.uncertainties.updateConflicts.length).toBeGreaterThanOrEqual(2)

      // Formatted output includes all sections cleanly
      const text = formatYgilReport(report)
      expect(text).toContain("20/20 PASS")
      expect(text).toContain("Attention Trial")
      expect(text).toContain("Simulated ADE")
      expect(text).toContain("Simulated integrations:")
    },
    60_000,
  )
})
