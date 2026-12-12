/**
 * The human's go-ahead for the plan at `commit`, the commit the page
 * showed them (atelier-c63p).
 */
export type AuthorizeAction = { repo: string, id: string, commit: string, direction: string, };
