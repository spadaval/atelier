/** Explicit local reads only. Never put this proof or private data in a URL,
 * shared cache, log, persistence or agent context. Dispose on hide, denial,
 * disconnect and workspace change. No Origin header or browser fetch. */
export type PrivateNotesRequest =
  | { readonly op: "search"; readonly root: string; readonly key: string; readonly query: string }
  | { readonly op: "open"; readonly root: string; readonly key: string; readonly path: string; readonly digest: string }

export interface PrivateNoteHit {
  readonly path: string
  readonly title: string
  readonly excerpt: string
  readonly line: number
  readonly digest: string
}
export interface PrivateNotesSearchResponse {
  readonly hits: readonly PrivateNoteHit[]
  readonly files: number
  readonly bytes: number
  readonly incomplete: boolean
}
export interface PrivateNotesOpenResponse {
  readonly path: string
  readonly text: string
  readonly digest: string
}
/** 404, 400, 409 and 503 respectively. A denial overrides other outcomes. */
export interface PrivateNotesFailure { readonly error: "unavailable" | "invalid" | "stale" | "busy" }
export type PrivateNotesResponse = PrivateNotesSearchResponse | PrivateNotesOpenResponse | PrivateNotesFailure
