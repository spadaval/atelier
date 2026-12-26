export type SessionResponse = { "result": "started", thread_id: string,
/**
 * Its address in T3 Code's web app, when T3 Code gives one.
 */
link: string | null,
/**
 * The T3 project it runs in.
 */
project_id: string, } | { "result": "refused", text: string, };
