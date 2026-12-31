// What `loadProject` and the child process it starts agree on. It imports
// nothing, since the child starts from it.

/** The file at a repository's root that holds its policy. */
export const PROJECT_FILE = "atelier.ts"
/** The first argument that has an executable evaluate a project and do nothing else: `EVALUATE <directory> [KINDS] [HANDLE]`. */
export const EVALUATE = "__evaluate-project"
/** Says the project imports the workflow SDK, which the child otherwise leaves out for speed. */
export const KINDS = "kinds"
/** Has the child call one of the project's handlers with the task on its standard input, in place of answering what the project declares. */
export const HANDLE = "handle"
/** The handlers a project may have. A task's `kind` names the one that takes it. */
export const HANDLERS = ["review", "plan", "validate"] as const
export type HandlerName = (typeof HANDLERS)[number]
/** Where the child leaves its answer, beside the modules. */
export const ANSWER_FILE = ".answer.json"
/** The project's data with its handlers' names in place of their functions, or what a handler returned, or why there is neither. */
export type Answer = { readonly gave: Readonly<Record<string, unknown>> } | { readonly error: string }
