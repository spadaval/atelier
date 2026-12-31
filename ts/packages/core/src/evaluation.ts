// What `loadProject` and the child process it starts agree on. It imports
// nothing, since the child starts from it.

/** The file at a repository's root that holds its policy. */
export const PROJECT_FILE = "atelier.ts"
/** The first argument that has an executable evaluate a project and do nothing else: `EVALUATE <directory> [KINDS]`. */
export const EVALUATE = "__evaluate-project"
/** Says the project imports the workflow SDK, which the child otherwise leaves out for speed. */
export const KINDS = "kinds"
/** Where the child leaves its answer, beside the modules. */
export const ANSWER_FILE = ".answer.json"
export type Answer = { readonly project: unknown } | { readonly error: string }
