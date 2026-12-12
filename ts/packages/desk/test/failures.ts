// What a `bun test` run's output says failed, for the negative controls
// (controls.ts): only a named test counts. Bun's `N fail` and `Bailed out
// after N failure` also count an error outside any test, such as a module
// that does not load, and a `beforeAll` or `afterAll` hook that throws is
// reported as a test named `(unnamed)`, at the top level or after its
// suites (`(fail) outer > inner > (unnamed)`); no test caught any of these.

/** The named tests Bun reports failed in `out`: each `(fail) <suites > test> [time]` line whose test is not a hook's `(unnamed)`. */
export function failedTests(out: string): string[] {
  return out
    .split("\n")
    .filter((line) => line.startsWith("(fail) "))
    .map((line) => line.slice("(fail) ".length).replace(/ \[[\d.]+m?s\]$/, ""))
    .filter((name) => name.split(" > ").at(-1) !== "(unnamed)")
}
