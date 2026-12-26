/**
 * `GET /api/embed`: what the app needs to talk to a page that frames it.
 */
export type EmbedResponse = {
/**
 * The origins that may frame the Desk, from the configuration's
 * `embed_origins`: the app posts to and reads from these only.
 */
origins: Array<string>, };
