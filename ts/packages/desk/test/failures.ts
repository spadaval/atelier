// What a `bun test` run says failed, for the negative controls (controls.ts):
// only a named test counts. It is read from Bun's JUnit report
// (`--reporter=junit`), not its console, where an exception's message can
// hold any text, `(fail) <name>` included. In the report a message is an
// escaped attribute or text, so it cannot make a test case. A `beforeAll` or
// `afterAll` hook that throws is a test case named `(unnamed)`, at any
// depth; a module that does not load writes no report; neither is a test
// that failed. A failure Bun attributes to a named test, such as an
// uncaught error thrown while it runs, is that test failing.

const decode = (text: string) =>
  text.replace(/&(#\d+|#x[0-9a-f]+|lt|gt|amp|quot|apos);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()]!,
  )

/** The named tests a JUnit report from `bun test` records as failed: each `<testcase>` with a `<failure>` or `<error>`, except a hook's `(unnamed)`. */
export function failedTests(junit: string): string[] {
  const out: string[] = []
  for (const m of junit.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const name = /\bname="([^"]*)"/.exec(m[1]!)?.[1]
    if (name === undefined || !/<(failure|error)\b/.test(m[2] ?? "")) continue
    const test = decode(name)
    if (test !== "(unnamed)") out.push(test)
  }
  return out
}
