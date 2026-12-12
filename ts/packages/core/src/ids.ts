// New record IDs: `<slug>-<four base-36 characters>`, as the Rust tool makes
// them, never one that a record or branch this clone can see already has.
import type { RepositoryView } from "./repository.ts"

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz"
export const SUFFIX_LENGTH = 4
export const ALLOCATION_ATTEMPTS = 128

/** Four random base-36 characters. */
export function randomSuffix(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(SUFFIX_LENGTH))
  return [...bytes].map((b) => ALPHABET[b % 36]).join("")
}

/**
 * Every ID taken in `view`: each item and mission on the base, on its own
 * branch and on every other unmerged branch, local or fetched, that adds or
 * changes one (atelier-jk0s), each record a branch is named for, and `more`,
 * such as record directories not yet committed in a checkout.
 */
export function takenIds(view: RepositoryView, branches: readonly string[], more: Iterable<string> = []): Set<string> {
  const taken = new Set<string>(more)
  for (const l of [...view.items, ...view.missions]) taken.add(l.id)
  // A record that does not read still holds its directory's name.
  for (const p of view.problems) {
    const m = /\.atelier\/(?:items|missions)\/([^/]+)\//.exec(p.file)
    if (m) taken.add(m[1]!)
  }
  for (const b of branches) {
    const name = b.startsWith(view.config.branchPrefix) ? b.slice(view.config.branchPrefix.length) : b
    if (name.startsWith(view.config.slug + "-")) taken.add(name)
  }
  return taken
}

/** A new ID that `taken` does not hold; `suffix` is replaceable for tests. */
export function allocateId(slug: string, taken: ReadonlySet<string>, suffix: () => string = randomSuffix): string {
  for (let i = 0; i < ALLOCATION_ATTEMPTS; i++) {
    const id = `${slug}-${suffix()}`
    if (!taken.has(id)) return id
  }
  throw new Error(`no free ID after ${ALLOCATION_ATTEMPTS} attempts`)
}
