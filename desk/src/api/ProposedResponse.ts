import type { ProposedRepo } from "./ProposedRepo";

/**
 * `GET /api/proposed`: what is proposed in every repository.
 */
export type ProposedResponse = { repos: Array<ProposedRepo>, };
