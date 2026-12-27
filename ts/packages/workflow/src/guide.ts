// Addressable guidance: `role/<name>`, `procedure/<name>` and
// `standard/<name>`. A document's parts come, in order, from the selected
// bundled workflow and from the project's own Markdown under
// `.atelier/guidance/`, which adds to a bundled document of the same address
// or stands alone. Where the base's policy names the address in `replace`,
// the project's document is the whole of it. Markdown is data: reading it
// runs no project code.
import { KINDS, type Kind } from "./api.ts"
import { SEATS, type Seat, documents, type WorkflowName } from "./bundled.ts"
import { workflowSource } from "./engine.ts"
import { GUIDANCE_DIR, POLICY_FILE, type Policy, PolicyError } from "./policy.ts"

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
  /** The bundled document the project's own stands in for; absent where nothing is replaced. */
  readonly replaces?: { readonly source: string; readonly file: string }
  readonly parts: readonly Part[]
}

/** A declared replacement this read does not apply, so neither its declaration nor its text counts. */
export interface Skipped {
  readonly address: string
  readonly file: string
  readonly reason: string
}

/** What one read serves. The list, a single document and the seats' pointers all come from here, so they agree. */
export interface Catalog {
  readonly workflow: WorkflowName
  readonly guides: readonly Guide[]
  readonly skipped: readonly Skipped[]
  /** The addresses the project's own Markdown has a part in. */
  readonly own: ReadonlySet<string>
}

export const address = (kind: Kind, name: string) => `${kind}/${name}`

const projectFile = (addr: string) => `${GUIDANCE_DIR}/${addr.replace("/", "s/")}.md`

/**
 * What is wrong with the policy's `replace`, judged by the workflow the policy
 * configures, whichever one a read selects. A procedure is never replaced:
 * each holds steps and rules of tracked work, and the scales of a review.
 */
function problems(policy: Policy): string[] {
  const bundled = documents(policy.workflow).map((d) => address(d.kind, d.name))
  const procedure = (a: string) => a.startsWith("procedure/")
  const own = new Map(policy.documents.map((d) => [address(d.kind, d.name), d]))
  return [...new Set(policy.replace)].flatMap((a) => {
    const file = projectFile(a)
    if (policy.replace.filter((x) => x === a).length > 1) return [`${a} is listed more than once`]
    if (!bundled.includes(a)) return [`${JSON.stringify(a)} is not a document the ${policy.workflow} workflow bundles; those that can be replaced are ${bundled.filter((x) => !procedure(x)).sort().join(", ")}`]
    if (procedure(a)) return [`${a} cannot be replaced: a procedure holds the steps and rules of tracked work. Without the declaration, ${file} is printed after the bundled one`]
    const d = own.get(a)
    if (!d) return [`${a} has no replacement text: the base has no ${file}`]
    if (d.link) return [`${a} has no replacement text: ${file} is a symbolic link, and only the file itself is read`]
    return d.text.trim() === "" ? [`${a} has no replacement text: ${file} is empty`] : []
  })
}

/**
 * Every document the workflow and the project supply; with no project
 * (`policy` null), the workflow's alone. `untrusted` says why the policy may
 * add guidance and not take any away, or is null for a base named from
 * outside the branches. Throws a `PolicyError` for a `replace` that is wrong.
 */
export function catalog(policy: Policy | null, workflow: WorkflowName, untrusted: string | null): Catalog {
  const wrong = policy ? problems(policy) : []
  if (wrong.length) throw new PolicyError(`${POLICY_FILE}: \`replace\`: ${wrong.join("; ")}`)
  const bundled = documents(workflow)
  const has = new Set(bundled.map((d) => address(d.kind, d.name)))
  const skipped = (policy?.replace ?? []).flatMap((a): Skipped[] => {
    const reason = untrusted ?? (has.has(a) ? null : `the selected ${workflow} workflow has no ${a}`)
    return reason ? [{ address: a, file: projectFile(a), reason }] : []
  })
  const left = new Set(skipped.map((s) => s.address))
  const replaced = new Set(policy?.replace.filter((a) => !left.has(a)))

  const out = new Map<string, Guide & { parts: Part[]; replaces?: Guide["replaces"] }>()
  const at = (kind: Kind, name: string) => {
    const a = address(kind, name)
    if (!out.has(a)) out.set(a, { address: a, kind, name, parts: [] })
    return out.get(a)!
  }
  for (const d of bundled) {
    const from = { source: workflowSource(workflow), file: d.file }
    const g = at(d.kind, d.name)
    if (replaced.has(g.address)) g.replaces = from
    else g.parts.push({ ...from, text: d.text })
  }
  const own = new Set<string>()
  for (const d of policy?.documents ?? []) {
    const a = address(d.kind, d.name)
    if (left.has(a)) continue
    own.add(a)
    at(d.kind, d.name).parts.push({ source: `this project, ${d.path} at ${policy!.commit.slice(0, 12)}`, file: d.path, text: d.text })
  }
  const guides = [...out.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.name.localeCompare(b.name))
  return { workflow, guides, skipped, own }
}

/** An address as `guide` takes it: also the plural directory spelling (`roles/lead`), and with `.md`. */
export const normal = (addr: string) => addr.replace(/^(role|procedure|standard)s\//, "$1/").replace(/\.md$/, "")

/** The guide at `addr`. */
export function guide(from: Catalog, addr: string): Guide | undefined {
  return from.guides.find((g) => g.address === normal(addr))
}

/**
 * The documents that fit `seat`, as addresses the catalog has. A project's
 * text at the seat's role is pointed at even where the seat leaves the bundled
 * role on demand, so it keeps its readers.
 */
export function pointers(from: Catalog, seat: Seat): string[] {
  const have = new Set(from.guides.map((g) => g.address))
  const role = address("role", seat)
  const seated = SEATS[from.workflow][seat]
  return (from.own.has(role) && !seated.includes(role) ? [role, ...seated] : seated).filter((a) => have.has(a))
}
