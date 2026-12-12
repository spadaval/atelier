export type CheckRun = { name: string,
/**
 * Its conclusion as GitHub words it, such as `SUCCESS`, `FAILURE` or
 * `SKIPPED`, or its status while it runs.
 */
state: string, };
