/**
 * `POST /api/sessions`, sent with the header `x-atelier-desk: 1`: start a
 * planning session for `mission` as a new T3 Code thread.
 */
export type SessionRequest = { repo: string, mission: string, };
