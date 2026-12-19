/** POST /api/library. Roots, grants and branches belong to the operator. */
export type LibraryRequest =
  | { readonly operation: "sources" }
  | { readonly operation: "open"; readonly address: string; readonly expectedCommit?: string }
  | { readonly operation: "follow"; readonly address: string; readonly expectedCommit: string; readonly href: string }
  | { readonly operation: "search"; readonly query: string; readonly mode?: "text" | "path" | "both" }
  | { readonly operation: "backlinks"; readonly address: string }

export interface LibraryFailure {
  readonly ok: false
  readonly kind: "stale_revision" | "sources_changed" | "invalid_query" | "invalid_address" | "denied" | "invalid_sources" | "ambiguous_source" | "source_unavailable" | "invalid_source" | "not_found" | "invalid_document" | "heading_not_found" | "ambiguous_heading"
  readonly message: string
}
export type LibrarySourcesResponse = { readonly ok: true; readonly keys: readonly string[]; readonly incomplete: boolean } | LibraryFailure
export type LibraryDocumentResponse = {
  readonly ok: true
  readonly kind: "markdown" | "mission"
  readonly project: string
  readonly commit: string
  readonly path: string
  readonly line?: number
  readonly text: string
} | LibraryFailure
export interface LibraryHit {
  readonly address: string
  readonly project: string
  readonly commit: string
  readonly path: string
  readonly line: number
  readonly excerpt: string
}
export interface LibraryCoverage {
  readonly project: string
  readonly commit?: string
  readonly files: number
  readonly bytes: number
  readonly incomplete: boolean
  readonly reasons: readonly string[]
}
export type LibraryScanResponse = { readonly ok: true; readonly hits: readonly LibraryHit[]; readonly coverage: readonly LibraryCoverage[]; readonly incomplete: boolean } | LibraryFailure
/** Domain refusals use HTTP 200; transport refusals use 4xx/5xx and error. */
export type LibraryResponse = LibrarySourcesResponse | LibraryDocumentResponse | LibraryScanResponse | { readonly error: string }
