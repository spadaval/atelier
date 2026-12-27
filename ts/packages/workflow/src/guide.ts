// Addressable guidance: `role/<name>`, `procedure/<name>` and
// `standard/<name>`. A document's parts come, in order, from the selected
// bundled workflow and from the project's own Markdown under
// `.atelier/guidance/`, which adds to a bundled document of the same address
// or stands alone. Markdown is data: reading it runs no project code.
import { KINDS, type Kind } from "./api.ts"
import { SEATS, type Seat, documents, type WorkflowName } from "./bundled.ts"
import { workflowSource } from "./engine.ts"
import type { Policy } from "./policy.ts"

export interface Part {
  /** Who wrote it: the bundled workflow, or the project's file at the base commit. */
  readonly source: string
  readonly file: string
  readonly text: string
}

export interface Guide {
  readonly address: string
  readonly kind: Kind
  readonly name: string
  readonly parts: readonly Part[]
}

export const address = (kind: Kind, name: string) => `${kind}/${name}`

/** Every document the workflow and the project supply, by address; with no project (`policy` null), the workflow's alone. */
export function guides(policy: Policy | null, workflow: WorkflowName): Guide[] {
  const out = new Map<string, Guide & { parts: Part[] }>()
  const at = (kind: Kind, name: string) => {
    const a = address(kind, name)
    if (!out.has(a)) out.set(a, { address: a, kind, name, parts: [] })
    return out.get(a)!
  }
  for (const d of documents(workflow)) at(d.kind, d.name).parts.push({ source: workflowSource(workflow), file: d.file, text: d.text })
  if (policy) for (const d of policy.documents) at(d.kind, d.name).parts.push({ source: `this project, ${d.path} at ${policy.commit.slice(0, 12)}`, file: d.path, text: d.text })
  return [...out.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.name.localeCompare(b.name))
}

/** The guide at `addr`, also accepting the plural directory spelling (`roles/lead`). */
export function guide(policy: Policy | null, workflow: WorkflowName, addr: string): Guide | undefined {
  const normal = addr.replace(/^(role|procedure|standard)s\//, "$1/").replace(/\.md$/, "")
  return guides(policy, workflow).find((g) => g.address === normal)
}

/**
 * The documents that fit `seat` under `workflow`, as addresses this project's
 * guidance has. A project's addition to the seat's role is pointed at even
 * where the seat leaves the bundled role on demand, so it keeps its readers.
 */
export function pointers(policy: Policy, workflow: WorkflowName, seat: Seat): string[] {
  const have = new Set(guides(policy, workflow).map((g) => g.address))
  const role = address("role", seat)
  const seated = SEATS[workflow][seat]
  const added = policy.documents.some((d) => address(d.kind, d.name) === role)
  return (added && !seated.includes(role) ? [role, ...seated] : seated).filter((a) => have.has(a))
}
