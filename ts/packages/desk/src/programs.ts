// A local allowlist selects a checkout. Only built-in workflows interpret
// committed YAML. Never import atelier.ts, open a live store or follow links.
import { Git, resolveBase } from "@atelier/core"
import { DEFAULT_WORK_DIR, ITEM_FILE, programWorkflows, readRecordView, validateItemId } from "@atelier/workflows"
import { Effect } from "effect"
import type { ProgramsResponse } from "./api.ts"
import type { ProgramRepo } from "./config.ts"

const MAX_RECORDS = 512
const MAX_RECORD_BYTES = 128 * 1024
const MAX_BYTES = 4 * 1024 * 1024

/** Bound the batch before asking Git for blob contents. A directory without
 * item.yaml or a symlink in its place must not look like a complete read. */
async function records(git: Git, commit: string) {
  const listing = await Effect.runPromise(git.text(["ls-tree", "-rlz", "--full-tree", commit, "--", DEFAULT_WORK_DIR]))
  const dirs = new Set<string>()
  const prefix = DEFAULT_WORK_DIR + "/"
  const rows: { oid: string; path: string }[] = []
  let bytes = 0
  let incomplete = false
  for (const row of listing.split("\0")) {
    if (!row) continue
    const tab = row.indexOf("\t")
    const [mode, kind, oid, size] = row.slice(0, tab).split(/ +/)
    const path = row.slice(tab + 1)
    const [id, file] = path.slice(prefix.length).split("/")
    if (!file && mode !== "120000" && kind === "blob" && path.startsWith(prefix)) continue
    if (!id || !validateItemId(id).ok) {
      incomplete = true
      continue
    }
    dirs.add(id)
    if (path !== `${DEFAULT_WORK_DIR}/${id}/${ITEM_FILE}`) continue
    if ((mode !== "100644" && mode !== "100755") || kind !== "blob" || !oid) continue
    const length = Number(size)
    if (!Number.isSafeInteger(length) || rows.length >= MAX_RECORDS || length > MAX_RECORD_BYTES || bytes + length > MAX_BYTES) continue
    bytes += length
    rows.push({ oid, path })
  }
  const blobs = await Effect.runPromise(git.readBlobs(rows))
  const texts = new Map(blobs.map(({ path, text }) => [path.slice(prefix.length, -ITEM_FILE.length - 1), text]))
  return { texts, incomplete: incomplete || texts.size !== dirs.size }
}

// Mission references may be an owner/repo slug or a checkout name. Locators
// such as filesystem paths, SSH remotes and URLs are private and never fetched.
const REPO = /^[A-Za-z0-9_][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_][A-Za-z0-9_.-]*)?$/
const MISSION = /^[a-z0-9]+(?:-[a-z0-9]+)+$/

export async function programs(repo: string, dir: string, source: ProgramRepo | undefined, actor: string): Promise<ProgramsResponse> {
  const git = new Git(dir)
  // Refuse a misconfigured subdirectory: Git would silently use its parent.
  if (await Effect.runPromise(git.text(["rev-parse", "--show-prefix"])) !== "\n") throw new Error("Expected a checkout root")
  const commit = source?.branch
    ? await Effect.runPromise(git.ref(`refs/heads/${source.branch}`))
    : (await Effect.runPromise(resolveBase(git))).tip
  if (!commit) throw new Error("Missing program branch")
  const result: ProgramsResponse = { repo, commit, enabled: !!source, incomplete: false, programs: [] }
  if (!source) return result

  const batch = await records(git, commit)
  const { work, incomplete } = readRecordView(programWorkflows, batch.texts, actor)
  result.incomplete = batch.incomplete || incomplete
  // A summary can itself quote a local path. Withhold the whole field to
  // avoid revealing the rest of a filename containing spaces.
  function summary(text: string): string
  function summary(text: string | null): string | null
  function summary(text: string | null) {
    if (!text || !/(?:^|[\s(`"'=<>])(?:file:\/|(?:~|\.{1,2})?\/[^\s/]|[a-z]:[\\/]|\\\\)/i.test(text)) return text
    result.incomplete = true
    return "[path omitted]"
  }
  // Project only summary fields. No evidence, history, actors, bodies or notes.
  for (const { id, status, data } of work.list(programWorkflows.program)) {
    const { title, direction, currentFocus, rationale, outcome } = data
    const missions = data.missions.flatMap(({ repo, id }) => {
      if (REPO.test(repo) && MISSION.test(id)) return [{ repo, id }]
      result.incomplete = true
      return []
    })
    result.programs.push({
      id, status, title: summary(title), direction: summary(direction), currentFocus: summary(currentFocus),
      rationale: summary(rationale), outcome: summary(outcome), missions, questions: [], experiments: [], decisions: [],
    })
  }
  // The shared invariant pass guarantees the parent and same-program links.
  const byId = new Map(result.programs.map((p) => [p.id, p]))
  for (const { id, status, data } of work.list(programWorkflows.question)) {
    const { programId, title, outcome } = data
    byId.get(programId)!.questions.push({ id, status, title: summary(title), outcome: summary(outcome) })
  }
  for (const { id, status, data } of work.list(programWorkflows.experiment)) {
    const { programId, title, hypothesis, questionId, outcome } = data
    byId.get(programId)!.experiments.push({
      id, status, title: summary(title), hypothesis: summary(hypothesis), questionId, outcome: summary(outcome),
    })
  }
  for (const { id, status, data } of work.list(programWorkflows.decision)) {
    const { programId, title, questionId, experimentIds, outcome, supersededBy } = data
    byId.get(programId)!.decisions.push({
      id, status, title: summary(title), questionId, experimentIds: [...experimentIds], outcome: summary(outcome), supersededBy,
    })
  }
  return result
}
