import type { DisputedRepo } from "./DisputedRepo";
import type { T3State } from "./T3State";

/**
 * `GET /api/disputed`: what `atelier list --disputed` gives, in every
 * repository.
 */
export type DisputedResponse = { repos: Array<DisputedRepo>, t3: T3State, };
