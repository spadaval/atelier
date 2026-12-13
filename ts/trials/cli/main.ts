#!/usr/bin/env bun
// Standalone trial CLI (`atelier-trial`) driving both the fixed-lifecycle and
// programmable-workflow designs against real Git repositories and shared YAML
// records. Compiled with `bun build --compile` and exercised outside the source
// tree without an ambient dependency install.
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { parseArgs } from "node:util"
import { createFixedEngine } from "../engines/fixed.ts"
import { WorkflowRoutingError, createProgrammableEngine } from "../engines/programmable.ts"
import type { ActionOffer, WorkflowEngine } from "../engines/types.ts"
import type { ChangeContext, WorkItem } from "../public/workflow.ts"
import {
  type BaseInfo,
  type LocatedRef,
  blobHashAt,
  changedPaths,
  commitFiles,
  ensureBranchForWrite,
  mergeBranchToBase,
  postReviewDiff,
  readFileAt,
  refCommit,
  resolveBase,
  resolveItemRef,
  reviewedCodeSnapshot,
} from "../runtime/git.ts"
import {
  type DesignKind,
  type LoadedDefinition,
  type PolicyLoadResult,
  UNAVAILABLE_JUDGMENTS_NO_CODE,
  loadPolicy,
  setTrust,
  trustState,
} from "../runtime/loader.ts"
import {
  itemYamlPath,
  readItemAt,
  readTrialConfig,
  readWorkQuery,
  serializeYaml,
} from "../runtime/records.ts"

const HELP = `atelier-trial: standalone trial CLI for comparing fixed-lifecycle and programmable workflows.

Commands:
  trust [--revoke]                        trust (or revoke) this clone's atelier.ts in local Git config
  actions <ID> [--actor A] [--preview]    discover allowed & disallowed actions for an item
  act <ID> <ACTION> [--actor A] [--input JSON | --input-file PATH]
                                          validate and execute an action, committing YAML changes to Git
  show <ID> [--at REV] [--no-code]        inspect an item and its full review assessments from Git
  status [--no-code]                      show repository base, trust state, policy status, and items

Options:
  --repo DIR             checkout path (default: .)
  --engine E             default engine when no atelier.ts exists: programmable | fixed (default: programmable)
  --actor ID             actor identity (default: $ATELIER_ACTOR or agent:unknown)
  --preview              (actions only) preview policy from the item branch (or --preview-ref / --preview-worktree)
  --preview-ref REF      explicit Git ref to load preview policy from
  --preview-worktree     load preview policy from current working tree files
  --at REV               read records (and historical policy) at a specific Git revision
  --squash               (act merge only) squash-merge the branch onto the base branch
  --no-code              never execute project TypeScript; inspect recorded YAML facts honestly
  --json                 output machine-readable JSON
  -h, --help
`

function buildChangeContext(
  dir: string,
  base: BaseInfo,
  located: LocatedRef,
  item: WorkItem,
): {
  readonly change: ChangeContext
  readonly serializable: {
    readonly branch: string
    readonly baseCommit: string
    readonly mergeBaseCommit: string
    readonly acceptedBaseRef: string
    readonly acceptedBaseCommit: string
    readonly headCommit: string
    readonly paths: readonly string[]
    readonly codePaths: readonly string[]
    readonly reviewedCommit?: string
    readonly reviewedCommitIsAncestor?: boolean
    readonly pathsSinceReview?: readonly string[]
    readonly codePathsSinceReview?: readonly string[]
  }
} {
  const diff = changedPaths(dir, base.tip, located.commit)
  const snapshot = reviewedCodeSnapshot(dir, base.tip, located.commit)
  const postReview = item.reviewedCommit
    ? postReviewDiff(dir, item.reviewedCommit, located.commit)
    : undefined
  // Keep historical `--at REV` inspection pinned to the requested revision;
  // live discovery and execution evaluate accepted assets against the fetched base.
  const acceptedBaseCommit = located.source === "revision" ? located.commit : base.tip
  const acceptedBaseRef = located.source === "revision" ? located.ref : base.ref
  const serializable = {
    branch: located.branch,
    baseCommit: acceptedBaseCommit,
    mergeBaseCommit: snapshot.mergeBaseCommit,
    acceptedBaseRef,
    acceptedBaseCommit,
    headCommit: located.commit,
    paths: diff.paths,
    codePaths: diff.codePaths,
    ...(item.reviewedCommit ? { reviewedCommit: item.reviewedCommit } : {}),
    ...(postReview ? postReview : {}),
  }
  return {
    change: {
      ...serializable,
      codeBlobs: snapshot.codeBlobs,
      codePatch: snapshot.codePatch,
      readFile: (path) => readFileAt(dir, located.commit, path),
      readAcceptedBaseFile: (path) => readFileAt(dir, acceptedBaseCommit, path),
      blobHash: (relPath: string) => blobHashAt(dir, located.commit, relPath),
      acceptedBaseBlobHash: (relPath: string) => blobHashAt(dir, acceptedBaseCommit, relPath),
    },
    serializable,
  }
}

function divergenceMessage(id: string, base: BaseInfo, located: LocatedRef, winnerItem: WorkItem): string {
  const div = located.diverged!
  const winner = winnerItem.implementer ?? "unknown"
  return `Local branch ${id} (${div.localCommit.slice(0, 12)}) diverged from authoritative origin/${id} (${div.remoteCommit.slice(0, 12)}, held by ${winner}). Recovery: git checkout ${base.branch} && git branch -D ${id}`
}

function buildEngine(def: LoadedDefinition, itemKind: string): WorkflowEngine {
  if (def.__design === "fixed") return createFixedEngine(def)
  return createProgrammableEngine(def, itemKind)
}

function parseInput(raw?: string, file?: string): Record<string, unknown> {
  const text = file ? readFileSync(file, "utf8") : raw
  if (!text) return {}
  const parsed = JSON.parse(text)
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("action input must be a JSON object")
  }
  return parsed as Record<string, unknown>
}

function formatPolicyJson(policy: PolicyLoadResult): Record<string, unknown> {
  if (policy.status === "loaded" || policy.status === "default") {
    return {
      status: policy.status,
      design: policy.design,
      source: policy.source,
      commit: policy.commit,
      preview: policy.preview,
      authoritative: !policy.preview,
      importedFiles: policy.importedFiles,
      projectCodeAttempted: policy.projectCodeAttempted,
      projectCodeExecuted: policy.projectCodeExecuted,
      projectCodeState: policy.projectCodeState,
    }
  }
  return {
    status: policy.status,
    source: policy.source,
    commit: policy.commit,
    preview: policy.preview,
    authoritative: false,
    reason: policy.reason,
    projectCodeAttempted: policy.projectCodeAttempted,
    projectCodeExecuted: policy.projectCodeExecuted,
    projectCodeState: policy.projectCodeState,
    unavailableJudgments: policy.unavailableJudgments,
  }
}

function formatProjectCodeLine(policy: PolicyLoadResult): string {
  switch (policy.projectCodeState) {
    case "executed":
      return "Project code: executed"
    case "not-present":
      return "Project code: not-present (bundled default; no project code executed)"
    case "skipped":
      return "Project code: skipped (not executed)"
    case "not-attempted":
      return "Project code: not-attempted (failed before import; no project code executed)"
    case "attempted-failed":
      return policy.projectCodeExecuted === true
        ? "Project code: attempted-failed (imported and executed, then failed)"
        : "Project code: attempted-failed (import attempted and failed; project code may have run)"
  }
}

function formatActionsText(
  id: string,
  item: WorkItem,
  headCommit: string,
  branch: string,
  policy: PolicyLoadResult,
  offers: readonly ActionOffer[],
  actor: string,
): string {
  const lines: string[] = [
    `Item: ${id} (${item.stage}) on ${branch} @ ${headCommit.slice(0, 12)}`,
    `Actor: ${actor}`,
    `Policy: ${policy.source}${policy.preview ? " [PREVIEW — NOT AUTHORITATIVE]" : ""}`,
    formatProjectCodeLine(policy),
  ]
  if (policy.status === "loaded" || policy.status === "default") {
    lines.push(`Engine: ${policy.design}`)
  }
  lines.push("")
  for (const offer of offers) {
    lines.push(`${offer.allowed ? "ALLOWED" : "REFUSED"}  ${offer.action} — ${offer.description}`)
    for (const reason of offer.reasons) lines.push(`  reason: ${reason}`)
    for (const guide of offer.guidance) lines.push(`  guidance: ${guide}`)
    for (const rule of offer.inputRules) lines.push(`  requires: ${rule.id} — ${rule.description}`)
  }
  return lines.join("\n")
}

export async function runCli(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<{ readonly code: number; readonly out: string }> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      repo: { type: "string", default: "." },
      engine: { type: "string", default: "programmable" },
      actor: { type: "string" },
      input: { type: "string" },
      "input-file": { type: "string" },
      preview: { type: "boolean", default: false },
      "preview-ref": { type: "string" },
      "preview-worktree": { type: "boolean", default: false },
      at: { type: "string" },
      squash: { type: "boolean", default: false },
      "no-code": { type: "boolean", default: false },
      revoke: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  })

  const command = positionals[0]
  if (values.help || !command) {
    return { code: 0, out: HELP.trimEnd() }
  }

  const defaultDesign = values.engine === "fixed" ? ("fixed" satisfies DesignKind) : ("programmable" satisfies DesignKind)
  if (values.engine !== "fixed" && values.engine !== "programmable") {
    return { code: 2, out: `Invalid --engine ${JSON.stringify(values.engine)}: expected programmable or fixed` }
  }

  const dir = resolve(values.repo ?? ".")
  const actor = values.actor ?? env.ATELIER_ACTOR ?? "agent:unknown"
  const emit = (jsonObj: unknown, textFn: () => string) =>
    values.json ? JSON.stringify(jsonObj, null, 2) : textFn()

  const base = resolveBase(dir)
  const config = readTrialConfig(dir, base.tip)

  if (command === "trust") {
    setTrust(dir, config.slug, base, !values.revoke)
    const now = trustState(dir, config.slug, {})
    const refreshedBase = resolveBase(dir)
    const payload = {
      slug: config.slug,
      trusted: now.trusted,
      base: refreshedBase,
    }
    return {
      code: 0,
      out: emit(payload, () =>
        now.trusted
          ? `Trusted ${config.slug} in local Git config (base ${refreshedBase.branch} anchored by ${refreshedBase.anchorSource}).`
          : `Revoked trust for ${config.slug} in local Git config.`,
      ),
    }
  }

  if (command === "status") {
    if (values.preview || values["preview-ref"] || values["preview-worktree"]) {
      const msg = "Refused: --preview flags are only supported by `actions`."
      return { code: 1, out: emit({ ok: false, refused: true, command: "status", reasons: [msg] }, () => msg) }
    }
    const work = readWorkQuery(dir, base, values.at)
    const atCommit = values.at ? refCommit(dir, values.at) : undefined
    const policy = await loadPolicy({
      dir,
      base,
      slug: config.slug,
      env,
      defaultDesign,
      atCommit,
      noCode: values["no-code"],
    })
    const trust = trustState(dir, config.slug, env)
    const payload = {
      slug: config.slug,
      base,
      trust,
      policy: formatPolicyJson(policy),
      items: work.all().map((i) => ({ id: i.id, kind: i.kind, stage: i.stage, title: i.title })),
    }
    return {
      code: 0,
      out: emit(payload, () => {
        const lines = [
          `Project: ${config.slug} (base ${base.branch} @ ${base.tip.slice(0, 12)}, anchored=${base.anchored})`,
          `Trust: ${trust.trusted ? `trusted (${trust.by})` : "untrusted"}`,
          `Policy: ${policy.status} — ${policy.source}`,
          formatProjectCodeLine(policy),
        ]
        if (policy.status !== "loaded" && policy.status !== "default") {
          lines.push(`Reason: ${policy.reason}`)
          lines.push(`Unavailable live judgments: ${policy.unavailableJudgments.join(", ")}`)
        }
        for (const i of payload.items) {
          lines.push(`  - ${i.id} [${i.stage}] ${i.title}`)
        }
        return lines.join("\n")
      }),
    }
  }

  if (command === "show") {
    const id = positionals[1]
    if (!id) return { code: 2, out: "Usage: atelier-trial show <ID> [--at REV] [--no-code]" }
    if (values.preview || values["preview-ref"] || values["preview-worktree"]) {
      const msg = "Refused: --preview flags are only supported by `actions`."
      return { code: 1, out: emit({ ok: false, refused: true, command: "show", item: id, reasons: [msg] }, () => msg) }
    }
    const located = resolveItemRef(dir, base, id, values.at)
    const read = readItemAt(dir, located.commit, id)
    if (!read) {
      const msg = `Item ${id} not found at ${located.ref} (${located.commit.slice(0, 12)}).`
      return { code: 1, out: emit({ ok: false, refused: true, command: "show", item: id, reasons: [msg] }, () => msg) }
    }
    const atCommit = values.at ? located.commit : undefined
    const loadedPolicy = await loadPolicy({
      dir,
      base,
      slug: config.slug,
      env,
      defaultDesign,
      atCommit,
      noCode: values["no-code"],
    })
    const work = readWorkQuery(dir, base, values.at)
    let policy: PolicyLoadResult = loadedPolicy
    let blockers: readonly { readonly id: string; readonly reason: string }[] | undefined
    let engineMeta: Record<string, unknown> | undefined
    let routingError: { readonly itemKind: string; readonly registeredKinds: readonly string[]; readonly message: string } | undefined
    if (loadedPolicy.status === "loaded" || loadedPolicy.status === "default") {
      try {
        const engine = buildEngine(loadedPolicy.definition, read.item.kind)
        blockers = engine.blockers(read.item, work)
        engineMeta = { design: engine.design, name: engine.name, ...engine.metadata }
      } catch (err) {
        if (err instanceof WorkflowRoutingError) {
          routingError = {
            itemKind: err.itemKind,
            registeredKinds: err.registeredKinds,
            message: err.message,
          }
        } else {
          const message = err instanceof Error ? err.message : String(err)
          policy = {
            status: "load-error",
            source: loadedPolicy.source,
            commit: loadedPolicy.commit,
            preview: loadedPolicy.preview,
            reason: `Failed while evaluating ${loadedPolicy.source}: ${message}`,
            projectCodeAttempted: loadedPolicy.projectCodeAttempted,
            projectCodeExecuted: loadedPolicy.projectCodeExecuted,
            projectCodeState: loadedPolicy.status === "loaded" ? "attempted-failed" : "not-attempted",
            unavailableJudgments: UNAVAILABLE_JUDGMENTS_NO_CODE,
          }
        }
      }
    }
    const divergenceWarning = located.diverged ? divergenceMessage(id, base, located, read.item) : undefined
    const payload = {
      item: read.item,
      reviews: read.reviews,
      located,
      ...(divergenceWarning ? { divergenceWarning } : {}),
      policy: formatPolicyJson(policy),
      ...(blockers ? { blockers } : {}),
      ...(engineMeta ? { engine: engineMeta } : {}),
      ...(routingError ? { routingError } : {}),
    }
    return {
      code: 0,
      out: emit(payload, () => {
        const lines = [
          `Item ${read.item.id}: ${read.item.title}`,
          `Kind: ${read.item.kind} | Stage: ${read.item.stage}`,
          `Read from: ${located.ref} @ ${located.commit.slice(0, 12)} (${located.source})`,
          ...(divergenceWarning ? [`Warning: ${divergenceWarning}`] : []),
          ...(read.item.implementer ? [`Implementer: ${read.item.implementer}`] : []),
          ...(read.item.submittedCommit ? [`Submitted commit: ${read.item.submittedCommit}`] : []),
          ...(read.item.reviewedCommit ? [`Reviewed commit: ${read.item.reviewedCommit}`] : []),
          `Policy: ${policy.status} (${policy.source})`,
          formatProjectCodeLine(policy),
        ]
        if (policy.status !== "loaded" && policy.status !== "default") {
          lines.push(`Notice: ${policy.reason}`)
          lines.push(`Unavailable live judgments: ${policy.unavailableJudgments.join(", ")}`)
        }
        if (read.reviews.length) {
          lines.push("", "Reviews:")
          for (const rev of read.reviews) {
            lines.push(`  - ${rev.id} (round ${rev.round}, ${rev.verdict}) by ${rev.reviewer} at ${rev.commit}`)
            lines.push(`    rationale: ${rev.rationale}`)
            lines.push(`    checked: ${rev.checked.join("; ")}`)
            if (rev.omissions.length) lines.push(`    omissions: ${rev.omissions.join("; ")}`)
            if (rev.uncertainty) lines.push(`    uncertainty: ${rev.uncertainty}`)
          }
        }
        return lines.join("\n")
      }),
    }
  }

  if (command === "actions") {
    const id = positionals[1]
    if (!id) return { code: 2, out: "Usage: atelier-trial actions <ID> [--actor A] [--preview]" }
    const located = resolveItemRef(dir, base, id, values.at)
    const read = readItemAt(dir, located.commit, id)
    if (!read) {
      const msg = `Item ${id} not found at ${located.ref}.`
      return { code: 1, out: emit({ ok: false, refused: true, command: "actions", item: id, actor, reasons: [msg] }, () => msg) }
    }
    const previewRef = values["preview-ref"]
    const previewCommit = previewRef
      ? refCommit(dir, previewRef)
      : values.preview
        ? located.commit
        : undefined
    if (previewRef && !previewCommit) {
      const msg = `Preview ref ${previewRef} does not exist.`
      return { code: 1, out: emit({ ok: false, refused: true, command: "actions", item: id, actor, reasons: [msg] }, () => msg) }
    }
    const policy = await loadPolicy({
      dir,
      base,
      slug: config.slug,
      env,
      defaultDesign,
      previewCommit: values["preview-worktree"] ? undefined : previewCommit,
      previewWorktree: values["preview-worktree"],
      noCode: values["no-code"],
    })
    if (policy.status !== "loaded" && policy.status !== "default") {
      const payload = {
        ok: false,
        refused: true,
        command: "actions",
        item: id,
        actor,
        policy: formatPolicyJson(policy),
        reasons: [policy.reason],
      }
      return {
        code: 1,
        out: emit(
          payload,
          () =>
            `Refused (${policy.status}): ${policy.reason}\n${formatProjectCodeLine(policy)}\nUnavailable live judgments: ${policy.unavailableJudgments.join(", ")}`,
        ),
      }
    }
    const work = readWorkQuery(dir, base)
    const { change, serializable: changeJson } = buildChangeContext(dir, base, located, read.item)
    const divergenceWarning = located.diverged ? divergenceMessage(id, base, located, read.item) : undefined
    let engine: WorkflowEngine
    const source = located.source === "revision" ? "historical-revision" : "accepted-base"
    let offers: readonly ActionOffer[]
    try {
      engine = buildEngine(policy.definition, read.item.kind)
      offers = engine.discover({
        item: read.item,
        actor,
        change,
        work,
        reviews: read.reviews,
      })
    } catch (err) {
      if (err instanceof WorkflowRoutingError) {
        const payload = {
          ok: false,
          refused: true,
          command: "actions",
          errorKind: "routing-error",
          item: id,
          actor,
          itemKind: err.itemKind,
          registeredKinds: err.registeredKinds,
          policy: formatPolicyJson(policy),
          reasons: [err.message],
        }
        return { code: 1, out: emit(payload, () => `Refused (routing-error): ${err.message}`) }
      }
      const message = err instanceof Error ? err.message : String(err)
      const failedPolicy: PolicyLoadResult = {
        status: "load-error",
        source: policy.source,
        commit: policy.commit,
        preview: policy.preview,
        reason: `Failed while evaluating ${policy.source}: ${message}`,
        projectCodeAttempted: policy.projectCodeAttempted,
        projectCodeExecuted: policy.projectCodeExecuted,
        projectCodeState: policy.status === "loaded" ? "attempted-failed" : "not-attempted",
        unavailableJudgments: UNAVAILABLE_JUDGMENTS_NO_CODE,
      }
      const payload = {
        ok: false,
        refused: true,
        command: "actions",
        item: id,
        actor,
        policy: formatPolicyJson(failedPolicy),
        reasons: [failedPolicy.reason],
      }
      return {
        code: 1,
        out: emit(
          payload,
          () =>
            `Refused (${failedPolicy.status}): ${failedPolicy.reason}\n${formatProjectCodeLine(failedPolicy)}\nUnavailable live judgments: ${failedPolicy.unavailableJudgments.join(", ")}`,
        ),
      }
    }
    const payload = {
      item: read.item.id,
      stage: read.item.stage,
      actor,
      located,
      ...(divergenceWarning ? { divergenceWarning } : {}),
      change: changeJson,
      readSources: {
        decisionRecord: `${located.ref}@${located.commit}`,
        candidateFiles: `${located.ref}@${located.commit}`,
        acceptedBaseFiles: `${source}:${changeJson.acceptedBaseRef}@${changeJson.acceptedBaseCommit}`,
      },
      policy: formatPolicyJson(policy),
      engine: {
        design: engine.design,
        name: engine.name,
        ...engine.metadata,
      },
      actions: offers,
    }
    return {
      code: 0,
      out: emit(payload, () => formatActionsText(id, read.item, located.commit, located.branch, policy, offers, actor)),
    }
  }

  if (command === "act") {
    const id = positionals[1]
    const action = positionals[2]
    if (!id || !action) {
      return { code: 2, out: "Usage: atelier-trial act <ID> <ACTION> [--actor A] [--input JSON]" }
    }
    if (values.preview || values["preview-ref"] || values["preview-worktree"]) {
      const msg = "Refused: --preview is read-only. Authoritative actions always run the accepted base policy."
      return {
        code: 1,
        out: emit({ ok: false, refused: true, command: "act", item: id, action, actor, reasons: [msg] }, () => msg),
      }
    }
    const policy = await loadPolicy({
      dir,
      base,
      slug: config.slug,
      env,
      defaultDesign,
      noCode: values["no-code"],
    })
    if (policy.status !== "loaded" && policy.status !== "default") {
      const payload = {
        ok: false,
        refused: true,
        command: "act",
        item: id,
        action,
        actor,
        policy: formatPolicyJson(policy),
        reasons: [policy.reason],
      }
      return {
        code: 1,
        out: emit(payload, () => `Refused (${policy.status}): ${policy.reason}\n${formatProjectCodeLine(policy)}`),
      }
    }

    const located = resolveItemRef(dir, base, id)
    const read = readItemAt(dir, located.commit, id)
    if (!read) {
      const msg = `Item ${id} not found at ${located.ref}.`
      return {
        code: 1,
        out: emit({ ok: false, refused: true, command: "act", item: id, action, actor, reasons: [msg] }, () => msg),
      }
    }
    if (located.diverged) {
      const msg = divergenceMessage(id, base, located, read.item)
      return {
        code: 1,
        out: emit(
          {
            ok: false,
            refused: true,
            command: "act",
            item: id,
            action,
            actor,
            located,
            reasons: [msg],
          },
          () => `Action ${action} on ${id} refused:\n- ${msg}`,
        ),
      }
    }

    const input = parseInput(values.input, values["input-file"])
    const work = readWorkQuery(dir, base)
    const { change } = buildChangeContext(dir, base, located, read.item)
    let engine: WorkflowEngine
    try {
      engine = buildEngine(policy.definition, read.item.kind)
    } catch (err) {
      if (err instanceof WorkflowRoutingError) {
        const payload = {
          ok: false,
          refused: true,
          command: "act",
          errorKind: "routing-error",
          item: id,
          action,
          actor,
          itemKind: err.itemKind,
          registeredKinds: err.registeredKinds,
          policy: formatPolicyJson(policy),
          reasons: [err.message],
        }
        return { code: 1, out: emit(payload, () => `Action ${action} on ${id} refused (routing-error):\n- ${err.message}`) }
      }
      throw err
    }
    const result = engine.execute(
      {
        item: read.item,
        actor,
        change,
        work,
        reviews: read.reviews,
      },
      action,
      input,
    )

    if (!result.ok) {
      const errorKind =
        result.errorKind ??
        (policy.design === "fixed" && result.reasons.some((r) => r.startsWith("unknown action "))
          ? "missing-capability"
          : "policy-refusal")
      const payload = {
        ok: false,
        refused: true,
        command: "act",
        errorKind,
        item: id,
        action,
        actor,
        policy: formatPolicyJson(policy),
        reasons: result.reasons,
      }
      return {
        code: 1,
        out: emit(payload, () => `Action ${action} on ${id} refused (${errorKind}):\n${result.reasons.map((r) => `- ${r}`).join("\n")}`),
      }
    }

    const updatedItem: WorkItem = {
      ...read.item,
      ...result.patch.item,
      ...(result.patch.item.fields
        ? { fields: { ...(read.item.fields ?? {}), ...result.patch.item.fields } }
        : {}),
    }
    const filesToWrite: Record<string, string> = {
      [itemYamlPath(id)]: serializeYaml(updatedItem as unknown as Record<string, unknown>),
    }
    for (const rel of result.patch.relatedItems ?? []) {
      const relRead = readItemAt(dir, located.commit, rel.id) ?? readItemAt(dir, base.tip, rel.id)
      if (!relRead) {
        const msg = `Related item ${rel.id} not found when applying ${action} on ${id}.`
        return { code: 1, out: emit({ ok: false, refused: true, reasons: [msg] }, () => msg) }
      }
      const mergedRel: WorkItem = {
        ...relRead.item,
        ...rel.patch,
        ...(rel.patch.fields ? { fields: { ...(relRead.item.fields ?? {}), ...rel.patch.fields } } : {}),
      }
      filesToWrite[itemYamlPath(rel.id)] = serializeYaml(mergedRel as unknown as Record<string, unknown>)
    }
    for (const sidecar of result.patch.sidecars ?? []) {
      filesToWrite[sidecar.relativePath] =
        typeof sidecar.content === "string" ? sidecar.content : serializeYaml(sidecar.content)
    }

    let commitSha = ""
    if (result.git === "claim-branch") {
      ensureBranchForWrite(dir, base, id, "claim")
      commitSha = commitFiles(dir, filesToWrite, result.patch.commitMessage)
    } else if (result.git === "commit-branch") {
      ensureBranchForWrite(dir, base, id, "update")
      commitSha = commitFiles(dir, filesToWrite, result.patch.commitMessage)
    } else if (result.git === "merge-branch") {
      ensureBranchForWrite(dir, base, id, "update")
      commitFiles(dir, filesToWrite, `${result.patch.commitMessage} (record)`)
      commitSha = mergeBranchToBase(dir, base, id, result.patch.commitMessage, { squash: values.squash })
    }

    const payload = {
      ok: true,
      command: "act",
      item: id,
      action,
      actor,
      fromStage: read.item.stage,
      toStage: result.nextStage,
      commit: commitSha,
      writtenFiles: Object.keys(filesToWrite),
      policy: formatPolicyJson(policy),
    }
    return {
      code: 0,
      out: emit(
        payload,
        () =>
          `${id}: ${action} (${read.item.stage} -> ${result.nextStage}) committed at ${commitSha.slice(0, 12)} [${Object.keys(filesToWrite).join(", ")}]`,
      ),
    }
  }

  return { code: 2, out: `Unknown command ${JSON.stringify(command)}\n\n${HELP.trimEnd()}` }
}

if (import.meta.main) {
  runCli(Bun.argv.slice(2), process.env)
    .then((r) => {
      if (r.out) console.log(r.out)
      process.exit(r.code)
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err))
      process.exit(1)
    })
}
