// Multi-step script for `atelier eval --file`: completes an ordered list of code items
// sequentially. Each call writes immediately to disk; an uncaught refusal stops the
// script while leaving earlier completed items persisted (no rollback).
import type { ProjectStore, WorkItem } from "@atelier/workflows"

interface BatchContext {
  readonly store: ProjectStore<any>
  readonly complete: (store: ProjectStore<any>, id: string, outcome: string) => WorkItem
}

export default ({ store, complete }: BatchContext) => {
  const raw = process.env.ATELIER_BATCH_IDS ?? "c1,c2,c3,epic-1"
  const ids = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)

  const finished: Array<{ readonly id: string; readonly status: string; readonly outcome: string }> = []
  for (const id of ids) {
    const outcome = `completed:${id}`
    const updated = complete(store, id, outcome)
    finished.push({ id: updated.id, status: updated.status, outcome })
  }
  return { finished }
}
